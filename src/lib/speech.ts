// 말 → 글자. 마이크(브라우저 Web Speech API)와 녹취 재생이 같은 콜백을 쓴다.
// 음성 인식 엔진을 바꾸려면 SpeechSource 를 구현한 클래스를 하나 더 만들면 된다.

import type { AiMode, MeetingInfo, SimEvent, SimStartResponse } from '../../shared/types';
import { ApiError, postJson, streamNdjson } from './api';

/** 로컬 음성 처리 서버가 확정 자막에 함께 주는 위치 정보 */
export interface SpeechMeta {
  /** 음성 처리 서버가 매긴 자막 번호. 뒤늦은 수정(revision)을 같은 발언에 맞춰 넣을 때 쓴다. */
  sttId?: number;
  startMs?: number;
  endMs?: number;
}

export interface SpeechCallbacks {
  /** voice: 화자 분리가 붙인 번호(예: '화자 1'). 이름은 회의 화면에서 연결한다. */
  onInterim(text: string, speaker?: string, voice?: string): void;
  onFinal(text: string, speaker?: string, voice?: string, meta?: SpeechMeta): void;
  /** 이미 확정한 발언의 화자·글자가 뒤늦게 바뀌었을 때 (로컬 음성 처리 서버만 보낸다) */
  onRevise?(sttId: number, patch: { voice?: string; text?: string; speaker?: string }): void;
  onState(state: 'running' | 'paused' | 'stopped', message?: string): void;
  onError?(err: ApiError): void;
}

export interface SpeechSource {
  start(): void;
  pause(): void;
  stop(): void;
}

export function micSupported() {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export class MicSource implements SpeechSource {
  private rec: any;
  private wanted = false;

  constructor(private cb: SpeechCallbacks, lang = 'ko-KR') {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) throw new Error('이 브라우저는 음성 인식을 지원하지 않습니다. Chrome 이나 Edge 를 쓰세요.');
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript.trim();
        if (r.isFinal) {
          if (text) this.cb.onFinal(text);
        } else interim += text + ' ';
      }
      this.cb.onInterim(interim.trim());
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.wanted = false;
        this.cb.onState('stopped', '마이크 권한이 거부되었습니다. 주소창의 마이크 아이콘에서 허용해 주세요.');
        return;
      }
      this.cb.onState('running', `음성 인식 오류: ${e.error}`);
    };
    // Chrome 은 조용하면 인식을 스스로 끝낸다. 켜 둔 상태면 바로 다시 시작한다.
    rec.onend = () => {
      if (this.wanted) {
        try {
          rec.start();
        } catch {}
      }
    };
    this.rec = rec;
  }

  start() {
    this.wanted = true;
    try {
      this.rec.start();
    } catch {}
    this.cb.onState('running');
  }

  pause() {
    this.wanted = false;
    this.rec.stop();
    this.cb.onState('paused');
  }

  stop() {
    this.wanted = false;
    this.rec.abort();
    this.cb.onState('stopped');
  }
}

export interface ScriptLine {
  speaker?: string;
  text: string;
}

export function parseScript(src: string): ScriptLine[] {
  return src
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const m = l.match(/^([^:：]{1,12})[:：]\s*(.+)$/);
      return m ? { speaker: m[1].trim(), text: m[2].trim() } : { text: l };
    });
}

/** 회의 대본을 말하는 속도로 흘려보낸다(중간 결과 → 확정 결과). */
export class ReplaySource implements SpeechSource {
  private idx = 0;
  private timer?: number;
  private running = false;

  constructor(private lines: ScriptLine[], private cb: SpeechCallbacks, public speed = 1, private onProgress?: (i: number, total: number) => void) {}

  start() {
    if (this.running) return;
    if (this.idx >= this.lines.length) this.idx = 0;
    this.running = true;
    this.cb.onState('running');
    this.playLine();
  }

  pause() {
    this.running = false;
    clearTimeout(this.timer);
    this.cb.onState('paused');
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.idx = this.lines.length;
    this.cb.onInterim('');
    this.cb.onState('stopped');
  }

