// Claude CLI 계정 상태 조회·로그아웃·다른 계정 로그인 관리.
// 웹 화면 자체에서 로그인 상태를 확인하고, OAuth 브라우저 로그인 및 코드 입력까지 처리한다.

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import type { ClaudeAuthStatus } from '../shared/types';

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const URL_RE = /https:\/\/[^\s"'<>)\]]+/;

function stripAnsi(s: string) {
  return s.replace(ANSI_RE, '');
}

let loginProc: ChildProcess | undefined;
let loginState: ClaudeAuthStatus['loginState'] = 'idle';
let loginUrl: string | undefined;
let loginOutput = '';
let loginError: string | undefined;

function readCliStatus(): Promise<{ loggedIn: boolean; email?: string; authMethod?: string; subscriptionType?: string; orgName?: string }> {
  return new Promise((resolve) => {
    execFile('claude', ['auth', 'status'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 }, (_err, stdout) => {
      try {
        const parsed = JSON.parse(String(stdout || '{}'));
        resolve({
          loggedIn: !!parsed.loggedIn,
          email: typeof parsed.email === 'string' && parsed.email ? parsed.email : undefined,
          authMethod: typeof parsed.authMethod === 'string' && parsed.authMethod ? parsed.authMethod : undefined,
          subscriptionType: typeof parsed.subscriptionType === 'string' && parsed.subscriptionType ? parsed.subscriptionType : undefined,
          orgName: typeof parsed.orgName === 'string' && parsed.orgName ? parsed.orgName : undefined,
        });
      } catch {
        resolve({ loggedIn: false });
      }
    });
  });
}

function runLogout(): Promise<void> {
  return new Promise((resolve) => {
    execFile('claude', ['auth', 'logout'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 }, () => resolve());
  });
}

export function killLoginProc() {
  if (!loginProc) return;
  try {
    loginProc.kill();
  } catch {}
  loginProc = undefined;
}

export async function getClaudeAuthStatus(): Promise<ClaudeAuthStatus> {
  const cli = await readCliStatus();
  if (loginState === 'pending' && cli.loggedIn && !loginProc) {
    loginState = 'success';
  }
  const cleanOut = loginOutput.trim();
  const needsCode = loginState === 'pending' && /paste code|enter code|authentication code|인증 코드/i.test(cleanOut);
  return {
    ...cli,
    loginState,
    loginUrl,
    loginOutput: cleanOut ? cleanOut.slice(-800) : undefined,
    loginError,
    needsCode,
  };
}

export async function logoutClaude(): Promise<ClaudeAuthStatus> {
  killLoginProc();
  loginState = 'idle';
  loginUrl = undefined;
  loginOutput = '';
  loginError = undefined;
  await runLogout();
  console.log('[claude-auth] 로그아웃 완료');
  return getClaudeAuthStatus();
}

export async function startClaudeLogin(opts: { email?: string; mode?: 'claudeai' | 'console'; switchAccount?: boolean } = {}): Promise<ClaudeAuthStatus> {
  killLoginProc();
  loginState = 'pending';
  loginUrl = undefined;
  loginOutput = '';
  loginError = undefined;

  if (opts.switchAccount !== false) {
    await runLogout();
  }

  const args = ['auth', 'login', opts.mode === 'console' ? '--console' : '--claudeai'];
  const email = opts.email?.trim();
  if (email) args.push('--email', email);

  const proc = spawn('claude', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  loginProc = proc;

  let notifyReady: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    notifyReady = resolve;
    setTimeout(resolve, 1800);
  });

  const onChunk = (chunk: Buffer | string) => {
    const text = stripAnsi(String(chunk));
    loginOutput = (loginOutput + text).slice(-4000);
    const urlMatch = loginOutput.match(URL_RE);
    if (urlMatch && !loginUrl) {
      loginUrl = urlMatch[0];
      notifyReady?.();
    }
    const line = text.trim();
    if (line) console.log('[claude-auth]', line.slice(0, 200));
  };

  proc.stdout?.on('data', onChunk);
  proc.stderr?.on('data', onChunk);
  proc.on('error', (err) => {
    if (loginProc === proc) loginProc = undefined;
    loginState = 'error';
    loginError = `Claude CLI 실행 실패: ${err.message}`;
    notifyReady?.();
  });
  proc.on('exit', (code) => {
    if (loginProc === proc) loginProc = undefined;
    if (code === 0) {
      loginState = 'success';
      loginError = undefined;
    } else if (loginState === 'pending') {
      loginState = 'error';
      const tail = loginOutput.trim().split('\n').slice(-2).join(' ');
      loginError = tail || `로그인 프로세스가 종료되었습니다 (code ${code})`;
    }
    notifyReady?.();
  });

  console.log(`[claude-auth] 로그인 시작 (${args.join(' ')})`);
  await ready;
  return getClaudeAuthStatus();
}

export function submitClaudeLoginCode(code: string): boolean {
  const c = code.trim();
  if (!c || !loginProc?.stdin?.writable) return false;
  loginProc.stdin.write(c + '\n');
  console.log('[claude-auth] 인증 코드 전달됨');
  return true;
}
