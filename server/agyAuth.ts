// Antigravity CLI (agy) 설치 경로 탐색, Google 로그인·할당량 상태 확인, 계정 전환 안내 관리.
// 개인 Google 계정 로그인(API 키 불필요)으로 Gemini 4 모델을 실행한다.

import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CliAuthStatus } from '../shared/types';

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const stripAnsi = (s: string) => s.replace(ANSI_RE, '');

/** Windows 공식 설치 경로(%LOCALAPPDATA%\agy\bin\agy.exe)를 우선 탐색해 PATH 재시작 없이도 바로 찾는다. */
export function resolveAgyBinary(): string | null {
  const candidates: string[] = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'));
  }
  candidates.push(join(homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe'));
  candidates.push(join(homedir(), '.local', 'bin', 'agy'));
  candidates.push('/usr/local/bin/agy');
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function getAgyCommand(): string {
  return resolveAgyBinary() ?? 'agy';
}

function parseUsageSummary(stdout: string): { hasQuota: boolean; quotas: string[] } {
  const lines = stripAnsi(stdout)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const quotas: string[] = [];
  for (const line of lines) {
    const parts = line.split('\t').map((s) => s.trim());
    if (parts.length >= 3 && /^gemini/i.test(parts[0])) {
      const label = /five hour/i.test(parts[1]) ? '5시간 잔여' : /weekly/i.test(parts[1]) ? '주간 잔여' : parts[1];
      if (parts[2] && parts[2] !== 'disabled') {
        quotas.push(`Gemini ${label} ${parts[2]}`);
      }
    }
  }
  return { hasQuota: lines.some((l) => /limit remaining/i.test(l)), quotas };
}

function runAgyUsage(): Promise<{ ok: boolean; stdout: string; stderr: string; notFound?: boolean }> {
  const cmd = getAgyCommand();
  return new Promise((resolve) => {
    execFile(cmd, ['usage'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 }, (err, stdout, stderr) => {
      if (err && (err as any).code === 'ENOENT') {
        resolve({ ok: false, stdout: '', stderr: '', notFound: true });
        return;
      }
      resolve({ ok: !err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
    });
  });
}

let loginState: CliAuthStatus['loginState'] = 'idle';
let loginError: string | undefined;

export async function getAgyAuthStatus(): Promise<CliAuthStatus> {
  const bin = resolveAgyBinary();
  const res = await runAgyUsage();
  if (res.notFound) {
    return {
      loggedIn: false,
      cliInstalled: false,
      loginState: 'error',
      loginError: 'Antigravity CLI(agy)가 설치되어 있지 않습니다. PowerShell에서 irm https://antigravity.google/cli/install.ps1 | iex 로 설치해 주세요.',
    };
  }
  const { hasQuota, quotas } = parseUsageSummary(res.stdout);
  const combined = stripAnsi(`${res.stdout}\n${res.stderr}`).trim();
  const loggedIn = res.ok && (hasQuota || !/log ?in|unauthenticated|sign in/i.test(combined));
  if (loginState === 'pending' && loggedIn) {
    loginState = 'success';
    loginError = undefined;
  }
  return {
    loggedIn,
    cliInstalled: !!bin || !res.notFound,
    authMethod: loggedIn ? 'antigravity-google' : undefined,
    subscriptionType: loggedIn ? 'Google 로그인 (agy)' : undefined,
    quotaSummary: quotas.length ? quotas : undefined,
    loginState,
    loginOutput: combined ? combined.slice(-600) : undefined,
    loginError: loggedIn ? undefined : loginError || (!res.ok ? combined.slice(-300) || undefined : undefined),
  };
}

/** Windows 에서는 agy 인터랙티브 터미널 창을 열어 Google 로그인(/logout 후 재로그인 포함)을 바로 진행할 수 있게 돕는다. */
export async function startAgyLogin(): Promise<CliAuthStatus> {
  const cmd = getAgyCommand();
  loginState = 'pending';
  loginError = undefined;
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '""', 'powershell.exe', '-NoExit', '-Command', `& "${cmd}"`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
    }
    console.log(`[agy-auth] 인터랙티브 로그인 터미널 실행 (${cmd})`);
  } catch (e: any) {
    loginState = 'error';
    loginError = `agy 로그인 터미널 실행 실패: ${e?.message ?? String(e)}`;
  }
  return getAgyAuthStatus();
}
