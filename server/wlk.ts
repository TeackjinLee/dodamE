// WhisperLiveKit(로컬 Whisper + 화자 분리) 서버를 켜고 상태를 알려 준다.
//
// 어디서 돌리나 (DODAMI_WLK_RUNTIME):
//  - wsl    (Windows 기본) WSL 리눅스 안의 ~/.dodami-wlk/.venv. Windows 의 애플리케이션 제어 정책(Smart App Control 등)이
//           NeMo·scikit-learn 같은 서명 없는 DLL 을 막는 PC 가 있어, 리눅스 쪽에서 돌리는 것을 기본으로 한다.
//  - native 이 OS 의 가상환경(DODAMI_WLK_HOME/.venv)에서 바로 실행 (macOS·Linux 기본)
// 설치 명령은 README "화자 구분 음성 인식" 참고.
// 모델을 올리는 데 시간이 걸리므로, 한 번 켜면 도담이 서버가 재시작돼도 계속 둔다(중지는 /api/wlk/stop).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { WlkStatus } from '../shared/types';

const HOME = process.env.DODAMI_WLK_HOME ?? join(homedir(), '.dodami', 'wlk');
const PORT = Number(process.env.DODAMI_WLK_PORT ?? 8765);
const MODEL = process.env.DODAMI_WLK_MODEL ?? 'large-v3-turbo';
const LANG = process.env.DODAMI_WLK_LANGUAGE ?? 'ko';
const RUNTIME = (process.env.DODAMI_WLK_RUNTIME ?? (process.platform === 'win32' ? 'wsl' : 'native')) as 'wsl' | 'native';
const DISTRO = process.env.DODAMI_WLK_WSL_DISTRO ?? 'Ubuntu';
const WSL_DIR = process.env.DODAMI_WLK_WSL_DIR ?? '~/.dodami-wlk';
const PY = process.env.DODAMI_WLK_PYTHON ?? join(HOME, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const LOG = join(HOME, 'server.log');

let child: { pid?: number; startedAt: number } | undefined;
let lastError = '';
let installed: { at: number; ok: boolean } | undefined;

const where = RUNTIME === 'wsl' ? `WSL ${DISTRO}: ${WSL_DIR}/.venv` : PY;

function wsl(cmd: string) {
  return spawnSync('wsl.exe', ['-d', DISTRO, '-e', 'bash', '-lc', cmd], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
}

/** 설치 여부 (WSL 확인은 느려서 30초 동안 기억한다) */
function isInstalled() {
  if (RUNTIME === 'native') return existsSync(PY);
  if (installed && Date.now() - installed.at < 30000) return installed.ok;
  const r = wsl(`test -x ${WSL_DIR}/.venv/bin/wlk && echo yes`);
  installed = { at: Date.now(), ok: (r.stdout ?? '').includes('yes') };
  return installed.ok;
}

function tailLog(lines = 12) {
  try {
    if (!existsSync(LOG)) return '';
    const size = statSync(LOG).size;
    const text = readFileSync(LOG, 'utf8').slice(Math.max(0, size - 20000));
    return text
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('DEBUG'))
      .slice(-lines)
      .join('\n');
  } catch {
    return '';
  }
}

async function healthy() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

function alive(pid?: number) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function wlkStatus(): Promise<WlkStatus> {
  const base = { port: PORT, model: MODEL, home: where };
  if (await healthy()) return { ...base, state: 'ready' };
  if (child && alive(child.pid)) return { ...base, state: 'starting', message: '모델을 불러오는 중입니다. 처음에는 모델 다운로드 때문에 몇 분 걸립니다.', log: tailLog(3) };
  if (child) {
    // 켜다가 죽었다.
    child = undefined;
    lastError = '음성 인식 서버가 시작 중에 꺼졌습니다.';
  }
  if (!isInstalled()) return { ...base, state: 'missing', message: `WhisperLiveKit 이 설치되어 있지 않습니다 (${where}).` };
  return lastError ? { ...base, state: 'error', message: lastError, log: tailLog() } : { ...base, state: 'stopped' };
}

export async function wlkStart(): Promise<WlkStatus> {
  const st = await wlkStatus();
  if (st.state === 'ready' || st.state === 'starting' || st.state === 'missing') return st;
  lastError = '';
  mkdirSync(HOME, { recursive: true });
  const out = openSync(LOG, 'w');
  const args = ['--host', '127.0.0.1', '--port', String(PORT), '--model', MODEL, '--language', LANG, '--diarization', '--pcm-input'];
  const opts = { detached: true, windowsHide: true, stdio: ['ignore', out, out] as ['ignore', number, number] };
  const p =
    RUNTIME === 'wsl'
      ? // WSL 의 127.0.0.1 포트는 Windows 의 localhost 로 그대로 넘어온다.
        spawn('wsl.exe', ['-d', DISTRO, '-e', 'bash', '-lc', `exec ${WSL_DIR}/.venv/bin/wlk ${args.join(' ')}`], opts)
      : // wlk.exe 같은 pip 실행 파일은 Windows 정책에 막힐 수 있어, 가상환경의 python 으로 직접 실행한다.
        spawn(PY, ['-c', 'import sys; from whisperlivekit.cli import main; sys.argv = ["wlk", *sys.argv[1:]]; main()', ...args], {
          ...opts,
          cwd: HOME,
          env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        });
  p.on('error', (e) => {
    lastError = `음성 인식 서버를 실행하지 못했습니다: ${e.message}`;
    child = undefined;
  });
  p.unref();
  child = { pid: p.pid, startedAt: Date.now() };
  return wlkStatus();
}

export async function wlkStop(): Promise<WlkStatus> {
  const pid = child?.pid;
  child = undefined;
  lastError = '';
  if (RUNTIME === 'wsl') wsl(`pkill -f 'bin/wlk --host 127.0.0.1 --port ${PORT}' || true`);
  if (pid && alive(pid)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
    else process.kill(-pid, 'SIGTERM');
  } else if (RUNTIME === 'native' && process.platform === 'win32' && (await healthy())) {
    // 도담이 서버가 재시작돼 pid 를 잊었다: 포트로 찾아 끈다.
    const r = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue).OwningProcess`], {
      encoding: 'utf8',
      windowsHide: true,
    });
    for (const id of new Set(r.stdout.split(/\s+/).filter(Boolean))) spawnSync('taskkill', ['/pid', id, '/t', '/f'], { windowsHide: true });
  }
  return wlkStatus();
}
