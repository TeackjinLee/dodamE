import express, { type Response } from 'express';
import { networkInterfaces } from 'node:os';
import { basename } from 'node:path';
import type {
  AiMode,
  CheckRequest,
  CliProvider,
  ConcludeRequest,
  MockupEvent,
  MockupRequest,
  RefineRequest,
  RefineResult,
  RoomOpenResponse,
  SaveRequest,
  SimEvent,
  SimStartRequest,
  StartRequest,
  StartResponse,
  UpdateEvent,
  UpdateRequest,
} from '../shared/types';
import { getAgyAuthStatus, startAgyLogin } from './agyAuth';
import type { MeetingAi } from './backend';
import { ClaudeMeetingAi } from './claudeAi';
import { getClaudeAuthStatus, killLoginProc, logoutClaude, startClaudeLogin, submitClaudeLoginCode } from './claudeAuth';
import { AiError } from './claudeSession';
import {
  getGeminiAuthStatus,
  killGeminiLoginProc,
  logoutGemini,
  saveGeminiApiKey,
  saveGeminiCloudProject,
  startGeminiLogin,
  submitGeminiLoginCode,
} from './geminiAuth';
import { MockMeetingAi } from './mockAi';
import { createMockupGenerator, type MockupGenerator, type MockupGeneratorKind } from './mockup';
import { ensureOllamaRunning, getOllamaStatus, startOllamaPull } from './ollamaAuth';
import { getSimPreset, listSimPresets, MeetingSimulation, toPresetInfo } from './simulate';
import { checkDir, enterMeetingBranch, inspectProject, listDirs, projectBrief, ProjectError, readSession } from './project';
import { saveMeeting } from './storage';
import { wlkStart, wlkStatus, wlkStop } from './wlk';
import { attachSttBridge, decodeAudioUpload, getDecodedAudio, pcmToWavBuffer, sttStart, sttStatus, sttStop } from './stt';
import { disposeRefine, refineMock, refineSegments } from './refine';
import { analyzeProjectUi } from './uiAnalyze';
import { closeAllRooms, joinRoom, openRoom, postChat, postLive, RoomError, roomInfo } from './room';

const PORT = Number(process.env.DODAMI_SERVER_PORT ?? 8787);

let ai: MeetingAi | undefined;
let activeAiMode: AiMode | undefined;
let mockup: MockupGenerator | undefined;
let sim: MeetingSimulation | undefined;
let mockupCfg: { kind: MockupGeneratorKind; model: string; projectBrief?: string; provider: CliProvider } = { kind: 'template', model: 'opus', provider: 'claude' };
// 확정 발언 문맥 보정(server/refine.ts)이 쓸 설정. 회의를 시작할 때 채운다.
let refineCfg: { aiMode: AiMode; model: string; brief?: string } = { aiMode: 'mock', model: 'sonnet' };

function resetAllSessions() {
  ai?.reset?.();
  mockup?.dispose();
  mockup = undefined;
  sim?.reset();
}

const app = express();
app.use(express.json({ limit: '40mb' }));

// 공유 모드(DODAMI_SHARE=1)면 vite 가 사내망에 열린다. 서버는 그대로 127.0.0.1 에서 vite 프록시 요청만 받고,
// 다른 컴퓨터(x-forwarded-for 가 로컬이 아닌 요청)는 회의방 참여·채팅 API 만 쓸 수 있게 막는다.
const SHARED = process.env.DODAMI_SHARE === '1';
const isLoopback = (ip: string) => /^(::1|127\.|::ffff:127\.)/.test(ip);
const GUEST_API = /^\/api\/room\/(?!open$)[\w-]+(\/events|\/chat)?$/;
app.use('/api', (req, res, next) => {
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = fwd || req.socket.remoteAddress || '';
  if (isLoopback(ip) || GUEST_API.test(req.baseUrl + req.path)) return next();
  res.status(403).json({ kind: 'other', message: '이 기능은 진행자 컴퓨터에서만 쓸 수 있습니다.' });
});

function errInfo(e: unknown) {
  if (e instanceof AiError) return { kind: e.kind, message: e.message };
  if (e instanceof ProjectError) return { kind: 'other' as const, message: e.message };
  return { kind: 'other' as const, message: e instanceof Error ? e.message : String(e) };
}

