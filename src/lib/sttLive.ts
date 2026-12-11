// 마이크 → 도담이 서버(/api/stt/stream) → 로컬 음성 처리 서버(stt/server.py) → 글자 + 화자 번호.
//
// 브라우저에서 16kHz 모노 PCM(s16le)으로 바꿔 보내고, 세 가지 자막을 받는다.
//   partial  임시 자막 (아직 바뀔 수 있다)
//   final    확정 자막 (발언으로 기록한다)
//   revision 이미 확정한 발언의 화자·글자가 뒤늦게 바뀜
// WhisperLiveKit 경로(src/lib/whisper.ts)와 달리 서버가 발언 단위로 보내 주므로 글자 수를 세지 않는다.

import type { EnrolledVoice, MeetingInfo, SttEvent, SttStatus } from '../../shared/types';
import type { SpeechCallbacks, SpeechSource } from './speech';

const WORKLET = `
class PcmSender extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(4000); this.n = 0; this.muted = false;
    this.port.onmessage = (e) => { this.muted = !!e.data.muted; }; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const v = this.muted ? 0 : Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.buffer, [this.buf.buffer]); this.buf = new Int16Array(4000); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('pcm-sender', PcmSender);
`;

/** 화자 번호(0부터) → 화면에 보일 이름표 */
export const speakerLabel = (id: number | null | undefined) => `화자 ${(id ?? 0) + 1}`;

export interface SttSourceOptions {
  meetingId: string;
  meeting?: MeetingInfo;
  /** 회의별 전문 용어 힌트 (제품 이름, 화면 이름 등) */
  terms?: string[];
  /** 회의 전 마이크 테스트에서 등록해 둔 목소리 [{name, embedding}] */
  enrolled?: EnrolledVoice[];
  language?: string;
  /** 측정값(지연·GPU 메모리)이 올 때 알려 준다. 화면 아래 상태 줄에 쓴다. */
  onMetrics?: (m: { audioSec: number; latencyMsMedian: number | null; decodeMsMedian: number | null; gpu?: SttStatus['gpu'] }) => void;
}

export class SttSource implements SpeechSource {
  private ws?: WebSocket;
  private ctx?: AudioContext;
  private node?: AudioWorkletNode;
  private stream?: MediaStream;
  private stopping = false;
  private opened = false;
  /** 확정으로 넘긴 자막 id. revision 이 와도 두 번 기록하지 않는다. */
  private emitted = new Set<number>();

  constructor(
    private cb: SpeechCallbacks,
    private opts: SttSourceOptions,
  ) {}

