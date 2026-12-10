// 회의 전 마이크 테스트 + 화자 사전 등록.
//
// 왜 필요한가:
//   화자 구분 모델은 목소리를 묶어 주기만 하고 번호(화자 1·2·3)는 연결할 때마다 새로 매긴다.
//   그래서 회의 전에 참석자들이 한 마디씩 하면 ① 마이크가 잘 들리는지 보고 ② 나뉜 목소리를
//   직접 들어 본 뒤 ③ 참석자 이름에 연결해 둔다. 연결해 둔 목소리는 성문(목소리 특징)으로
//   저장되므로, 회의 중 연결이 끊기거나 번호가 뒤바뀌어도 같은 사람으로 찾는다.
//
// 회의와 별개로 자기 마이크·연결을 쓴다. 그래야 회의용 엔진(whisper.ts·sttLive.ts)을 건드리지 않는다.

import type { SttEvent } from '../../shared/types';
import { PCM_SAMPLE_RATE, openPcmMic, rms, type PcmMic } from './pcmWorklet';

/** 테스트에서 나뉜 목소리 하나 */
export interface TestVoice {
  /** 음성 처리 서버가 매긴 화자 번호 */
  speakerId: number;
  /** 화면에 보일 이름표 ('화자 1') */
  label: string;
  /** 이 사람이 한 말 (최근 것부터 몇 개) */
  lines: { id: number; text: string; startMs: number; endMs: number }[];
  /** 말한 시간 합계(초) */
  seconds: number;
}

/** 등록 결과. embedding 이 없으면 등록 실패 (message 에 이유). */
export interface EnrollResult {
  speakerId: number;
  name: string;
  embedding: number[] | null;
  samples: number;
  seconds: number;
  message?: string;
}

export interface MicTestCallbacks {
  /** 음량 0~1. 마이크가 들리는지 보여 주는 막대. */
  onLevel(level: number): void;
  /** 나뉜 목소리 목록이 바뀔 때마다 */
  onVoices(voices: TestVoice[]): void;
  onState(state: 'connecting' | 'running' | 'stopped', message?: string): void;
}

export const voiceLabelOf = (speakerId: number) => `화자 ${speakerId + 1}`;

/** 말이 이만큼(초)은 돼야 목소리를 등록할 수 있다. 서버 기준과 맞춰 둔다. */
export const MIN_ENROLL_SEC = 1.0;

export class MicTest {
  private mic?: PcmMic;
  /** 소리를 내보내는 곳. 테스트를 멈춘 뒤에도 들어볼 수 있도록 마이크와 따로 들고 있는다. */
  private audioCtx?: AudioContext;
  private ws?: WebSocket;
  /** 들어보기용 원본 소리. 16kHz 라 1분에 약 1.9MB 다 (테스트는 1~2분이면 끝난다). */
  private pcm: Int16Array = new Int16Array(PCM_SAMPLE_RATE * 60);
  private filled = 0;
  private finals = new Map<number, { id: number; speakerId: number; text: string; startMs: number; endMs: number }>();
  private playing?: AudioBufferSourceNode;
  private stopping = false;
  private pendingEnroll = new Map<number, (r: EnrollResult) => void>();

  /**
   * useServer=false 면 마이크 음량만 본다(음성 처리 서버 없이). 목소리 구분·등록은 서버가 있어야 한다.
   * micEngine 이 'local' 이 아닐 때 소리 확인만 하려고 쓴다.
   */
  constructor(
    private cb: MicTestCallbacks,
    private useServer = true,
  ) {}

  get recordedSec() {
    return this.filled / PCM_SAMPLE_RATE;
  }