function sendError(res: Response, e: unknown) {
  const info = errInfo(e);
  console.error('[error]', info.kind, info.message);
  res.status(info.kind === 'rate_limit' ? 429 : 500).json(info);
}

function ndjson(res: Response) {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  res.on('error', () => {});
  return (ev: unknown) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(JSON.stringify(ev) + '\n');
    } catch {}
  };
}

function requireAi(res: Response): MeetingAi | undefined {
  if (!ai) res.status(400).json({ kind: 'other', message: '회의가 시작되지 않았습니다.' });
  return ai;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, meeting: !!ai, aiMode: activeAiMode });
});

// ───────── Claude 계정 상태·로그인·전환 ─────────
app.get('/api/claude/status', async (_req, res) => {
  res.json(await getClaudeAuthStatus());
});

app.post('/api/claude/login', async (req, res) => {
  resetAllSessions();
  const body = (req.body ?? {}) as { email?: string; mode?: 'claudeai' | 'console'; switchAccount?: boolean };
  const status = await startClaudeLogin(body);
  res.json({ ok: true, ...status });
});

app.post('/api/claude/relogin', async (req, res) => {
  resetAllSessions();
  const body = (req.body ?? {}) as { email?: string; mode?: 'claudeai' | 'console' };
  const status = await startClaudeLogin({ ...body, switchAccount: true });
  res.json({ ok: true, ...status });
});

app.post('/api/claude/logout', async (_req, res) => {
  resetAllSessions();
  const status = await logoutClaude();
  res.json({ ok: true, ...status });
});

app.post('/api/claude/login-code', (req, res) => {
  const ok = submitClaudeLoginCode(String(req.body?.code ?? ''));
  if (!ok) return void res.status(400).json({ kind: 'other', message: '진행 중인 로그인 세션이 없습니다.' });
  res.json({ ok: true });
});

app.post('/api/claude/reset', async (_req, res) => {
  resetAllSessions();
  const status = await getClaudeAuthStatus();
  console.log(`[claude] 세션 초기화 완료 (loggedIn=${status.loggedIn}${status.email ? `, ${status.email}` : ''})`);
  res.json({ ok: true, ...status });
});

// ───────── Gemini 계정 상태·로그인·API 키·전환 ─────────
app.get('/api/gemini/status', async (_req, res) => {
  res.json(await getGeminiAuthStatus());
});

app.post('/api/gemini/login', async (req, res) => {
  resetAllSessions();
  const body = (req.body ?? {}) as { switchAccount?: boolean; manualCode?: boolean };
  const status = await startGeminiLogin(body);
  res.json({ ok: true, ...status });
});

app.post('/api/gemini/relogin', async (req, res) => {
  resetAllSessions();
  const body = (req.body ?? {}) as { manualCode?: boolean };
  const status = await startGeminiLogin({ ...body, switchAccount: true });
  res.json({ ok: true, ...status });
});

app.post('/api/gemini/logout', async (_req, res) => {
  resetAllSessions();
  const status = await logoutGemini();
  res.json({ ok: true, ...status });
});

app.post('/api/gemini/login-code', (req, res) => {
  const ok = submitGeminiLoginCode(String(req.body?.code ?? ''));
  if (!ok) return void res.status(400).json({ kind: 'other', message: '진행 중인 Gemini 로그인 세션이 없습니다.' });
  res.json({ ok: true });
});

app.post('/api/gemini/api-key', async (req, res) => {
  resetAllSessions();
  const status = await saveGeminiApiKey(String(req.body?.apiKey ?? ''));
  res.json({ ok: true, ...status });
});

app.post('/api/gemini/cloud-project', async (req, res) => {
  resetAllSessions();
  const status = await saveGeminiCloudProject(String(req.body?.cloudProject ?? ''));
  res.json({ ok: true, ...status });
});

app.post('/api/gemini/reset', async (_req, res) => {
  resetAllSessions();
  const status = await getGeminiAuthStatus();
  console.log(`[gemini] 세션 초기화 완료 (loggedIn=${status.loggedIn}${status.email ? `, ${status.email}` : ''})`);
  res.json({ ok: true, ...status });
});

// ───────── Antigravity CLI (agy · 개인 Google 로그인) 상태·로그인·초기화 ─────────
app.get('/api/agy/status', async (_req, res) => {
  res.json(await getAgyAuthStatus());
});

app.post('/api/agy/login', async (_req, res) => {
  resetAllSessions();
  const status = await startAgyLogin();
  res.json({ ok: true, ...status });
});