  private playLine() {
    if (!this.running) return;
    const line = this.lines[this.idx];
    if (!line) {
      this.running = false;
      this.cb.onState('stopped', '녹취 재생이 끝났습니다.');
      return;
    }
    const words = line.text.split(' ');
    let w = 0;
    const step = () => {
      if (!this.running) return;
      w++;
      if (w < words.length) {
        this.cb.onInterim(words.slice(0, w).join(' '), line.speaker);
        this.timer = window.setTimeout(step, 320 / this.speed);
      } else {
        this.cb.onInterim('');
        this.cb.onFinal(line.text, line.speaker);
        this.idx++;
        this.onProgress?.(this.idx, this.lines.length);
        this.timer = window.setTimeout(() => this.playLine(), 700 / this.speed);
      }
    };
    this.timer = window.setTimeout(step, 320 / this.speed);
  }
}

/**
 * AI 가상 회의: 서버의 고객·개발자 에이전트가 번갈아 한 발언씩 만들고,
 * 글자가 나오는 동안은 중간 결과로, 발언이 끝나면 확정 결과로 넘긴다(마이크와 같은 길).
 * 일시 정지는 지금 발언이 끝난 뒤에 멈춘다.
 */
export class SimSource implements SpeechSource {
  private running = false;
  private looping = false;
  private ended = false;
  private id?: string;
  private ctrl?: AbortController;

  constructor(
    private cfg: { preset?: string; aiMode: AiMode; model: string; turns: number; meeting?: MeetingInfo },
    private cb: SpeechCallbacks,
    private onProgress?: (i: number, total: number) => void,
  ) {}

  start() {
    if (this.ended) return this.cb.onState('stopped', 'AI 가상 회의가 끝났습니다.');
    this.running = true;
    this.cb.onState('running');
    void this.loop();
  }

  pause() {
    this.running = false;
    this.cb.onState('paused', this.looping ? '지금 발언이 끝나면 멈춥니다.' : undefined);
  }

  stop() {
    this.running = false;
    this.ended = true;
    this.ctrl?.abort();
    if (this.id) void postJson('/api/sim/stop', { id: this.id }).catch(() => {});
    this.cb.onInterim('');
  }

  private async loop() {
    if (this.looping) return;
    this.looping = true;
    try {
      if (!this.id) {
        const r = await postJson<SimStartResponse>('/api/sim/start', this.cfg);
        if (this.ended) return void postJson('/api/sim/stop', { id: r.id }).catch(() => {});
        this.id = r.id;
        this.onProgress?.(0, r.total);
      }
      while (this.running && !this.ended) {
        this.ctrl = new AbortController();
        let error: SimEvent | undefined;
        await streamNdjson<SimEvent>(
          '/api/sim/next',
          { id: this.id },
          (ev) => {
            if (ev.t === 'delta') this.cb.onInterim(ev.text, ev.speaker);
            else if (ev.t === 'line') {
              this.cb.onInterim('');
              this.cb.onFinal(ev.text, ev.speaker);
              this.onProgress?.(ev.index, ev.total);
            } else if (ev.t === 'end') this.ended = true;
            else if (ev.t === 'error') error = ev;
          },
          this.ctrl.signal,
        );
        if (error && error.t === 'error') throw new ApiError(error.message, error.kind);
        if (this.ended) {
          this.running = false;
          this.cb.onState('stopped', 'AI 가상 회의가 끝났습니다.');
          return;
        }
        // 사람이 듣고 따라올 수 있게 발언 사이에 잠깐 쉰다.
        await new Promise((r) => setTimeout(r, 1200));
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || this.ended) return;
      this.running = false;
      this.cb.onInterim('');
      const apiErr = e instanceof ApiError ? e : new ApiError(String(e?.message ?? e), 'other');
      const limit = apiErr.kind === 'rate_limit';
      const auth = apiErr.kind === 'auth';
      this.cb.onError?.(apiErr);
      this.cb.onState(
        'paused',
        limit
          ? 'Claude 사용 한도에 걸려 AI 대화를 멈췄습니다. 다른 계정으로 로그인한 뒤 이어서 진행해 주세요.'
          : auth
            ? 'Claude 로그인이 필요합니다. 로그인한 뒤 이어서 진행해 주세요.'
            : `AI 대화 오류: ${apiErr.message}`,
      );
    } finally {
      this.looping = false;
    }
  }
}