  async start() {
    this.cb.onState('connecting');
    try {
      this.mic = await openPcmMic();
      this.audioCtx = this.mic.ctx;
    } catch (e: any) {
      this.cb.onState('stopped', `마이크를 열지 못했습니다: ${e?.message ?? e}`);
      return;
    }
    if (!this.useServer) {
      // 소리 확인만: 서버에 보내지 않고 음량만 본다.
      this.mic.node.port.onmessage = (e) => {
        const frame = new Int16Array(e.data as ArrayBuffer);
        this.keep(frame);
        this.cb.onLevel(rms(frame));
      };
      this.cb.onState('running');
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/stt/stream`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      // 테스트 전용 회의 번호. 진짜 회의의 발언 번호·시각과 섞이지 않게 따로 둔다.
      ws.send(JSON.stringify({ type: 'config', meetingId: `mic-test-${Date.now()}`, startedAt: Date.now(), language: 'ko' }));
      this.mic!.node.port.onmessage = (e) => {
        const frame = new Int16Array(e.data as ArrayBuffer);
        this.keep(frame);
        this.cb.onLevel(rms(frame));
        if (ws.readyState === WebSocket.OPEN) ws.send(frame.buffer);
      };
      this.cb.onState('running');
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      try {
        this.onEvent(JSON.parse(e.data));
      } catch {
        /* 모양이 다른 메시지는 무시한다 */
      }
    };
    ws.onerror = () => this.cb.onState('stopped', '음성 처리 서버에 연결하지 못했습니다. 위에서 서버가 "준비됨"인지 확인하세요.');
    ws.onclose = () => {
      if (!this.stopping) this.cb.onState('stopped', '연결이 끊겼습니다.');
    };
  }

  /** 들어보기용으로 소리를 쌓아 둔다. 자리가 모자라면 두 배로 늘린다. */
  private keep(frame: Int16Array) {
    if (this.filled + frame.length > this.pcm.length) {
      const bigger = new Int16Array(Math.max(this.pcm.length * 2, this.filled + frame.length));
      bigger.set(this.pcm.subarray(0, this.filled));
      this.pcm = bigger;
    }
    this.pcm.set(frame, this.filled);
    this.filled += frame.length;
  }

  private onEvent(m: SttEvent & { speakerName?: string | null; embedding?: number[] | null; samples?: number; seconds?: number; message?: string }) {
    if (m.type === 'final') {
      this.finals.set(m.id, { id: m.id, speakerId: m.speakerId ?? 0, text: m.text, startMs: m.startMs, endMs: m.endMs });
      this.cb.onVoices(this.voices());
    } else if (m.type === 'revision') {
      // 화자 번호는 뒤늦게 바뀐다. 테스트 중에도 목록을 따라 고친다.
      const found = this.finals.get(m.id);
      if (found) {
        if (m.speakerId !== undefined && m.speakerId !== null) found.speakerId = m.speakerId;
        if (typeof m.text === 'string') found.text = m.text;
        this.cb.onVoices(this.voices());
      }
    } else if ((m as any).type === 'enrolled') {
      const any = m as any;
      const id = Number(any.speakerId);
      this.pendingEnroll.get(id)?.({
        speakerId: id,
        name: String(any.name ?? ''),
        embedding: Array.isArray(any.embedding) ? any.embedding : null,
        samples: Number(any.samples ?? 0),
        seconds: Number(any.seconds ?? 0),
        message: any.message,
      });
      this.pendingEnroll.delete(id);
    } else if (m.type === 'error') {
      this.cb.onState('running', `음성 인식 오류: ${(m as any).message}`);
    }
  }

  /** 지금까지 나뉜 목소리. 많이 말한 사람이 위로 온다. */
  voices(): TestVoice[] {
    const byId = new Map<number, TestVoice>();
    for (const line of [...this.finals.values()].sort((a, b) => a.startMs - b.startMs)) {
      const voice = byId.get(line.speakerId) ?? { speakerId: line.speakerId, label: voiceLabelOf(line.speakerId), lines: [], seconds: 0 };
      voice.lines.push({ id: line.id, text: line.text, startMs: line.startMs, endMs: line.endMs });
      voice.seconds += Math.max(0, (line.endMs - line.startMs) / 1000);
      byId.set(line.speakerId, voice);
    }
    return [...byId.values()].sort((a, b) => b.seconds - a.seconds);
  }

  /** 이 목소리를 들어 본다. 재생하는 동안 마이크는 끊어 둔다(스피커 소리가 다시 들어가면 화자가 꼬인다). */
  async play(speakerId: number) {
    const voice = this.voices().find((v) => v.speakerId === speakerId);
    const ctx = this.audioCtx;
    if (!voice || !voice.lines.length || !ctx) return;
    if (ctx.state === 'suspended') await ctx.resume();
    this.stopPlaying();
    // 가장 길게 말한 구간을 들려준다.
    const best = [...voice.lines].sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs))[0];
    const from = Math.max(0, Math.floor((best.startMs / 1000) * PCM_SAMPLE_RATE));
    const to = Math.min(this.filled, Math.ceil((best.endMs / 1000) * PCM_SAMPLE_RATE));
    if (to <= from) return;
    const buffer = ctx.createBuffer(1, to - from, PCM_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < to - from; i++) channel[i] = this.pcm[from + i] / 32768;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    this.mic?.node.port.postMessage({ muted: true });
    node.onended = () => {
      this.mic?.node.port.postMessage({ muted: false });
      if (this.playing === node) this.playing = undefined;
    };
    this.playing = node;
    node.start();
  }

  stopPlaying() {
    try {
      this.playing?.stop();
    } catch {
      /* 이미 끝났으면 무시 */
    }
    this.playing = undefined;
    this.mic?.node.port.postMessage({ muted: false });
  }

  /**
   * 이 목소리를 사람 이름으로 등록한다. 서버가 그 화자의 발언들에서 성문을 뽑아 평균 내 돌려준다.
   * 돌려받은 embedding 을 회의 시작 때 보내면, 회의 중에 같은 목소리를 그 이름으로 찾는다.
   */
  enroll(speakerId: number, name: string, timeoutMs = 15000): Promise<EnrollResult> {
    return new Promise((resolve) => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        resolve({ speakerId, name, embedding: null, samples: 0, seconds: 0, message: '연결이 끊겨 등록하지 못했습니다.' });
        return;
      }
      const timer = window.setTimeout(() => {
        this.pendingEnroll.delete(speakerId);
        resolve({ speakerId, name, embedding: null, samples: 0, seconds: 0, message: '서버가 응답하지 않아 등록하지 못했습니다.' });
      }, timeoutMs);
      this.pendingEnroll.set(speakerId, (r) => {
        window.clearTimeout(timer);
        resolve(r);
      });
      this.ws.send(JSON.stringify({ type: 'enroll_request', speakerId, name }));
    });
  }

  stop() {
    this.stopping = true;
    this.stopPlaying();
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(new ArrayBuffer(0)); // 끝 신호: 남은 구간을 확정해 준다
      } catch {
        /* 이미 닫혔으면 무시 */
      }
      const ws = this.ws;
      window.setTimeout(() => ws.close(), 1500);
    }
    // 마이크만 끈다. 소리 내보내는 곳(audioCtx)은 남겨 둬야 멈춘 뒤에도 들어볼 수 있다.
    this.mic?.node.disconnect();
    this.mic?.stream.getTracks().forEach((t) => t.stop());
    this.mic = undefined;
    this.cb.onLevel(0);
    this.cb.onState('stopped');
  }

  /** 화면을 떠날 때. 남겨 뒀던 소리 장치까지 모두 정리한다. */
  dispose() {
    this.stop();
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = undefined;
    this.ws?.close();
    this.ws = undefined;
    this.pcm = new Int16Array(0);
    this.filled = 0;
  }
}