app.post('/api/agy/reset', async (_req, res) => {
  resetAllSessions();
  const status = await getAgyAuthStatus();
  console.log(`[agy] 세션 초기화 완료 (loggedIn=${status.loggedIn})`);
  res.json({ ok: true, ...status });
});

// ───────── 로컬 LLM (Ollama) 상태·기동·모델 다운로드·초기화 ─────────
app.get('/api/ollama/status', async (_req, res) => {
  res.json(await getOllamaStatus());
});

app.post('/api/ollama/start', async (_req, res) => {
  res.json(await ensureOllamaRunning());
});

app.post('/api/ollama/pull', async (req, res) => {
  res.json(await startOllamaPull(String(req.body?.model ?? '')));
});

app.post('/api/ollama/reset', async (_req, res) => {
  resetAllSessions();
  const status = await getOllamaStatus();
  console.log(`[ollama] 세션 초기화 완료 (running=${status.running}, models=${status.models.length})`);
  res.json({ ok: true, ...status });
});

app.post('/api/meeting/start', (req, res) => {
  const body = req.body as StartRequest;
  ai?.dispose();
  mockup?.dispose();
  mockup = undefined;
  // 참석자: 이름만 있는 예전 형식과 소속·직급이 붙은 형식을 모두 받아 정리한다.
  const profiles = (body.participantProfiles ?? [])
    .map((p) => ({ name: String(p?.name ?? '').trim(), org: String(p?.org ?? '').trim() || undefined, title: String(p?.title ?? '').trim() || undefined }))
    .filter((p) => p.name);
  const meeting = {
    goal: String(body.goal ?? '').trim(),
    agenda: (body.agenda ?? []).map(String).filter(Boolean),
    participants: profiles.length ? profiles.map((p) => p.name) : (body.participants ?? []).map(String).filter(Boolean),
    participantProfiles: profiles.length ? profiles : undefined,
  };
  // 참고 프로젝트: 맥락을 읽고, git 저장소면 feature/dodam-* 브랜치로 옮긴다.
  let project: StartResponse['project'];
  let brief: string | undefined;
  if (body.project?.path) {
    try {
      const path = checkDir(body.project.path);
      const branch = enterMeetingBranch(path, meeting.goal, body.project.resumeBranch);
      const resBrief = projectBrief(path, {
        goal: meeting.goal,
        agenda: meeting.agenda,
        uiFiles: body.project.uiFiles,
      });
      brief = resBrief.brief;
      project = { path, name: basename(path), branch, uiScreens: resBrief.uiScreens };
      console.log(
        `[project] ${path}${branch ? ` @ ${branch}` : ''} (맥락 ${brief.length}자, 현재 화면 ${resBrief.uiScreens.length}개${resBrief.uiScreens.length ? `: ${resBrief.uiScreens.join(', ')}` : ''})`,
      );
    } catch (e) {
      ai = undefined;
      return void sendError(res, e);
    }
  }
  disposeRefine();
  if (body.aiMode === 'claude' || body.aiMode === 'agy' || body.aiMode === 'gemini' || body.aiMode === 'ollama') {
    const provider: CliProvider = body.aiMode;
    const defaults =
      provider === 'agy'
        ? { live: 'gemini-4-carbon-low', heavy: 'gemini-4-neon-medium' }
        : provider === 'gemini'
          ? { live: 'gemini-3.5-flash', heavy: 'auto' }
          : provider === 'ollama'
            ? { live: 'qwen3:8b', heavy: 'qwen3:8b' }
            : { live: 'sonnet', heavy: 'opus' };
    const models = { live: body.models?.live || defaults.live, heavy: body.models?.heavy || defaults.heavy };
    ai = new ClaudeMeetingAi(meeting, models, brief, provider);
    activeAiMode = provider;
    refineCfg = { aiMode: provider, model: models.live, brief };
    const kind = body.mockupEngine === 'tailwind' ? 'claude' : body.mockupEngine === 'astryx' ? 'astryx' : 'forms';
    mockupCfg = { kind, model: models.heavy, projectBrief: brief, provider };
  } else {
    ai = new MockMeetingAi(meeting);
    activeAiMode = 'mock';
    mockupCfg = { kind: 'template', model: '', provider: 'claude' };
    refineCfg = { aiMode: 'mock', model: '' };
  }
  console.log(`[meeting] 시작: "${meeting.goal}" (${body.aiMode}, 목업 ${mockupCfg.kind})`);
  res.json({ ok: true, project } satisfies StartResponse);
});

