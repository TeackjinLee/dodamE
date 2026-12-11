// 로컬 Ollama (/api/chat) 스트리밍 세션.
// 8GB VRAM 환경(로컬 STT 동시 사용 가능)에 맞춰:
//   1) think: false + <think> 블록 자동 제거로 실시간 지연을 없애고
//   2) 단일 JSON 응답이 필요한 작업(점검·결론·양식 목업·문맥 보정)에는 format: 'json' 을 자동 적용하며
//   3) num_ctx: 8192 및 최근 대화 슬라이딩 윈도우로 VRAM 초과를 방지한다.

import { AiError, type SessionOptions } from './claudeSession';
import type { CliSession } from './cliSession';
import { ensureOllamaRunning, OLLAMA_URL } from './ollamaAuth';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const MAX_HISTORY_MESSAGES = 20;

/** 단일 JSON 객체를 돌려줘야 하는 호출인지 판별한다 (NDJSON 스트림인 일반 도식 갱신은 제외). */
function wantsJsonFormat(label: string, userText: string): boolean {
  if (label === 'conclusion' || label === 'mockup-forms' || label === 'refine') return true;
  if (label === 'live' && userText.trimStart().startsWith('[방향성 점검]')) return true;
  return false;
}

export class OllamaSession implements CliSession {
  private history: ChatMessage[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private active = false;
  private abortCtrl?: AbortController;

  constructor(private opts: SessionOptions) {}

  get busy() {
    return this.active;
  }

  private async runTurn(text: string, onText?: (delta: string) => void): Promise<string> {
    const status = await ensureOllamaRunning();
    if (!status.running) {
      throw new AiError(status.error || 'Ollama 로컬 서버에 연결하지 못했습니다. Ollama 가 설치·실행 중인지 확인해 주세요.', 'process');
    }

    const model = this.opts.model || status.models[0]?.name || 'qwen3:8b';
    const jsonMode = wantsJsonFormat(this.opts.label, text);
    const numCtx = this.opts.systemPrompt.length > 20_000 ? 16384 : 8192;

    const trimmedHistory =
      this.history.length > MAX_HISTORY_MESSAGES ? this.history.slice(this.history.length - MAX_HISTORY_MESSAGES) : this.history;

    const messages: ChatMessage[] = [
      { role: 'system', content: this.opts.systemPrompt },
      ...trimmedHistory,
      { role: 'user', content: text },
    ];

    const ctrl = new AbortController();
    this.abortCtrl = ctrl;
    this.active = true;
    const timer = setTimeout(() => ctrl.abort(), this.opts.turnTimeoutMs ?? 180_000);

    let fullRaw = '';
    let visibleAcc = '';
    let inThink = false;
    let pendingTagBuf = '';

    // <think>...</think> 태그가 스트리밍 중 섞여 들어와도 실시간 파서(OpLineParser 등)에는 본문만 흘려보낸다.
    const pushDelta = (chunk: string) => {
      fullRaw += chunk;
      let buf = pendingTagBuf + chunk;
      pendingTagBuf = '';

      while (buf.length > 0) {
        if (inThink) {
          const closeIdx = buf.indexOf('</think>');
          if (closeIdx >= 0) {
            buf = buf.slice(closeIdx + 8);
            inThink = false;
          } else {
            // '</think>' 가 잘려 들어오는 경계 보존
            if (buf.length > 8) buf = buf.slice(-8);
            pendingTagBuf = buf;
            return;
          }
        } else {
          const openIdx = buf.indexOf('<think>');
          if (openIdx >= 0) {
            const before = buf.slice(0, openIdx);
            if (before) {
              visibleAcc += before;
              onText?.(before);
            }
            buf = buf.slice(openIdx + 7);
            inThink = true;
          } else {
            // '<think>' 가 경계에 걸릴 가능성 확인
            const partialIdx = buf.lastIndexOf('<');
            if (partialIdx >= 0 && '<think>'.startsWith(buf.slice(partialIdx))) {
              const safe = buf.slice(0, partialIdx);
              if (safe) {
                visibleAcc += safe;
                onText?.(safe);
              }
              pendingTagBuf = buf.slice(partialIdx);
              return;
            }
            visibleAcc += buf;
            onText?.(buf);
            return;
          }
        }
      }
    };

    try {
      console.log(`[ollama:${this.opts.label}] 호출 (model=${model}, ctx=${numCtx}${jsonMode ? ', format=json' : ''})`);
      const body: Record<string, unknown> = {
        model,
        messages,
        stream: true,
        think: false,
        options: {
          num_ctx: numCtx,
          temperature: this.opts.label.startsWith('sim-') ? 0.6 : 0.2,
        },
      };
      if (jsonMode) body.format = 'json';

      let res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });

      // 구버전 Ollama 나 think 파라미터 미지원 모델이 400 을 돌려주면 think 필드를 빼고 1회 재시도한다.
      if (res.status === 400) {
        const errTxt = await res.text().catch(() => '');
        if (/think/i.test(errTxt)) {
          delete body.think;
          res = await fetch(`${OLLAMA_URL}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: ctrl.signal,
          });
        } else {
          throw new AiError(`Ollama 오류 (${res.status}): ${errTxt}`, /not found/i.test(errTxt) ? 'other' : 'process');
        }
      }

      if (!res.ok || !res.body) {
        const errTxt = await res.text().catch(() => '');
        if (/not found/i.test(errTxt)) {
          throw new AiError(`Ollama 에 "${model}" 모델이 설치되어 있지 않습니다. 시작 화면에서 설치된 모델을 고르거나 다운로드해 주세요.`, 'other');
        }
        throw new AiError(`Ollama 응답 실패 (${res.status}): ${errTxt}`, 'process');
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let lineBuf = '';

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        lineBuf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = lineBuf.indexOf('\n')) >= 0) {
          const line = lineBuf.slice(0, nl).trim();
          lineBuf = lineBuf.slice(nl + 1);
          if (!line) continue;
          let ev: any;
          try {
            ev = JSON.parse(line);
          } catch {
            continue;
          }
          if (ev.error) {
            throw new AiError(`Ollama 오류: ${ev.error}`, 'other');
          }
          const delta = ev.message?.content;
          if (typeof delta === 'string' && delta) {
            pushDelta(delta);
          }
        }
      }

      if (!inThink && pendingTagBuf) {
        visibleAcc += pendingTagBuf;
        onText?.(pendingTagBuf);
      }

      const cleaned = (visibleAcc || fullRaw.replace(/<think>[\s\S]*?<\/think>/g, '')).trim();
      this.history.push({ role: 'user', content: text }, { role: 'assistant', content: cleaned });
      return cleaned;
    } catch (e: any) {
      if (e instanceof AiError) throw e;
      if (e?.name === 'AbortError') {
        throw new AiError('로컬 LLM(Ollama) 응답 시간이 초과되었습니다.', 'timeout');
      }
      throw new AiError(`로컬 LLM(Ollama) 호출 실패: ${e?.message ?? String(e)}`, 'process');
    } finally {
      clearTimeout(timer);
      this.active = false;
      if (this.abortCtrl === ctrl) this.abortCtrl = undefined;
    }
  }

  ask(text: string, onText?: (delta: string) => void): Promise<string> {
    const run = () => this.runTurn(text, onText);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  reset() {
    this.history = [];
    this.abortCtrl?.abort();
    this.abortCtrl = undefined;
  }

  close() {
    this.reset();
  }
}
