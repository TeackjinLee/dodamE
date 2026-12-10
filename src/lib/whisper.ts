// 마이크 → WhisperLiveKit(로컬 Whisper + 화자 분리) → 글자 + 화자 번호.
// 브라우저에서 16kHz 모노 PCM(s16le)으로 바꿔 WebSocket(/wlk/asr, Vite 가 8765 로 넘김)으로 보낸다.
// 서버는 매번 확정된 줄 전체(lines)와 아직 확정 안 된 글자(buffer_*)를 보내 준다.

import type { SpeechCallbacks, SpeechSource } from './speech';

interface WlkLine {
  speaker: number;
  text: string | null;
  start: string;
  end: string;
}

interface WlkMessage {
  type?: string;
  status?: string;
  lines?: WlkLine[];
  buffer_transcription?: string;
  buffer_diarization?: string;
  error?: string;
}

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

/** 화자 번호 → 화면에 보일 이름표 */
export const voiceLabel = (n: number) => `화자 ${n}`;

/** 최신 소리보다 이만큼(초) 앞에서 끝난 줄은 화자가 굳었다고 보고 확정한다. */
const SETTLE = 4;
/** 중간 결과가 이만큼(초) 그대로면 말을 멈춘 것으로 보고 모두 확정한다. */
const IDLE = 3;

/** '0:00:13.96' → 13.96 */
function secs(t: string) {
  return t.split(':').reduce((a, x) => a * 60 + Number(x), 0) || 0;
}

export class WhisperSource implements SpeechSource {
  private ws?: WebSocket;
  private ctx?: AudioContext;
  private node?: AudioWorkletNode;
  private stream?: MediaStream;
  private emittedChars = 0; // 모든 줄을 이어 붙인 글자 중 확정으로 넘긴 글자 수
  private lastText = '';
  private lastChange = 0;
  private idleTimer = 0;
  private lines: WlkLine[] = [];
  private stopping = false;
  private opened = false;

  constructor(private cb: SpeechCallbacks, private language = 'ko') {}

  async start() {
    // 이미 연결돼 있으면(일시 정지 중) 소리만 다시 보낸다. 다시 연결하면 화자 번호가 새로 매겨지기 때문.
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
    const ws = new WebSocket(`${proto}://${location.host}/wlk/asr?language=${encodeURIComponent(this.language)}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.opened = true;
      this.node!.port.onmessage = (e) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(e.data);
      };
      this.cb.onState('running');
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      let m: WlkMessage;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.type === 'config') return;
      if (m.type === 'ready_to_stop') return this.flushAll();
      if (m.error) this.cb.onState('running', `음성 인식 오류: ${m.error}`);
      if (m.status === 'error') return;
      this.onUpdate(m);
    };
    ws.onerror = () => {
      if (!this.opened) this.cb.onState('stopped', '음성 인식 서버(WhisperLiveKit)에 연결하지 못했습니다. 시작 화면에서 서버가 "준비됨"인지 확인하세요.');
    };
    ws.onclose = () => {
      this.flushAll();
      const wasOpen = this.opened;
      this.cleanup();
      if (!this.stopping && wasOpen) this.cb.onState('stopped', '음성 인식 연결이 끊겼습니다. [듣기 시작]을 누르면 다시 연결합니다 (화자 번호는 새로 매겨집니다).');
    };
    this.idleTimer = window.setInterval(() => this.flushIdle(), 1000);
  }

  pause() {
    // 연결은 유지하고 소리만 무음으로 보낸다(화자 번호 유지, 서버 대기 시간 초과 방지).
    this.node?.port.postMessage({ muted: true });
    this.flushAll();
    this.cb.onState('paused');
  }

  stop() {
    this.stopping = true;
    this.node?.port.postMessage({ muted: true });
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(new ArrayBuffer(0)); // 끝 신호: 서버가 남은 소리를 처리하고 닫는다
      } catch {}
      window.setTimeout(() => this.ws?.close(), 4000);
    } else this.cleanup();
    this.cb.onInterim('');
  }

  private cleanup() {
    clearInterval(this.idleTimer);
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.node = undefined;
    this.ctx = undefined;
    this.stream = undefined;
    this.ws = undefined;
    this.opened = false;
    this.emittedChars = 0;
    this.lines = [];
  }

  /**
   * 확정 규칙. WhisperLiveKit 은 화자 분리가 따라오면서 최근 줄의 화자·끝 글자를 몇 초 동안 고친다.
   * 그래서 줄 번호가 아니라 "모든 줄을 이어 붙인 글자 중 몇 자까지 넘겼는지"로 추적하고,
   * 최신 소리보다 SETTLE 초 이상 앞에서 끝난 줄(또는 말을 멈춘 뒤 / 끝낼 때)만 확정한다.
   */
  private emitUpTo(settledLines: number) {
    let off = 0;
    for (let i = 0; i < settledLines; i++) {
      const l = this.lines[i];
      const t = l.text ?? '';
      const from = Math.max(this.emittedChars - off, 0);
      if (from < t.length) {
        const piece = t.slice(from).trim();
        // 화자 분리가 고친 끝 글자(마침표 하나 등)만 남은 조각은 버린다.
        if (piece && !/^[\s.,?!。、…]+$/.test(piece)) this.cb.onFinal(piece, undefined, voiceLabel(l.speaker));
        this.emittedChars = off + t.length;
      }
      off += t.length;
    }
  }

  private onUpdate(m: WlkMessage) {
    // 침묵 줄(speaker -2)과 빈 줄은 뺀다. 서버는 매번 확정 줄 전체를 보낸다.
    this.lines = (m.lines ?? []).filter((l) => l.speaker !== -2 && l.text && l.text.trim());
    const latest = Math.max(0, ...this.lines.map((l) => secs(l.end)));
    let settled = 0;
    while (settled < this.lines.length - 1 && latest - secs(this.lines[settled].end) >= SETTLE) settled++;
    this.emitUpTo(settled);

    // 아직 확정 안 된 글자는 중간 결과로 보여 준다.
    let off = 0;
    let rest = '';
    let voice: string | undefined;
    for (const l of this.lines) {
      const t = l.text ?? '';
      const from = Math.max(this.emittedChars - off, 0);
      if (from < t.length) {
        rest += ' ' + t.slice(from);
        voice ??= voiceLabel(l.speaker);
      }
      off += t.length;
    }
    const interim = `${rest} ${m.buffer_diarization ?? ''} ${m.buffer_transcription ?? ''}`.replace(/\s+/g, ' ').trim();
    if (interim !== this.lastText) {
      this.lastText = interim;
      this.lastChange = Date.now();
    }
    this.cb.onInterim(interim, undefined, voice);
  }

  /** 말이 IDLE 초 동안 멈추면(중간 결과가 그대로) 남은 줄도 확정한다. */
  private flushIdle() {
    if (this.lastText && Date.now() - this.lastChange > IDLE * 1000) {
      this.lastText = '';
      this.flushAll();
    }
  }

  private flushAll() {
    this.emitUpTo(this.lines.length);
    this.cb.onInterim('');
  }
}