app.post('/api/update', async (req, res) => {
  const meetingAi = requireAi(res);
  if (!meetingAi) return;
  const write = ndjson(res);
  let sawDone = false;
  try {
    await meetingAi.update(req.body as UpdateRequest, (ev: UpdateEvent) => {
      if (ev.t === 'done') sawDone = true;
      write(ev);
    });
    if (!sawDone) write({ t: 'done' } satisfies UpdateEvent);
  } catch (e) {
    const info = errInfo(e);
    console.error('[update]', info.kind, info.message);
    write({ t: 'error', ...info } satisfies UpdateEvent);
  }
  res.end();
});

app.post('/api/check', async (req, res) => {
  const meetingAi = requireAi(res);
  if (!meetingAi) return;
  try {
    res.json(await meetingAi.check(req.body as CheckRequest));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/conclude', async (req, res) => {
  const meetingAi = requireAi(res);
  if (!meetingAi) return;
  try {
    res.json(await meetingAi.conclude(req.body as ConcludeRequest));
  } catch (e) {
    sendError(res, e);
  }
});

app.post('/api/mockup', async (req, res) => {
  if (!requireAi(res)) return;
  const write = ndjson(res);
  mockup ??= createMockupGenerator(mockupCfg.kind, { model: mockupCfg.model, projectBrief: mockupCfg.projectBrief, provider: mockupCfg.provider });
  try {
    const html = await mockup.generate(req.body as MockupRequest, (chars) => write({ t: 'progress', chars } satisfies MockupEvent));
    write({ t: 'html', html } satisfies MockupEvent);
  } catch (e) {
    const info = errInfo(e);
    console.error('[mockup]', info.kind, info.message);
    write({ t: 'error', ...info } satisfies MockupEvent);
  }
  res.end();
});

// ───────── 참고 프로젝트 폴더 ─────────
// 폴더 고르기 창: 하위 폴더 목록 (이 서버는 127.0.0.1 에서만 받는다)
app.get('/api/fs/dirs', (req, res) => {
  try {
    res.json(listDirs(typeof req.query.path === 'string' && req.query.path ? req.query.path : undefined));
  } catch (e) {
    sendError(res, e);
  }
});

// 프로젝트 요약 + 이전 회의 목록
app.post('/api/project/inspect', (req, res) => {
  try {
    res.json(inspectProject(String(req.body?.path ?? '')));
  } catch (e) {
    sendError(res, e);
  }
});

// 현재 화면(UI/UX) 사전 분석: 목표·안건과 관련된 기존 화면 코드·라우트·입력 변수·스타일 토큰 추출
app.post('/api/project/analyze-ui', (req, res) => {
  try {
    const path = checkDir(String(req.body?.path ?? ''));
    const goal = String(req.body?.goal ?? '');
    const agenda = Array.isArray(req.body?.agenda) ? req.body.agenda.map(String).filter(Boolean) : [];
    const selectedPaths = Array.isArray(req.body?.selectedPaths) ? req.body.selectedPaths.map(String).filter(Boolean) : undefined;
    const { promptText: _prompt, ...analysis } = analyzeProjectUi(path, { goal, agenda, selectedPaths });
    res.json(analysis);
  } catch (e) {
    sendError(res, e);
  }
});

// 이전 회의 하나의 전체 상태 (이어서 하기)
app.post('/api/project/session', (req, res) => {
  try {
    res.json(readSession(checkDir(String(req.body?.path ?? '')), String(req.body?.dir ?? '')));
  } catch (e) {
    sendError(res, e);
  }
});

// ───────── AI 가상 회의: 여러 에이전트가 번갈아 말한다 ─────────
app.get('/api/sim/presets', (_req, res) => {
  res.json(listSimPresets());
});

app.get('/api/sim/preset', (req, res) => {
  const id = typeof req.query.id === 'string' ? req.query.id : undefined;
  res.json(toPresetInfo(getSimPreset(id)));
});

app.post('/api/sim/start', (req, res) => {
  const body = req.body as SimStartRequest;
  sim?.dispose();
  const simMode: AiMode =
    body.aiMode === 'agy'
      ? 'agy'
      : body.aiMode === 'gemini'
        ? 'gemini'
        : body.aiMode === 'ollama'
          ? 'ollama'
          : body.aiMode === 'claude'
            ? 'claude'
            : 'mock';
  const defaultSimModel =
    simMode === 'agy'
      ? 'gemini-4-carbon-low'
      : simMode === 'gemini'
        ? 'gemini-3.5-flash'
        : simMode === 'ollama'
          ? 'qwen3:8b'
          : 'sonnet';
  sim = new MeetingSimulation(
    body.preset,
    simMode,
    body.model || defaultSimModel,
    Number(body.turns) || undefined,
    { meeting: body.meeting, projectBrief: mockupCfg.projectBrief },
  );
  console.log(`[sim] 시작 ${sim.id} (${sim.preset.id}, ${sim.preset.personas.length}인, ${body.aiMode}, ${body.model}, ${sim.total}발언${mockupCfg.projectBrief && body.preset === 'custom' ? ', 참고 프로젝트 포함' : ''})`);
  res.json(sim.info());
});

app.post('/api/sim/next', async (req, res) => {
  const cur = sim;
  if (!cur || cur.id !== req.body?.id) return void res.status(404).json({ kind: 'other', message: '가상 회의가 없습니다. 다시 시작해 주세요.' });
  const write = ndjson(res);
  try {
    await cur.next((ev: SimEvent) => write(ev));
  } catch (e) {
    const info = errInfo(e);
    console.error('[sim]', info.kind, info.message);
    write({ t: 'error', ...info } satisfies SimEvent);
  }
  res.end();
});

app.post('/api/sim/stop', (req, res) => {
  if (sim && sim.id === req.body?.id) {
    sim.dispose();
    sim = undefined;
    console.log('[sim] 종료');
  }
  res.json({ ok: true });
});

app.post('/api/save', (req, res) => {
  try {
    const dir = saveMeeting(req.body as SaveRequest);
    console.log('[save]', dir);
    res.json({ ok: true, dir });
  } catch (e) {
    sendError(res, e);
  }
});

// ───────── 회의방 (여러 사람이 채팅으로 함께) ─────────
function roomError(res: Response, e: unknown) {
  if (e instanceof RoomError) return void res.status(e.status).json({ kind: 'other', message: e.message });
  sendError(res, e);
}

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
}

