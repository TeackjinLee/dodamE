// Antigravity CLI (agy) 를 stream-json 모드로 호출하고 --resume <conversation_id> 로 회의 맥락을 이어간다.
// 개인 Google 계정 로그인(API 키 불필요)으로 Gemini 4 모델을 바로 사용할 수 있다.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getAgyCommand } from './agyAuth';
import { AiError, classifyError, type SessionOptions } from './claudeSession';
import type { CliSession } from './cliSession';

const ROOT_CWD = join(tmpdir(), 'dodami-agy-sessions');
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const stripAnsi = (s: string) => s.replace(ANSI_RE, '');

const NO_TOOLS_PREAMBLE = [
  '# 역할 및 출력 규칙',
  '',
  '중요 규칙:',
  '- 이 세션은 회의 보조 앱 "도담이"의 텍스트·JSON·HTML 생성 전용 세션이다.',
  '- 파일 읽기/쓰기, 터미널 명령, 웹 검색, 브라우저 등 어떤 도구(tool)도 절대 호출하지 말고, 아래 지시에 맞는 최종 응답 텍스트만 바로 출력하라.',
  '- 불필요한 인사말이나 메타 설명 없이 요구된 형식 그대로 출력하라.',
  '',
].join('\n');

export class AgySession implements CliSession {
  private proc?: ChildProcessWithoutNullStreams;
  private conversationId?: string;
  private sessionDir?: string;
  private uid = Math.random().toString(36).slice(2, 8);
  private queue: Promise<unknown> = Promise.resolve();
  private active = false;

  constructor(private opts: SessionOptions) {}

  get busy() {
    return this.active;
  }

  private ensureSessionDir(): string {
    if (this.sessionDir) return this.sessionDir;
    const safeLabel = this.opts.label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = join(ROOT_CWD, `${safeLabel}-${this.uid}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'AGENTS.md'), NO_TOOLS_PREAMBLE + this.opts.systemPrompt, 'utf8');
    this.sessionDir = dir;
    return dir;
  }

  private runTurn(text: string, onText?: (delta: string) => void, allowResume = true): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const cwd = this.ensureSessionDir();
      const resuming = allowResume && !!this.conversationId;
      const promptText = resuming
        ? text
        : `[시스템 지시]\n도구를 절대 호출하지 말고 아래 규칙과 요청에 따라 최종 결과만 바로 출력하라.\n\n${
            this.opts.systemPrompt.length <= 12_000 ? `${this.opts.systemPrompt}\n\n` : '현재 폴더의 AGENTS.md 규칙을 반드시 따르라.\n\n'
          }[요청]\n${text}`;

      const args = [
        '--output-format', 'stream-json',
        '--disable-slash-commands',
      ];
      if (this.opts.model) {
        args.push('--model', this.opts.model);
      }
      if (resuming && this.conversationId) {
        args.push('--resume', this.conversationId);
      }

      // Windows 명령줄 길이 제한(~32KB)을 피하기 위해 긴 프롬프트는 stdin 으로 전달한다.
      const useArgPrompt = promptText.length <= 20_000;
      if (useArgPrompt) {
        args.push('-p', promptText);
      }

      const cmd = getAgyCommand();
      const proc = spawn(cmd, args, {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.proc = proc;
      this.active = true;

      let buf = '';
      let stderrTail = '';
      let rawStdoutTail = '';
      let acc = '';
      let settled = false;

      const finish = (err?: Error, value?: string) => {
        if (settled) return;
        settled = true;
        this.active = false;
        clearTimeout(timer);
        if (this.proc === proc) this.proc = undefined;
        if (err) reject(err);
        else resolve(value ?? '');
      };

      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        finish(new AiError('Gemini(agy) 응답이 너무 오래 걸려 중단했습니다.', 'timeout'));
      }, this.opts.turnTimeoutMs ?? 180_000);

      const handleLine = (line: string) => {
        let m: any;
        try {
          m = JSON.parse(line);
        } catch {
          return;
        }
        const convId = m.conversation_id || m.result?.conversation_id || m.step_update?.conversation_id;
        if (typeof convId === 'string' && convId) {
          this.conversationId = convId;
        }
        if (m.event === 'step_update') {
          const su = m.step_update;
          if (su?.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta) {
            acc += su.text_delta;
            onText?.(su.text_delta);
          }
          return;
        }
        if (m.event === 'result') {
          const r = m.result ?? {};
          const status = String(r.status ?? '').toUpperCase();
          if (status === 'SUCCESS' || (!status && !r.error)) {
            const finalText = acc || (typeof r.response === 'string' ? r.response : '');
            finish(undefined, finalText);
          } else {
            const rawMsg = stripAnsi(String(r.error?.message ?? r.error ?? r.response ?? status ?? 'Gemini(agy) 요청 실패')).trim();
            const kind = classifyError(rawMsg);
            if (kind === 'rate_limit' || kind === 'auth') this.conversationId = undefined;
            finish(new AiError(rawMsg, kind));
          }
        }
      };

      proc.stdout.setEncoding('utf8');
      proc.stderr.setEncoding('utf8');
      proc.stdout.on('data', (d: string) => {
        rawStdoutTail = (rawStdoutTail + d).slice(-2000);
        buf += d;
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) handleLine(line);
        }
      });
      proc.stderr.on('data', (d: string) => {
        stderrTail = (stderrTail + d).slice(-2000);
      });
      proc.on('error', (err) => {
        finish(new AiError(`Antigravity CLI(agy)를 실행하지 못했습니다: ${err.message}`, 'process'));
      });
      proc.on('exit', (code) => {
        if (buf.trim()) handleLine(buf.trim());
        if (settled) return;
        if (code === 0 && acc) {
          finish(undefined, acc);
          return;
        }
        const tail = stripAnsi(stderrTail || rawStdoutTail).trim().split('\n').slice(-3).join(' ');
        const kind = classifyError(tail);
        if (kind === 'rate_limit' || kind === 'auth') this.conversationId = undefined;
        finish(new AiError(tail || `Antigravity CLI(agy)가 종료되었습니다(code ${code}).`, kind === 'other' ? 'process' : kind));
      });

      console.log(`[agy:${this.opts.label}] 호출 (model=${this.opts.model || 'default'}${resuming && this.conversationId ? `, resume=${this.conversationId.slice(0, 8)}` : ''})`);
      try {
        if (!useArgPrompt) {
          proc.stdin.write(promptText);
        }
        proc.stdin.end();
      } catch (e: any) {
        finish(new AiError(`agy 입력 전송 실패: ${e?.message ?? String(e)}`, 'process'));
      }
    });
  }

  ask(text: string, onText?: (delta: string) => void): Promise<string> {
    const run = async () => {
      try {
        return await this.runTurn(text, onText, true);
      } catch (e) {
        if (this.conversationId && e instanceof AiError && /conversation|resume|not found/i.test(e.message)) {
          this.conversationId = undefined;
          return this.runTurn(text, onText, false);
        }
        throw e;
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  reset() {
    this.conversationId = undefined;
    const proc = this.proc;
    this.proc = undefined;
    if (proc) {
      try {
        proc.kill();
      } catch {}
    }
  }

  close() {
    this.reset();
    if (this.sessionDir) {
      const dir = this.sessionDir;
      this.sessionDir = undefined;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  }
}
