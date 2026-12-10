// 마이크 → 16kHz 모노 PCM(s16le). 음성 인식 서버들이 모두 이 형식을 받는다.
//
// whisper.ts(WhisperLiveKit)·sttLive.ts(로컬 음성 처리 서버)·micTest.ts(회의 전 마이크 테스트)가
// 같은 코드를 쓰므로 여기 한 벌만 둔다.

/** AudioWorklet 안에서 도는 코드. muted 를 켜면 0 을 보내 연결은 유지하되 소리만 끊는다. */
export const PCM_WORKLET = `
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

export const PCM_SAMPLE_RATE = 16000;

export interface PcmMic {
  stream: MediaStream;
  ctx: AudioContext;
  node: AudioWorkletNode;
}

/** 마이크를 열고 16kHz PCM 을 보내는 노드를 만든다. 소리는 node.port.onmessage 로 온다. */
export async function openPcmMic(): Promise<PcmMic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext({ sampleRate: PCM_SAMPLE_RATE });
  const url = URL.createObjectURL(new Blob([PCM_WORKLET], { type: 'application/javascript' }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(ctx, 'pcm-sender');
  ctx.createMediaStreamSource(stream).connect(node);
  return { stream, ctx, node };
}

/** 소리 한 덩이의 크기(0~1). 음량 막대에 쓴다. */
export function rms(frame: Int16Array): number {
  if (!frame.length) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i] / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / frame.length);
}
