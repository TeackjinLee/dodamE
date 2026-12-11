// 도담이 로컬 음성 처리 서버(stt/server.py)를 켜고 끄고, 브라우저와 WebSocket 으로 이어 준다.
//
// 왜 Express 를 거치나:
//  - 회의마다 다른 전문 용어 힌트를 서버가 넣어 준다(브라우저가 보낸 용어 + 회의 목표·안건·참석자).
//  - 확정 발언의 원문을 서버가 들고 있어야 Claude 문맥 보정(server/refine.ts)에서 원문·보정본을 따로 저장할 수 있다.
//  - 파이썬 서버는 127.0.0.1 에만 열어 두고, 밖에서 오는 연결은 Express 가 막는다.
//
// 어디서 돌리나 (DODAMI_STT_RUNTIME): wsl(Windows 기본) | native(macOS·Linux 기본)
// 설치는 scripts/wsl-install-stt.sh 참고.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import type { Duplex } from 'node:stream';
import WebSocket, { WebSocketServer } from 'ws';
import type { EnrolledVoice, SttFinal, SttStatus } from '../shared/types';

const HOME = process.env.DODAMI_STT_HOME ?? join(homedir(), '.dodami', 'stt');
const PORT = Number(process.env.DODAMI_STT_PORT ?? 8766);
const RUNTIME = (process.env.DODAMI_STT_RUNTIME ?? (process.platform === 'win32' ? 'wsl' : 'native')) as 'wsl' | 'native';
const DISTRO = process.env.DODAMI_STT_WSL_DISTRO ?? 'Ubuntu';
/** WSL 안에서 쓸 파이썬. 기본값은 WhisperLiveKit 환경(scripts/wsl-install-stt.sh 가 여기에 설치한다). */
const WSL_PYTHON = process.env.DODAMI_STT_WSL_PYTHON ?? '$HOME/.dodami-wlk/.venv/bin/python';
const NATIVE_PYTHON = process.env.DODAMI_STT_PYTHON ?? join(homedir(), '.dodami-stt', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const LOG = join(HOME, 'server.log');
const DEFAULT_MODEL = process.env.DODAMI_STT_MODEL ?? 'large-v3-turbo';
const DEFAULT_DIARIZATION = process.env.DODAMI_STT_DIARIZATION ?? 'auto';
const MAX_TERMS = 40;

let child: { pid?: number; startedAt: number } | undefined;
let lastError = '';
let wanted = { model: DEFAULT_MODEL, diarization: DEFAULT_DIARIZATION };

const serverDir = () => join(process.cwd(), 'stt');
const where = RUNTIME === 'wsl' ? `WSL ${DISTRO}: ${WSL_PYTHON}` : NATIVE_PYTHON;

function wsl(cmd: string) {
  return spawnSync('wsl.exe', ['-d', DISTRO, '-e', 'bash', '-lc', cmd], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
}

function tailLog(lines = 12) {
  try {
    if (!existsSync(LOG)) return '';
    const size = statSync(LOG).size;
    return readFileSync(LOG, 'utf8')
      .slice(Math.max(0, size - 20000))
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/^\[NeMo [ID]/.test(l) && !l.startsWith('    '))
      .slice(-lines)
      .join('\n');
  } catch {
    return '';
  }
}

async function health(): Promise<SttStatus | undefined> {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return undefined;
    return (await r.json()) as SttStatus;
  } catch {
    return undefined;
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

function installed() {
  if (RUNTIME === 'native') return existsSync(NATIVE_PYTHON);
  return (wsl(`test -x ${WSL_PYTHON} && echo yes`).stdout ?? '').includes('yes');
}

export async function sttStatus(): Promise<SttStatus> {
  const base = { port: PORT, home: where, model: wanted.model, language: process.env.DODAMI_STT_LANGUAGE ?? 'ko' };
  const live = await health();
  if (live) return { ...base, ...live, port: PORT, home: where };
  if (child && alive(child.pid)) {
    return { ...base, state: 'loading', message: '모델을 불러오는 중입니다. 처음에는 모델 다운로드 때문에 몇 분 걸립니다.', log: tailLog(3) };
  }
  if (child) {
    child = undefined;
    lastError = '음성 처리 서버가 시작 중에 꺼졌습니다.';
  }
  if (!installed()) return { ...base, state: 'missing', message: `파이썬 환경이 없습니다 (${where}). scripts/wsl-install-stt.sh 를 실행하세요.` };
  return lastError ? { ...base, state: 'error', message: lastError, log: tailLog() } : { ...base, state: 'stopped' };
}

export async function sttStart(opts: { model?: string; diarization?: string } = {}): Promise<SttStatus> {
  const next = { model: opts.model ?? wanted.model, diarization: opts.diarization ?? wanted.diarization };
  const current = await sttStatus();
  // 모델을 바꾸려면 다시 띄워야 한다.
  if ((current.state === 'ready' || current.state === 'loading') && next.model === wanted.model && next.diarization === wanted.diarization) return current;
  if (current.state === 'missing') return current;
  if (current.state === 'ready' || current.state === 'loading') await sttStop();
  wanted = next;
  lastError = '';
  mkdirSync(HOME, { recursive: true });
  const out = openSync(LOG, 'w');
  const args = ['--host', '127.0.0.1', '--port', String(PORT), '--model', next.model, '--diarization', next.diarization];
  const opts2 = { detached: true, windowsHide: true, stdio: ['ignore', out, out] as ['ignore', number, number] };
  let p;
  if (RUNTIME === 'wsl') {
    // WSL 의 127.0.0.1 포트는 Windows 의 localhost 로 그대로 넘어온다. stt 폴더에서 실행해야 import 가 맞는다.
    const dir = (wsl(`wslpath '${serverDir().replace(/\\/g, '/')}'`).stdout ?? '').trim();
    if (!dir) {
      lastError = 'WSL 에서 도담이 폴더 경로를 찾지 못했습니다.';
      return sttStatus();
    }
    p = spawn('wsl.exe', ['-d', DISTRO, '-e', 'bash', '-lc', `cd '${dir}' && exec ${WSL_PYTHON} server.py ${args.join(' ')}`], opts2);
  } else {
    p = spawn(NATIVE_PYTHON, ['server.py', ...args], { ...opts2, cwd: serverDir(), env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  }
  p.on('error', (e) => {
    lastError = `음성 처리 서버를 실행하지 못했습니다: ${e.message}`;
    child = undefined;
  });
  p.unref();
  child = { pid: p.pid, startedAt: Date.now() };
  return sttStatus();
}

export async function sttStop(): Promise<SttStatus> {
  const pid = child?.pid;
  child = undefined;
  lastError = '';
  // 끌 때는 포트만 보고 찾는다(옵션 순서가 달라도 잡히게).
  if (RUNTIME === 'wsl') {
    wsl(`pkill -f 'server\\.py .*--port ${PORT}' || true`);
    wsl(`pkill -f 'server\\.py --port ${PORT}' || true`);
  }
  if (pid && alive(pid)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
    else process.kill(-pid, 'SIGTERM');
  }
  return sttStatus();
}

// ───────── 브라우저 ↔ 파이썬 서버 다리 ─────────

/** 브라우저가 보낸 등록 정보를 걸러 낸다. 이름과 벡터가 성한 것만, 회의당 최대 20명. */
export function cleanEnrolled(raw: unknown): EnrolledVoice[] {
  if (!Array.isArray(raw)) return [];
  const out: EnrolledVoice[] = [];
  for (const item of raw) {
    const name = String((item as any)?.name ?? '').trim();
    const vec = (item as any)?.embedding;
    if (!name || !Array.isArray(vec) || vec.length < 16 || vec.length > 4096) continue;
    const numbers = vec.map(Number);
    if (numbers.some((n) => !Number.isFinite(n))) continue;
    out.push({ name, embedding: numbers });
    if (out.length >= 20) break;
  }
  return out;
}

/** 회의 하나의 확정 발언 원문. Claude 문맥 보정(server/refine.ts)이 여기서 원문을 가져간다. */
export interface SttSession {
  id: string;
  startedAt: number;
  finals: SttFinal[];
  terms: string[];
  /**
   * 다시 연결하면 파이썬 서버는 자막 번호를 1 부터 새로 매기고 시각도 0 부터 센다.
   * 그래서 다리가 회의 안에서 겹치지 않는 번호·시각으로 바꿔 준다.
   */
  nextId: number;
  /**
   * 회의 전 마이크 테스트에서 등록해 둔 목소리 특징 [{name, embedding}].
   * 여기 들고 있다가 다시 연결할 때도 파이썬 서버에 함께 보내, 연결이 끊겨도 같은 사람으로 찾게 한다.
   */
  enrolled?: EnrolledVoice[];
}

const sessions = new Map<string, SttSession>();

export function getSttSession(id: string) {
  return sessions.get(id);
}

export function sttSessionIds() {
  return [...sessions.keys()];
}

/** 회의별 전문 용어 힌트. 목표·안건·참석자 이름 + 브라우저가 보낸 용어를 합친다. */
export function buildHotwords(input: { goal?: string; agenda?: string[]; participants?: string[]; terms?: string[] }) {
  const words: string[] = [];
  for (const term of input.terms ?? []) words.push(term);
  for (const name of input.participants ?? []) words.push(name);
  for (const line of [input.goal ?? '', ...(input.agenda ?? [])]) {
    // 안건 문장에서 고유명사처럼 보이는 토막(영문·숫자 섞인 말, 두 글자 이상 한글 낱말)을 뽑는다.
    for (const token of line.split(/[\s,·()[\]{}/]+/)) {
      const word = token.replace(/[.,!?:;'"]+$/g, '');
      if (/^[A-Za-z][A-Za-z0-9.+#-]{1,}$/.test(word) || /^[가-힣]{3,}$/.test(word)) words.push(word);
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of words) {
    const key = word.trim();
    if (!key || key.length > 24 || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= MAX_TERMS) break;
  }
  return out;
}

const isLoopback = (ip = '') => /^(::1|127\.|::ffff:127\.)/.test(ip);

/**
 * /api/stt/stream 을 파이썬 서버의 /asr 로 이어 준다.
 * 브라우저 → 서버: 첫 메시지로 {type:'config', meetingId, terms, goal, agenda, participants}, 그다음 16kHz PCM.
 * 서버 → 브라우저: 파이썬이 보낸 임시(partial)·확정(final)·수정(revision) 자막을 그대로 넘긴다.
 */
export function attachSttBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== '/api/stt/stream') return;
    // 업그레이드 요청은 Express 미들웨어를 안 거친다. 이 컴퓨터에서 온 연결만 받는다.
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (!isLoopback(fwd || req.socket.remoteAddress || '')) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => bridge(ws));
  });

  return wss;
}

function bridge(browser: WebSocket) {
  const send = (payload: unknown) => {
    if (browser.readyState === WebSocket.OPEN) browser.send(JSON.stringify(payload));
  };
  const python = new WebSocket(`ws://127.0.0.1:${PORT}/asr`);
  const queue: (string | Buffer)[] = [];
  let session: SttSession | undefined;
  let configured = false;
  /** 이번 연결의 자막 번호·시각을 회의 전체 기준으로 옮기는 값 */
  let idBase = 0;
  let msBase = 0;
  const outId = (id: number) => idBase + id;

  const toPython = (data: string | Buffer) => {
    if (python.readyState === WebSocket.OPEN) python.send(data);
    else if (python.readyState === WebSocket.CONNECTING && queue.length < 400) queue.push(data);
  };

  python.on('open', () => {
    for (const item of queue.splice(0)) python.send(item);
  });
  python.on('error', (e) => {
    send({ type: 'error', fatal: true, message: `음성 처리 서버에 연결하지 못했습니다: ${e.message}` });
    browser.close();
  });
  python.on('close', () => browser.close());
  python.on('message', (data, isBinary) => {
    if (isBinary) return;
    const text = data.toString();
    let message: any;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (session && (message.type === 'final' || message.type === 'revision')) {
      message.id = outId(message.id);
      if (message.type === 'final') {
        message.startMs = msBase + message.startMs;
        message.endMs = msBase + message.endMs;
        session.finals.push({ id: message.id, startMs: message.startMs, endMs: message.endMs, speakerId: message.speakerId ?? 0, raw: message.text });
        session.nextId = Math.max(session.nextId, message.id + 1);
      } else {
        const found = session.finals.find((f) => f.id === message.id);
        if (found) {
          if (message.speakerId !== undefined && message.speakerId !== null) found.speakerId = message.speakerId;
          if (typeof message.text === 'string') found.raw = message.text;
        }
      }
      if (browser.readyState === WebSocket.OPEN) browser.send(JSON.stringify(message));
      return;
    }
    if (session && message.type === 'partial') {
      message.id = outId(message.id);
      message.startMs = msBase + message.startMs;
      message.endMs = msBase + message.endMs;
      if (browser.readyState === WebSocket.OPEN) browser.send(JSON.stringify(message));
      return;
    }
    if (browser.readyState === WebSocket.OPEN) browser.send(text);
  });

  browser.on('message', (data, isBinary) => {
    if (isBinary) return toPython(data as Buffer);
    let cfg: any;
    try {
      cfg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (cfg?.type === 'config' && !configured) {
      configured = true;
      const id = String(cfg.meetingId ?? `stt-${Date.now()}`);
      const terms = buildHotwords(cfg);
      session = sessions.get(id) ?? { id, startedAt: Number(cfg.startedAt) || Date.now(), finals: [], terms, nextId: 1 };
      session.terms = terms;
      sessions.set(id, session);
      idBase = session.nextId - 1;
      // 회의 시작부터 지금까지 지난 시간을 더해, 다시 연결해도 발언 시각이 0 으로 돌아가지 않게 한다.
      msBase = Math.max(0, Date.now() - session.startedAt);
      if (sessions.size > 20) sessions.delete([...sessions.keys()][0]);
      // 등록된 목소리: 이번에 새로 보냈으면 그것을, 아니면 회의에 저장해 둔 것을 쓴다.
      if (Array.isArray(cfg.enrolled)) session.enrolled = cleanEnrolled(cfg.enrolled);
      toPython(JSON.stringify({ type: 'config', language: cfg.language ?? 'ko', hotwords: terms, enrolled: session.enrolled ?? [] }));
      send({ type: 'hotwords', terms });
      return;
    }
    toPython(JSON.stringify(cfg));
  });
  browser.on('close', () => python.close());
  browser.on('error', () => python.close());
}

// ───────── 업로드 음성 파일 디코딩 (m4a·mp3·wav·ogg·flac·zip → 16kHz 모노 s16le PCM) ─────────

export interface DecodedAudio {
  id: string;
  name: string;
  durationSec: number;
  pcm: Buffer;
}

const AUDIO_EXT_RE = /\.(m4a|wav|mp3|ogg|oga|opus|flac|aac|webm|mp4|mkv|wma|amr)$/i;
const decodedAudios = new Map<string, DecodedAudio>();

function findFirstAudioFile(dir: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findFirstAudioFile(full);
      if (nested) return nested;
    } else if (AUDIO_EXT_RE.test(entry.name)) {
      return full;
    }
  }
  return undefined;
}

/** 업로드된 음성(또는 음성이 든 zip)을 ffmpeg 으로 16kHz 모노 PCM 으로 변환해 메모리에 보관한다. */
export function decodeAudioUpload(raw: Buffer, originalName: string): { id: string; name: string; durationSec: number; bytes: number } {
  if (!raw.length) throw new Error('빈 파일입니다.');
  const safeName = (originalName || 'audio.bin').replace(/[\\/:*?"<>|]+/g, '_');
  const dir = mkdtempSync(join(tmpdir(), 'dodami-upload-'));
  try {
    const ext = extname(safeName) || '.bin';
    const rawPath = join(dir, `upload${ext}`);
    writeFileSync(rawPath, raw);

    let mediaPath = rawPath;
    let displayName = safeName;

    if (/\.zip$/i.test(ext)) {
      const unzipDir = join(dir, 'unzipped');
      mkdirSync(unzipDir, { recursive: true });
      const res =
        process.platform === 'win32'
          ? spawnSync(
              'powershell.exe',
              [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `$ProgressPreference='SilentlyContinue'; Expand-Archive -LiteralPath '${rawPath.replace(/'/g, "''")}' -DestinationPath '${unzipDir.replace(/'/g, "''")}' -Force`,
              ],
              { encoding: 'utf8', windowsHide: true, timeout: 60_000 },
            )
          : spawnSync('unzip', ['-o', '-q', rawPath, '-d', unzipDir], { encoding: 'utf8', timeout: 60_000 });
      if (res.error || res.status !== 0) {
        throw new Error(`ZIP 압축을 풀지 못했습니다: ${(res.stderr || res.error?.message || '').trim()}`);
      }
      const found = findFirstAudioFile(unzipDir);
      if (!found) throw new Error('ZIP 파일 안에서 음성 파일(.m4a, .wav, .mp3 등)을 찾지 못했습니다.');
      mediaPath = found;
      displayName = found.split(/[\\/]/).pop() || safeName;
    }

    const pcmPath = join(dir, 'out.pcm');
    const ff = spawnSync(
      'ffmpeg',
      ['-nostdin', '-loglevel', 'error', '-y', '-i', mediaPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', pcmPath],
      { encoding: 'utf8', windowsHide: true, timeout: 120_000 },
    );
    if (ff.error) throw new Error('ffmpeg 을 찾지 못했습니다. PC에 ffmpeg 이 설치되어 있어야 음성 파일을 변환할 수 있습니다.');
    if (ff.status !== 0 || !existsSync(pcmPath)) {
      throw new Error(`음성 파일을 16kHz PCM 으로 변환하지 못했습니다: ${(ff.stderr || '').trim()}`);
    }
    const pcm = readFileSync(pcmPath);
    if (!pcm.length) throw new Error('변환된 음성 데이터가 비어 있습니다.');

    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const durationSec = Math.round((pcm.length / 32000) * 10) / 10;
    decodedAudios.set(id, { id, name: displayName, durationSec, pcm });
    // 메모리가 과하게 쌓이지 않도록 최근 3개 파일만 유지한다.
    while (decodedAudios.size > 3) {
      const oldest = decodedAudios.keys().next().value;
      if (oldest) decodedAudios.delete(oldest);
      else break;
    }
    return { id, name: displayName, durationSec, bytes: pcm.length };
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
}

export function getDecodedAudio(id: string): DecodedAudio | undefined {
  return decodedAudios.get(id);
}

/** 16kHz 모노 16-bit PCM 에 44바이트 WAV 헤더를 붙여 브라우저 <audio> 재생용 버퍼를 만든다. */
export function pcmToWavBuffer(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20);  // PCM format
  header.writeUInt16LE(1, 22);  // mono
  header.writeUInt32LE(16000, 24); // sample rate
  header.writeUInt32LE(32000, 28); // byte rate (16000 * 1 * 2)
  header.writeUInt16LE(2, 32);  // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
