// Gemini CLI 계정 상태 조회·로그아웃·Google OAuth 로그인·API 키 연결 관리.
// 웹 화면 자체에서 Google 로그인 또는 Gemini API 키를 연결·전환할 수 있다.

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GeminiAuthStatus } from '../shared/types';

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;
const GOOGLE_AUTH_URL_RE = /https:\/\/accounts\.google\.com\/[^\s"'<>)\]]+/;
const ANY_URL_RE = /https:\/\/[^\s"'<>)\]]+/;

function stripAnsi(s: string) {
  return s.replace(ANSI_RE, '');
}

function geminiHomeDir() {
  const base = process.env.GEMINI_CLI_HOME || homedir();
  return join(base, '.gemini');
}

const ACCOUNTS_PATH = () => join(geminiHomeDir(), 'google_accounts.json');
const OAUTH_CREDS_PATH = () => join(geminiHomeDir(), 'oauth_creds.json');
const SETTINGS_PATH = () => join(geminiHomeDir(), 'settings.json');
const DODAMI_KEY_PATH = () => join(geminiHomeDir(), 'dodami-gemini-auth.json');

export interface GeminiLaunchSpec {
  command: string;
  prefixArgs: string[];
  shell: boolean;
}

/** Windows 에서는 .cmd/.ps1 껍데기 대신 설치된 @google/gemini-cli 번들(node gemini.js)을 직접 실행해 인용·종료 오류를 피한다. */
export function resolveGeminiLaunch(): GeminiLaunchSpec | null {
  const candidates: string[] = [];
  if (process.env.APPDATA) {
    candidates.push(join(process.env.APPDATA, 'npm', 'node_modules', '@google', 'gemini-cli', 'bundle', 'gemini.js'));
  }
  candidates.push(join(homedir(), 'AppData', 'Roaming', 'npm', 'node_modules', '@google', 'gemini-cli', 'bundle', 'gemini.js'));
  candidates.push('/usr/local/lib/node_modules/@google/gemini-cli/bundle/gemini.js');
  candidates.push('/usr/lib/node_modules/@google/gemini-cli/bundle/gemini.js');
  for (const p of candidates) {
    if (existsSync(p)) {
      return { command: process.execPath, prefixArgs: [p], shell: false };
    }
  }
  return { command: 'gemini', prefixArgs: [], shell: process.platform === 'win32' };
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

interface DodamiGeminiConfig {
  apiKey?: string;
  cloudProject?: string;
  savedAt?: number;
}

function readDodamiConfig(): DodamiGeminiConfig {
  return readJsonSafe<DodamiGeminiConfig>(DODAMI_KEY_PATH()) ?? {};
}

function writeDodamiConfig(patch: Partial<DodamiGeminiConfig>) {
  mkdirSync(geminiHomeDir(), { recursive: true });
  const next: DodamiGeminiConfig = { ...readDodamiConfig(), ...patch, savedAt: Date.now() };
  if (!next.apiKey) delete next.apiKey;
  if (!next.cloudProject) delete next.cloudProject;
  writeFileSync(DODAMI_KEY_PATH(), JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
}

export function getStoredGeminiApiKey(): string | undefined {
  const k = readDodamiConfig().apiKey?.trim();
  if (k) return k;
  const envKey = process.env.GEMINI_API_KEY?.trim();
  return envKey || undefined;
}

export function getStoredGeminiCloudProject(): string | undefined {
  const p = readDodamiConfig().cloudProject?.trim();
  if (p) return p;
  const envProj = (process.env.GOOGLE_CLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT_ID)?.trim();
  return envProj || undefined;
}

function maskApiKey(k: string) {
  if (k.length <= 10) return 'API Key';
  return `${k.slice(0, 6)}…${k.slice(-4)}`;
}

function setSelectedAuthType(selectedType: 'oauth-personal' | 'gemini-api-key') {
  const dir = geminiHomeDir();
  mkdirSync(dir, { recursive: true });
  const file = SETTINGS_PATH();
  const current = readJsonSafe<Record<string, any>>(file) ?? {};
  const security = typeof current.security === 'object' && current.security ? { ...current.security } : {};
  const auth = typeof security.auth === 'object' && security.auth ? { ...security.auth } : {};
  if (auth.selectedType === selectedType) return;
  auth.selectedType = selectedType;
  security.auth = auth;
  current.security = security;
  writeFileSync(file, JSON.stringify(current, null, 2) + '\n', 'utf8');
}

function clearCachedGoogleAuthFiles() {
  try {
    rmSync(OAUTH_CREDS_PATH(), { force: true });
  } catch {}
  try {
    const acc = readJsonSafe<{ active?: string | null; old?: string[] }>(ACCOUNTS_PATH());
    if (acc && acc.active) {
      const old = Array.isArray(acc.old) ? acc.old.filter((x) => x && x !== acc.active) : [];
      old.unshift(acc.active);
      writeFileSync(ACCOUNTS_PATH(), JSON.stringify({ active: null, old: old.slice(0, 10) }, null, 2) + '\n', 'utf8');
    }
  } catch {}
}

function clearStoredApiKey() {
  try {
    const cur = readDodamiConfig();
    if (cur.cloudProject) {
      writeDodamiConfig({ apiKey: undefined });
    } else {
      rmSync(DODAMI_KEY_PATH(), { force: true });
    }
  } catch {}
}

let loginProc: ChildProcess | undefined;
let loginState: GeminiAuthStatus['loginState'] = 'idle';
let loginUrl: string | undefined;
let loginOutput = '';
let loginError: string | undefined;

export function killGeminiLoginProc() {
  if (!loginProc) return;
  try {
    loginProc.kill();
  } catch {}
  loginProc = undefined;
}

function readLocalAuthState(): { loggedIn: boolean; email?: string; authMethod?: string; subscriptionType?: string; cloudProject?: string; cliInstalled: boolean } {
  const launch = resolveGeminiLaunch();
  const cliInstalled = !!launch;

  const cfg = readDodamiConfig();
  const savedApi = cfg.apiKey?.trim();
  const cloudProject = cfg.cloudProject?.trim() || (process.env.GOOGLE_CLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT_ID)?.trim() || undefined;
  const envApi = process.env.GEMINI_API_KEY?.trim();
  const accounts = readJsonSafe<{ active?: string | null; old?: string[] }>(ACCOUNTS_PATH());
  const activeEmail = typeof accounts?.active === 'string' && accounts.active.trim() ? accounts.active.trim() : undefined;
  const oauthCreds = readJsonSafe<{ access_token?: string; refresh_token?: string }>(OAUTH_CREDS_PATH());
  const hasOauthCreds = !!(oauthCreds?.access_token || oauthCreds?.refresh_token);

  if (savedApi) {
    return { loggedIn: true, email: maskApiKey(savedApi), authMethod: 'api-key', subscriptionType: 'API Key', cloudProject, cliInstalled };
  }
  if (activeEmail || hasOauthCreds) {
    return {
      loggedIn: true,
      email: activeEmail,
      authMethod: 'oauth-personal',
      subscriptionType: cloudProject ? `GCP · ${cloudProject}` : 'Google 계정',
      cloudProject,
      cliInstalled,
    };
  }
  if (envApi) {
    return { loggedIn: true, email: maskApiKey(envApi), authMethod: 'api-key', subscriptionType: 'API Key (환경변수)', cloudProject, cliInstalled };
  }
  return { loggedIn: false, cloudProject, cliInstalled };
}

export async function getGeminiAuthStatus(): Promise<GeminiAuthStatus> {
  const local = readLocalAuthState();
  if (loginState === 'pending' && local.loggedIn && !loginProc) {
    loginState = 'success';
  }
  const cleanOut = loginOutput.trim();
  const needsCode = loginState === 'pending' && /enter the authorization code|authorization code|인증 코드/i.test(cleanOut);
  return {
    ...local,
    loginState,
    loginUrl,
    loginOutput: cleanOut ? cleanOut.slice(-800) : undefined,
    loginError,
    needsCode,
  };
}

export async function logoutGemini(): Promise<GeminiAuthStatus> {
  killGeminiLoginProc();
  loginState = 'idle';
  loginUrl = undefined;
  loginOutput = '';
  loginError = undefined;
  clearCachedGoogleAuthFiles();
  clearStoredApiKey();
  try {
    setSelectedAuthType('oauth-personal');
  } catch {}
  console.log('[gemini-auth] 로그아웃 완료');
  return getGeminiAuthStatus();
}

export async function saveGeminiApiKey(apiKey: string): Promise<GeminiAuthStatus> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    loginState = 'error';
    loginError = 'Gemini API 키를 입력해 주세요.';
    return getGeminiAuthStatus();
  }
  killGeminiLoginProc();
  writeDodamiConfig({ apiKey: trimmed });
  setSelectedAuthType('gemini-api-key');
  loginState = 'success';
  loginUrl = undefined;
  loginOutput = '';
  loginError = undefined;
  console.log('[gemini-auth] API 키 저장 완료');
  return getGeminiAuthStatus();
}

export async function saveGeminiCloudProject(cloudProject: string): Promise<GeminiAuthStatus> {
  const trimmed = cloudProject.trim();
  writeDodamiConfig({ cloudProject: trimmed || undefined });
  if (trimmed && !readDodamiConfig().apiKey) {
    setSelectedAuthType('oauth-personal');
  }
  loginError = undefined;
  console.log(`[gemini-auth] GCP 프로젝트 ID ${trimmed ? `저장 (${trimmed})` : '해제'}`);
  return getGeminiAuthStatus();
}

export async function startGeminiLogin(opts: { switchAccount?: boolean; manualCode?: boolean } = {}): Promise<GeminiAuthStatus> {
  killGeminiLoginProc();
  loginState = 'pending';
  loginUrl = undefined;
  loginOutput = '';
  loginError = undefined;

  const launch = resolveGeminiLaunch();
  if (!launch) {
    loginState = 'error';
    loginError = 'Gemini CLI(@google/gemini-cli)가 설치되어 있지 않습니다.';
    return getGeminiAuthStatus();
  }

  try {
    clearStoredApiKey();
    if (opts.switchAccount !== false) {
      clearCachedGoogleAuthFiles();
    }
    setSelectedAuthType('oauth-personal');
  } catch (e: any) {
    loginState = 'error';
    loginError = `Gemini 인증 설정 준비 실패: ${e?.message ?? String(e)}`;
    return getGeminiAuthStatus();
  }

  const loginCwd = join(tmpdir(), 'dodami-gemini-sessions');
  mkdirSync(loginCwd, { recursive: true });

  // OAuth 로그인을 트리거하는 최소 호출: 브라우저 인증 후 토큰·google_accounts.json 을 저장하고 종료한다.
  const args = [...launch.prefixArgs, '-p', 'Reply with OK', '-m', 'gemini-3.1-flash-lite', '-e', 'none', '--skip-trust', '-o', 'text'];
  const env: NodeJS.ProcessEnv = { ...process.env, GEMINI_CLI_TRUST_WORKSPACE: 'true' };
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_GENAI_USE_VERTEXAI;
  delete env.GOOGLE_GENAI_USE_GCA;
  if (opts.manualCode) env.NO_BROWSER = 'true';
  else delete env.NO_BROWSER;

  const proc = spawn(launch.command, args, {
    cwd: loginCwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: launch.shell,
  });
  loginProc = proc;

  let answeredConsent = false;
  let notifyReady: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    notifyReady = resolve;
    setTimeout(resolve, 4500);
  });

  const onChunk = (chunk: Buffer | string) => {
    const text = stripAnsi(String(chunk));
    loginOutput = (loginOutput + text).slice(-5000);

    // 비대화형 OAuth 확인 프롬프트("[Y/n]:")에 자동으로 'y' 를 응답해 브라우저 로그인을 바로 연다.
    if (!answeredConsent && /do you want to continue\?\s*\[y\/n\]/i.test(loginOutput)) {
      answeredConsent = true;
      try {
        proc.stdin?.write('y\n');
      } catch {}
    }

    const googleUrl = loginOutput.match(GOOGLE_AUTH_URL_RE) ?? loginOutput.match(ANY_URL_RE);
    if (googleUrl && !loginUrl) {
      loginUrl = googleUrl[0];
      notifyReady?.();
    }

    const line = text.trim();
    if (line) console.log('[gemini-auth]', line.slice(0, 220));
  };

  proc.stdout?.on('data', onChunk);
  proc.stderr?.on('data', onChunk);

  proc.on('error', (err) => {
    if (loginProc === proc) loginProc = undefined;
    loginState = 'error';
    loginError = `Gemini CLI 실행 실패: ${err.message}`;
    notifyReady?.();
  });

  proc.on('exit', (code) => {
    if (loginProc === proc) loginProc = undefined;
    const local = readLocalAuthState();
    if (code === 0 || local.loggedIn) {
      loginState = 'success';
      loginError = undefined;
    } else if (loginState === 'pending') {
      loginState = 'error';
      const tail = loginOutput
        .trim()
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-2)
        .join(' ');
      loginError = tail || `Gemini 로그인 프로세스가 종료되었습니다 (code ${code})`;
    }
    notifyReady?.();
  });

  console.log(`[gemini-auth] Google 로그인 시작 (${opts.manualCode ? '수동 코드' : '브라우저'})`);
  await ready;
  return getGeminiAuthStatus();
}

export function submitGeminiLoginCode(code: string): boolean {
  const c = code.trim();
  if (!c || !loginProc?.stdin?.writable) return false;
  loginProc.stdin.write(c + '\n');
  console.log('[gemini-auth] 인증 코드 전달됨');
  return true;
}