app.post('/api/room/open', (req, res) => {
  try {
    const room = openRoom(req.body?.meeting ?? { goal: '', agenda: [], participants: [] }, String(req.body?.hostName ?? ''));
    const origin = /^https?:\/\/[\w.\-:[\]]+$/.test(String(req.body?.origin ?? '')) ? String(req.body.origin) : 'http://localhost:5173';
    const port = new URL(origin).port;
    const urls = [`${origin}/?join=${room.id}`];
    if (SHARED) for (const ip of lanAddresses()) urls.push(`http://${ip}${port ? ':' + port : ''}/?join=${room.id}`);
    res.json({ roomId: room.id, hostKey: room.hostKey, urls, shared: SHARED } satisfies RoomOpenResponse);
  } catch (e) {
    roomError(res, e);
  }
});

app.get('/api/room/:id', (req, res) => {
  try {
    res.json(roomInfo(req.params.id));
  } catch (e) {
    roomError(res, e);
  }
});

app.get('/api/room/:id/events', (req, res) => {
  try {
    joinRoom(req.params.id, req.query.name, req.query.key, res);
  } catch (e) {
    roomError(res, e);
  }
});

app.post('/api/room/:id/chat', (req, res) => {
  try {
    res.json(postChat(req.params.id, req.body?.name, req.body?.text));
  } catch (e) {
    roomError(res, e);
  }
});

app.post('/api/room/:id/live', (req, res) => {
  try {
    postLive(req.params.id, req.body?.key, req.body?.live ?? {});
    res.json({ ok: true });
  } catch (e) {
    roomError(res, e);
  }
});

// ───────── WhisperLiveKit (화자 구분 음성 인식) ─────────
app.get('/api/wlk/status', async (_req, res) => res.json(await wlkStatus()));
app.post('/api/wlk/start', async (_req, res) => res.json(await wlkStart()));
app.post('/api/wlk/stop', async (_req, res) => res.json(await wlkStop()));

