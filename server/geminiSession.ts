// 로그인된 Gemini CLI (@google/gemini-cli) 를 비대화형 stream-json 모드로 호출하고
// --resume <session_id> 로 회의 맥락을 이어간다.
// Google OAuth 계정 로그인 또는 Gemini API 키 둘 다 지원한다.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AiError, classifyError, type SessionOptions } from './claudeSession';
import type { CliSession } from './cliSession';
import { getStoredGeminiApiKey, getStoredGeminiCloudProject, resolveGeminiLaunch } from './geminiAuth';

const SESSION_CWD = join(tmpdir(), 'dodami-gemini-sessions');
const AUTH_PROMPT_RE = /Opening authentication page in your browser|Please set an Auth method|Enter the authorization code|Do you want to continue\?\s*\[Y\/n\]/i;
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const stripAnsi = (s: string) => s.replace(ANSI_RE, '');

function friendlyGeminiError(raw: string): string {
  const msg = stripAnsi(raw).trim();
  if (/no longer supported for Gemini Code Assist for individuals/i.test(msg)) {
    return '개인 Google 계정의 Gemini Code Assist OAuth가 Google 정책으로 종료되었습니다. 아래에서 [API 키로 연결](Google AI Studio 무료 키)을 입력하거나, Google Cloud 계정은 [GCP 프로젝트 ID]를 설정해 주세요.';
  }
  return msg;
}

export class GeminiSession implements CliSession {
  private proc?: ChildProcessWithoutNullStreams;
  private sessionId?: string;
  private promptFilePath?: string;
  private uid = Math.random().toString(36).slice(2, 8);
  private queue: Promise<unknown> = Promise.resolve();
  private active = false;

  constructor(private opts: SessionOptions) {}

  get busy() {
    return this.active;
  }

  private ensurePromptFile(): string {
    if (this.promptFilePath) return this.promptFilePath;
    mkdirSync(SESSION_CWD, { recursive: true });
    const safeLabel = this.opts.label.replace(/[^a-zA-Z0-9_-]/g, '_');
    const file = join(SESSION_CWD, `system-${safeLabel}-${this.uid}.md`);
    writeFileSync(file, this.opts.systemPrompt, 'utf8');
    this.promptFilePath = file;
    return file;
  }

  private runTurn(text: string, onText?: (delta: string) => void, allowResume = true): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const launch = resolveGeminiLaunch();
      if (!launch) {
        reject(new AiError('Gemini CLI(@google/gemini-cli)를 찾지 못했습니다.', 'process'));
        return;
      }

      const systemFile = this.ensurePromptFile();
      const args = [...launch.prefixArgs, '-p', '', '-o', 'stream-json', '-e', 'none', '--skip-trust'];
      if (this.opts.model && this.opts.model !== 'auto') {
        args.push('-m', this.opts.model);
      }
      if (allowResume && this.sessionId) {
        args.push('--resume', this.sessionId);
      }

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        GEMINI_SYSTEM_MD: systemFile,
        GEMINI_CLI_TRUST_WORKSPACE: 'true',
      };
      const apiKey = getStoredGeminiApiKey();
      const cloudProject = getStoredGeminiCloudProject();
      if (apiKey) {
        env.GEMINI_API_KEY = apiKey;
        delete env.GOOGLE_GENAI_USE_VERTEXAI;
        delete env.GOOGLE_GENAI_USE_GCA;
      } else if (cloudProject) {
        env.GOOGLE_CLOUD_PROJECT = cloudProject;
        env.GOOGLE_CLOUD_PROJECT_ID = cloudProject;
      }

      const proc = spawn(launch.command, args, {
        cwd: SESSION_CWD,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: launch.shell,
      });
      this.proc = proc;
      this.active = true;

      let buf = '';
      let stderrTail = '';
      let rawStdoutTail = '';
      let acc = '';
      let lastError = '';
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

      const abortForAuth = () => {
        try {
          proc.kill();
        } catch {}
        this.sessionId = undefined;
        finish(new AiError('Gemini 로그인이 필요합니다. 상단 [계정]에서 Google 로그인 또는 API 키를 연결해 주세요.', 'auth'));
      };

      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
        finish(new AiError('Gemini 응답이 너무 오래 걸려 중단했습니다.', 'timeout'));
      }, this.opts.turnTimeoutMs ?? 180_000);

      const handleLine = (line: string) => {
        if (AUTH_PROMPT_RE.test(line)) {
          abortForAuth();
          return;
        }
        let m: any;
        try {
          m = JSON.parse(line);
        } catch {
          return;
        }
        if (m.type === 'init' && typeof m.session_id === 'string' && m.session_id) {
          this.sessionId = m.session_id;
          return;
        }
        if (m.type === 'message' && m.role === 'assistant' && typeof m.content === 'string') {
          if (m.delta || !acc) {
            acc += m.content;
            onText?.(m.content);
          }
          return;
        }
        if (m.type === 'error') {
          const msg = typeof m.message === 'string' ? m.message : '';
          if (msg && m.severity === 'error') lastError = msg;
          return;
        }
        if (m.type === 'result') {
          if (m.status === 'error') {
            const rawMsg = stripAnsi(String(m.error?.message || lastError || 'Gemini 요청 실패')).trim();
            const kind = classifyError(rawMsg);
            if (kind === 'rate_limit' || kind === 'auth') this.sessionId = undefined;
            finish(new AiError(friendlyGeminiError(rawMsg), kind));
          } else {
            finish(undefined, acc);
          }
        }
      };

      proc.stdout.setEncoding('utf8');
      proc.stderr.setEncoding('utf8');
      proc.stdout.on('data', (d: string) => {
        rawStdoutTail = (rawStdoutTail + d).slice(-2000);
        if (AUTH_PROMPT_RE.test(rawStdoutTail)) {
          abortForAuth();
          return;
        }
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
        if (AUTH_PROMPT_RE.test(stderrTail)) {
          abortForAuth();
        }
      });
      proc.on('error', (err) => {
        finish(new AiError(`Gemini CLI 를 실행하지 못했습니다: ${err.message}`, 'process'));
      });
      proc.on('exit', (code) => {
        if (buf.trim()) handleLine(buf.trim());
        if (settled) return;
        if (code === 0 && acc) {
          finish(undefined, acc);
          return;
        }
        const rawTail = stripAnsi(lastError || stderrTail || rawStdoutTail).trim().split('\n').slice(-3).join(' ');
        const kind = classifyError(rawTail);
        if (kind === 'rate_limit' || kind === 'auth') this.sessionId = undefined;
        finish(new AiError(friendlyGeminiError(rawTail) || `Gemini CLI 가 종료되었습니다(code ${code}).`, kind === 'other' ? 'process' : kind));
      });

      console.log(`[gemini:${this.opts.label}] 호출 (model=${this.opts.model || 'auto'}${allowResume && this.sessionId ? `, resume=${this.sessionId.slice(0, 8)}` : ''})`);
      try {
        proc.stdin.write(text);
        proc.stdin.end();
      } catch (e: any) {
        finish(new AiError(`Gemini 입력 전송 실패: ${e?.message ?? String(e)}`, 'process'));
      }
    });
  }

  ask(text: string, onText?: (delta: string) => void): Promise<string> {
    const run = async () => {
      try {
        return await this.runTurn(text, onText, true);
      } catch (e) {
        // --resume 세션이 만료됐거나 찾을 수 없으면 새 세션으로 1회 자동 복구한다.
        if (this.sessionId && e instanceof AiError && /session|resume|not found/i.test(e.message)) {
          this.sessionId = undefined;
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
    this.sessionId = undefined;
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
  }
}