  async start() {
    // 이미 연결돼 있으면(일시 정지 중) 소리만 다시 보낸다. 다시 연결하면 화자 번호가 새로 매겨진다.
    if (this.opened && this.ws?.readyState === WebSocket.OPEN) {
      this.node?.port.postMessage({ muted: false });
      this.cb.onState('running');
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.ctx = new AudioContext({ sampleRate: 16000 });
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'pcm-sender');
      src.connect(this.node);
    } catch (e: any) {
      this.cleanup();
      this.cb.onState('stopped', `마이크를 열지 못했습니다: ${e?.message ?? e}`);
      return;
    }

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/stt/stream`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.opened = true;
      ws.send(
        JSON.stringify({
          type: 'config',
          meetingId: this.opts.meetingId,
          startedAt: Number(this.opts.meetingId) || undefined,
          language: this.opts.language ?? 'ko',
          terms: this.opts.terms ?? [],
          goal: this.opts.meeting?.goal,
          agenda: this.opts.meeting?.agenda,
          participants: this.opts.meeting?.participants,
          // 회의 전 마이크 테스트에서 등록해 둔 목소리. 서버가 발언마다 이 중 누구인지 찾아 speakerName 으로 돌려준다.
          enrolled: this.opts.enrolled ?? [],
        }),
      );
      this.node!.port.onmessage = (e) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(e.data);
      };
      this.cb.onState('running');
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let m: SttEvent;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onEvent(m);
    };
    ws.onerror = () => {
      if (!this.opened) this.cb.onState('stopped', '음성 처리 서버에 연결하지 못했습니다. 시작 화면에서 서버가 "준비됨"인지 확인하세요.');
    };
    ws.onclose = () => {
      const wasOpen = this.opened;
      this.cb.onInterim('');
      this.cleanup();
      if (!this.stopping && wasOpen) this.cb.onState('stopped', '음성 인식 연결이 끊겼습니다. [듣기 시작]을 누르면 다시 연결합니다 (화자 번호는 새로 매겨집니다).');
    };
  }

  private onEvent(m: SttEvent) {
    switch (m.type) {
      case 'partial':
        // 임시 자막은 화자가 아직 안 정해졌다. 이름표를 붙이지 않는다.
        this.cb.onInterim(m.text);
        break;
      case 'final':
        this.cb.onInterim('');
        if (this.emitted.has(m.id)) break;
        this.emitted.add(m.id);
        // speakerName: 회의 전에 등록해 둔 목소리와 맞은 경우 서버가 붙여 준다. 없으면 화자 번호만.
        this.cb.onFinal(m.text, m.speakerName ?? undefined, speakerLabel(m.speakerId), { sttId: m.id, startMs: m.startMs, endMs: m.endMs });
        break;
      case 'revision':
        this.cb.onRevise?.(m.id, { voice: m.speakerId === undefined ? undefined : speakerLabel(m.speakerId), text: m.text, speaker: m.speakerName ?? undefined });
        break;
      case 'metrics':
        this.opts.onMetrics?.(m);
        break;
      case 'error':
        this.cb.onState('running', `음성 인식 오류: ${m.message}`);
        break;
      case 'ready_to_stop':
        this.cb.onInterim('');
        break;
      default:
        break;
    }
  }

  pause() {
    // 연결은 유지하고 소리만 무음으로 보낸다(화자 번호 유지).
    this.node?.port.postMessage({ muted: true });
    this.cb.onInterim('');
    this.cb.onState('paused');
  }

  stop() {
    this.stopping = true;
    this.node?.port.postMessage({ muted: true });
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(new ArrayBuffer(0)); // 끝 신호: 남은 구간을 확정하고 측정값을 보내 준다
      } catch {}
      window.setTimeout(() => this.ws?.close(), 5000);
    } else this.cleanup();
    this.cb.onInterim('');
  }

  private cleanup() {
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.node = undefined;
    this.ctx = undefined;
    this.stream = undefined;
    this.ws = undefined;
    this.opened = false;
    this.emitted.clear();
  }
}

export interface AudioFileSttOptions extends SttSourceOptions {
  audioId: string;
  durationSec: number;
  /** 스트리밍 배속 (1 = 실제 말하는 속도, 2/4/8 = 빠른 재현) */
  speed?: number;
  /** 브라우저 스피커로 음성 함께 재생 (2배속 이하에서 동작) */
  audible?: boolean;
  /** 진행 시각 보고 (보낸 초, 전체 초) */
  onProgress?: (sentSec: number, totalSec: number) => void;
}

/**
 * 업로드한 음성 파일(16kHz 모노 PCM)을 실제 사람이 말하는 것처럼 250ms 프레임 단위로
 * 로컬 음성 처리 서버(/api/stt/stream)에 스트리밍해 임시 자막·확정 자막·자동 화자 구분을 재현한다.
 */
export class AudioFileSttSource implements SpeechSource {
  private ws?: WebSocket;
  private pcm?: Uint8Array;
  private offset = 0;
  private timer?: number;
  private audioEl?: HTMLAudioElement;
  private running = false;
  private finished = false;
  private stopping = false;
  private opened = false;
  private emitted = new Set<number>();

  constructor(
    private cb: SpeechCallbacks,
    private opts: AudioFileSttOptions,
  ) {}

  private get speed() {
    return Math.max(0.5, Math.min(8, this.opts.speed ?? 1));
  }

  async start() {
    if (this.finished) {
      this.cb.onState('stopped', '음성 파일 재생이 이미 끝났습니다.');
      return;
    }
    // 일시 정지 상태에서 재개: 기존 WebSocket 연결을 유지해 화자 번호가 이어지게 한다.
    if (this.opened && this.ws?.readyState === WebSocket.OPEN && this.pcm) {
      this.running = true;
      this.syncAudioPlay();
      this.cb.onState('running');
      this.pump();
      return;
    }

    this.stopping = false;
    try {
      const r = await fetch(`/api/stt/audio/${encodeURIComponent(this.opts.audioId)}/pcm`);
      if (!r.ok) {
        const msg = await r.text().catch(() => '');
        throw new Error(msg || `음성 데이터를 불러오지 못했습니다 (${r.status})`);
      }
      const raw = new Uint8Array(await r.arrayBuffer());
      // 마지막 문장 VAD 끝 판정을 위해 끝에 무음 1.5초를 붙인다.
      const pad = new Uint8Array(raw.length + 8000 * 6);
      pad.set(raw, 0);
      this.pcm = pad;
    } catch (e: any) {
      this.cb.onState('stopped', `음성 파일 로드 실패: ${e?.message ?? e}`);
      return;
    }

    if (this.opts.audible && this.speed <= 2) {
      const el = new Audio(`/api/stt/audio/${encodeURIComponent(this.opts.audioId)}/wav`);
      el.playbackRate = this.speed;
      this.audioEl = el;
    }

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/stt/stream`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.opened = true;
      ws.send(
        JSON.stringify({
          type: 'config',
          meetingId: this.opts.meetingId,
          startedAt: Number(this.opts.meetingId) || undefined,
          language: this.opts.language ?? 'ko',
          terms: this.opts.terms ?? [],
          goal: this.opts.meeting?.goal,
          agenda: this.opts.meeting?.agenda,
          participants: this.opts.meeting?.participants,
          enrolled: this.opts.enrolled ?? [],
        }),
      );
      this.running = true;
      this.syncAudioPlay();
      this.cb.onState('running');
      this.pump();
    };

    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let m: SttEvent;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      this.onEvent(m);
    };

    ws.onerror = () => {
      if (!this.opened) {
        this.cb.onState('stopped', '로컬 음성 처리 서버에 연결하지 못했습니다. 시작 화면에서 서버가 "준비됨"인지 확인하세요.');
      }
    };

    ws.onclose = () => {
      const wasOpen = this.opened;
      this.cb.onInterim('');
      this.cleanup(false);
      if (!this.stopping && !this.finished && wasOpen) {
        this.cb.onState('stopped', '로컬 음성 처리 연결이 끊겼습니다.');
      }
    };
  }

  private syncAudioPlay() {
    if (!this.audioEl) return;
    try {
      this.audioEl.currentTime = Math.min(this.opts.durationSec, this.offset / 32000);
      this.audioEl.playbackRate = this.speed;
      void this.audioEl.play().catch(() => {});
    } catch {}
  }

  private pump() {
    if (!this.running || !this.pcm || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // 빠른 배속 시 로컬 STT 서버가 밀리지 않도록 WebSocket 버퍼 백프레셔를 둔다.
    if (this.ws.bufferedAmount > 256_000) {
      this.timer = window.setTimeout(() => this.pump(), 80);
      return;
    }
    const frameBytes = 8000; // 250ms @ 16kHz s16le mono
    const totalRawBytes = Math.max(frameBytes, this.pcm.length - frameBytes * 6);
    if (this.offset >= this.pcm.length) {
      this.running = false;
      this.finished = true;
      this.audioEl?.pause();
      this.opts.onProgress?.(Math.round(this.opts.durationSec), Math.round(this.opts.durationSec));
      try {
        this.ws.send(new ArrayBuffer(0)); // 끝 신호: 남은 구간 확정 및 화자 최종 재배정
      } catch {}
      return;
    }
    const end = Math.min(this.pcm.length, this.offset + frameBytes);
    const chunk = this.pcm.slice(this.offset, end);
    this.offset = end;
    this.ws.send(chunk.buffer);
    const sentSec = Math.min(this.opts.durationSec, this.offset / 32000);
    const totalSec = Math.max(1, this.opts.durationSec || totalRawBytes / 32000);
    this.opts.onProgress?.(Math.floor(sentSec), Math.ceil(totalSec));

    const delayMs = Math.max(25, Math.round(250 / this.speed));
    this.timer = window.setTimeout(() => this.pump(), delayMs);
  }

  private onEvent(m: SttEvent) {
    switch (m.type) {
      case 'partial':
        this.cb.onInterim(m.text);
        break;
      case 'final':
        this.cb.onInterim('');
        if (this.emitted.has(m.id)) break;
        this.emitted.add(m.id);
        this.cb.onFinal(m.text, m.speakerName ?? undefined, speakerLabel(m.speakerId), {
          sttId: m.id,
          startMs: m.startMs,
          endMs: m.endMs,
        });
        break;
      case 'revision':
        this.cb.onRevise?.(m.id, {
          voice: m.speakerId === undefined ? undefined : speakerLabel(m.speakerId),
          text: m.text,
          speaker: m.speakerName ?? undefined,
        });
        break;
      case 'metrics':
        this.opts.onMetrics?.(m);
        break;
      case 'error':
        this.cb.onState('running', `음성 인식 오류: ${m.message}`);
        break;
      case 'ready_to_stop':
        this.finished = true;
        this.running = false;
        this.cb.onInterim('');
        this.cb.onState('stopped', '음성 파일 실시간 인식이 모두 끝났습니다.');
        this.ws?.close();
        break;
      default:
        break;
    }
  }

  pause() {
    this.running = false;
    clearTimeout(this.timer);
    this.audioEl?.pause();
    this.cb.onInterim('');
    this.cb.onState('paused');
  }

  stop() {
    this.stopping = true;
    this.running = false;
    clearTimeout(this.timer);
    this.audioEl?.pause();
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(new ArrayBuffer(0));
      } catch {}
      window.setTimeout(() => this.ws?.close(), 3000);
    } else {
      this.cleanup(true);
    }
    this.cb.onInterim('');
  }

  private cleanup(clearPcm: boolean) {
    clearTimeout(this.timer);
    this.audioEl?.pause();
    this.audioEl = undefined;
    this.ws = undefined;
    this.opened = false;
    this.running = false;
    if (clearPcm) {
      this.pcm = undefined;
      this.emitted.clear();
    }
  }
}