// ───────── 로컬 음성 처리 서버 (Whisper + 화자 구분, stt/server.py) ─────────
app.get('/api/stt/status', async (_req, res) => res.json(await sttStatus()));
app.post('/api/stt/start', async (req, res) => res.json(await sttStart({ model: req.body?.model, diarization: req.body?.diarization })));
app.post('/api/stt/stop', async (_req, res) => res.json(await sttStop()));

// 업로드된 음성 파일(m4a·mp3·wav·zip 등)을 16kHz 모노 PCM 으로 변환해 실시간 스트리밍 재현에 쓴다.
app.post('/api/stt/decode', express.raw({ type: 'application/octet-stream', limit: '250mb' }), (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const rawName = String(req.headers['x-filename'] ?? 'audio.bin');
    let name = rawName;
    try {
      name = decodeURIComponent(rawName);
    } catch {}
    const info = decodeAudioUpload(raw, name);
    console.log(`[stt-upload] ${info.name} (${info.durationSec}s, ${(info.bytes / 1024 / 1024).toFixed(1)}MB PCM)`);
    res.json(info);
  } catch (e) {
    sendError(res, e);
  }
});

app.get('/api/stt/audio/:id/pcm', (req, res) => {
  const item = getDecodedAudio(req.params.id);
  if (!item) return void res.status(404).json({ kind: 'other', message: '업로드한 음성 파일을 찾지 못했습니다. 다시 선택해 주세요.' });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.send(item.pcm);
});

app.get('/api/stt/audio/:id/wav', (req, res) => {
  const item = getDecodedAudio(req.params.id);
  if (!item) return void res.status(404).end();
  const wav = pcmToWavBuffer(item.pcm);
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Accept-Ranges', 'bytes');
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d+)-(\d*)/);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Math.min(Number(m[2]), wav.length - 1) : wav.length - 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${wav.length}`);
      res.setHeader('Content-Length', String(end - start + 1));
      return void res.end(wav.subarray(start, end + 1));
    }
  }
  res.setHeader('Content-Length', String(wav.length));
  res.send(wav);
});

// 확정 발언 문맥 보정. 원문(raw)과 보정본(text)을 따로 돌려준다. 숫자·부정·사람 이름·화자는 서버가 막는다.
app.post('/api/stt/refine', async (req, res) => {
  try {
    const body = req.body as RefineRequest;
    const segments = (body?.segments ?? [])
      .map((s) => ({ sttId: Number(s?.sttId), raw: String(s?.raw ?? '').trim(), speaker: s?.speaker ? String(s.speaker) : undefined }))
      .filter((s) => Number.isFinite(s.sttId) && s.raw);
    if (!segments.length) return void res.json({ segments: [] } satisfies RefineResult);
    const request: RefineRequest = {
      meetingId: String(body?.meetingId ?? ''),
      meeting: { goal: String(body?.meeting?.goal ?? ''), agenda: body?.meeting?.agenda ?? [], participants: body?.meeting?.participants ?? [] },
      segments,
      context: (body?.context ?? []).slice(-6),
    };
    const mode = body?.aiMode ?? refineCfg.aiMode;
    if (mode !== 'claude' && mode !== 'agy' && mode !== 'gemini' && mode !== 'ollama') {
      res.json(refineMock(request));
    } else {
      const defaultModel =
        mode === 'agy'
          ? 'gemini-4-carbon-low'
          : mode === 'gemini'
            ? 'gemini-3.5-flash'
            : mode === 'ollama'
              ? 'qwen3:8b'
              : 'sonnet';
      res.json(await refineSegments(request, refineCfg.model || defaultModel, refineCfg.brief, mode));
    }
  } catch (e) {
    sendError(res, e);
  }
});

// 폴더 목록·프로젝트 파일을 읽는 API 가 있으므로 이 컴퓨터에서만 접속을 받는다.
const server = app.listen(PORT, '127.0.0.1', () => console.log(`도담이 서버: http://127.0.0.1:${PORT}`));
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(`[server] 포트 ${PORT} 바인딩 오류:`, err.code || err.message);
});
// 브라우저 마이크(PCM) ↔ 로컬 음성 처리 서버 WebSocket 다리
attachSttBridge(server);

// 일시적인 소켓 리셋(ECONNRESET 등)으로 백엔드 서버 프로세스가 죽지 않도록 보호한다.
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

function shutdown() {
  ai?.dispose();
  mockup?.dispose();
  sim?.dispose();
  closeAllRooms();
  killLoginProc();
  killGeminiLoginProc();
  server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
