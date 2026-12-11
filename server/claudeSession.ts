// 로그인된 Claude Code CLI 를 stream-json 모드로 하나 띄워 두고 메시지를 계속 주고받는다.
// 호출마다 프로세스를 새로 띄우지 않으므로 시작 지연이 없고, 회의 맥락이 이어진다.
// 구독 로그인으로 돌기 때문에 API 키 요금이 따로 들지 않는다(구독 사용 한도는 함께 쓴다).

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ErrorKind } from '../shared/types';

export class AiError extends Error {
  constructor(message: string, public kind: ErrorKind) {
    super(message);
  }
}

export function classifyError(message: string): ErrorKind {
  if (/no longer supported|google_cloud_project|authentication|unauthenticated|api[_ ]?key|\blog ?in\b|\bauth\b|credential|\b401\b|\b403\b/i.test(message)) {
    return 'auth';
  }
  if (/\b(?:rate[ _-]?limit|limit|quota|overloaded|429|resource_exhausted|exhausted|capacity)\b|한도/i.test(message)) {
    return 'rate_limit';
  }
  return 'other';
}

interface Turn {
  text: string;
  onText?: (delta: string) => void;
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface SessionOptions {
  label: string;
  model: string;
  systemPrompt: string;
  turnTimeoutMs?: number;
}

const SESSION_CWD = join(tmpdir(), 'dodami-claude-sessions');

export class ClaudeSession {
  private proc?: ChildProcessWithoutNullStreams;
  private buf = '';
  private stderrTail = '';
  private turn?: Turn;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private opts: SessionOptions) {}

  get busy() {
    return !!this.turn;
  }

  private ensure() {
    if (this.proc && this.proc.exitCode === null && !this.proc.killed) return this.proc;
    mkdirSync(SESSION_CWD, { recursive: true });
    const args = [
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--model', this.opts.model,
      '--tools', '',
      '--strict-mcp-config',
      '--setting-sources', '',
      '--disable-slash-commands',
      '--no-session-persistence',
      // Windows 명령줄은 약 32,000자까지라 긴 시스템 프롬프트(예: Astryx 참조)는 파일로 넘긴다.
      ...(this.opts.systemPrompt.length > 6000
        ? ['--system-prompt-file', this.promptFile()]
        : ['--system-prompt', this.opts.systemPrompt]),
    ];
    const proc = spawn('claude', args, { cwd: SESSION_CWD, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.buf = '';
    this.stderrTail = '';
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d: string) => {
      this.buf += d;
      let i: number;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.onLine(line);
      }
    });
    proc.stderr.on('data', (d: string) => {
      this.stderrTail = (this.stderrTail + d).slice(-2000);
    });
    proc.on('error', (err) => {
      this.fail(new AiError(`Claude CLI 를 실행하지 못했습니다: ${err.message}`, 'process'));
      this.proc = undefined;
    });
    proc.on('exit', (code) => {
      if (this.proc === proc) this.proc = undefined;
      const tail = this.stderrTail.trim().split('\n').slice(-3).join(' ');
      this.fail(new AiError(`Claude CLI 가 종료되었습니다(code ${code}). ${tail}`, classifyError(tail) === 'other' ? 'process' : classifyError(tail)));
    });
    console.log(`[claude:${this.opts.label}] 시작 (model=${this.opts.model})`);
    this.proc = proc;
    return proc;
  }

  private promptFile() {
    const file = join(SESSION_CWD, `system-${this.opts.label}.md`);
    writeFileSync(file, this.opts.systemPrompt, 'utf8');
    return file;
  }

  private onLine(line: string) {
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    const turn = this.turn;
    if (!turn) return;
    if (m.type === 'stream_event') {
      const delta = m.event?.delta;
      if (m.event?.type === 'content_block_delta' && delta?.type === 'text_delta' && typeof delta.text === 'string') {
        turn.text += delta.text;
        turn.onText?.(delta.text);
      }
      return;
    }
    if (m.type === 'result') {
      this.turn = undefined;
      clearTimeout(turn.timer);
      const resultText: string = typeof m.result === 'string' ? m.result : '';
      if (m.is_error || m.subtype !== 'success') {
        const msg = resultText || m.subtype || '알 수 없는 오류';
        const kind = classifyError(msg);
        // 한도 초과나 인증 오류 시 기존 프로세스를 닫아 다음 호출이 새 로그인 계정을 쓰게 한다.
        if (kind === 'rate_limit' || kind === 'auth') this.closeProc();
        turn.reject(new AiError(msg, kind));
      } else {
        turn.resolve(turn.text || resultText);
      }
    }
  }

  private fail(err: Error) {
    const turn = this.turn;
    if (!turn) return;
    this.turn = undefined;
    clearTimeout(turn.timer);
    turn.reject(err);
  }

  /** 메시지 하나를 보내고 응답 글자 전체를 돌려준다. 순서대로 하나씩 처리한다. */
  ask(text: string, onText?: (delta: string) => void): Promise<string> {
    const run = () =>
      new Promise<string>((resolve, reject) => {
        let proc: ChildProcessWithoutNullStreams;
        try {
          proc = this.ensure();
        } catch (e: any) {
          reject(new AiError(String(e?.message ?? e), 'process'));
          return;
        }
        const timer = setTimeout(() => {
          this.fail(new AiError('Claude 응답이 너무 오래 걸려 중단했습니다.', 'timeout'));
          this.proc?.kill();
        }, this.opts.turnTimeoutMs ?? 180_000);
        this.turn = { text: '', onText, resolve, reject, timer };
        proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
      });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private closeProc() {
    const proc = this.proc;
    this.proc = undefined;
    if (!proc) return;
    try {
      proc.stdin.end();
    } catch {}
    setTimeout(() => proc.exitCode === null && proc.kill(), 1500);
  }

  /** 기존 CLI 프로세스만 닫아 다음 요청에서 새로 로그인된 계정으로 프로세스를 다시 띄운다. */
  reset() {
    this.fail(new AiError('계정 전환을 위해 세션을 초기화했습니다.', 'process'));
    this.closeProc();
  }

  close() {
    this.fail(new AiError('세션을 닫았습니다.', 'process'));
    this.closeProc();
  }
}

/** ```json 같은 코드펜스를 벗기고 JSON 객체 하나를 꺼낸다. */
export function extractJsonObject<T = any>(text: string): T {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e < s) throw new AiError('AI 응답에서 JSON 을 찾지 못했습니다.', 'other');
  try {
    return JSON.parse(text.slice(s, e + 1));
  } catch {
    throw new AiError('AI 응답 JSON 을 읽지 못했습니다.', 'other');
  }
}
