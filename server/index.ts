import express, { type Response } from 'express';
import { basename } from 'node:path';
import type {
  CheckRequest,
  ConcludeRequest,
  MockupEvent,
  MockupRequest,
  SaveRequest,
  SimEvent,
  SimStartRequest,
  StartRequest,
  StartResponse,
  UpdateEvent,
  UpdateRequest,
} from '../shared/types';
import type { MeetingAi } from './backend';
import { ClaudeMeetingAi } from './claudeAi';
import { getClaudeAuthStatus, killLoginProc, logoutClaude, startClaudeLogin, submitClaudeLoginCode } from './claudeAuth';
import { AiError } from './claudeSession';
import { MockMeetingAi } from './mockAi';
import { createMockupGenerator, type MockupGenerator, type MockupGeneratorKind } from './mockup';
import { getSimPreset, listSimPresets, MeetingSimulation, toPresetInfo } from './simulate';
import { checkDir, enterMeetingBranch, inspectProject, listDirs, projectBrief, ProjectError, readSession } from './project';
import { saveMeeting } from './storage';
import { analyzeProjectUi } from './uiAnalyze';

const PORT = Number(process.env.DODAMI_SERVER_PORT ?? 8787);

let ai: MeetingAi | undefined;
let mockup: MockupGenerator | undefined;
let sim: MeetingSimulation | undefined;
let mockupCfg: { kind: MockupGeneratorKind; model: string; projectBrief?: string } = { kind: 'template', model: 'opus' };

function resetAllSessions() {
  ai?.reset?.();
  mockup?.dispose();
  mockup = undefined;
  sim?.reset();
}

const app = express();
app.use(express.json({ limit: '40mb' }));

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
  return (ev: unknown) => res.write(JSON.stringify(ev) + '\n');
}

function requireAi(res: Response): MeetingAi | undefined {
  if (!ai) res.status(400).json({ kind: 'other', message: '회의가 시작되지 않았습니다.' });
  return ai;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, meeting: !!ai });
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

app.post('/api/meeting/start', (req, res) => {
  const body = req.body as StartRequest;
  ai?.dispose();
  mockup?.dispose();
  mockup = undefined;
  const meeting = {
    goal: String(body.goal ?? '').trim(),
    agenda: (body.agenda ?? []).map(String).filter(Boolean),
    participants: (body.participants ?? []).map(String).filter(Boolean),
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
  if (body.aiMode === 'claude') {
    const models = { live: body.models?.live || 'sonnet', heavy: body.models?.heavy || 'opus' };
    ai = new ClaudeMeetingAi(meeting, models, brief);
    const kind = body.mockupEngine === 'tailwind' ? 'claude' : body.mockupEngine === 'astryx' ? 'astryx' : 'blocks';
    mockupCfg = { kind, model: models.heavy, projectBrief: brief };
  } else {
    ai = new MockMeetingAi(meeting);
    mockupCfg = { kind: 'template', model: '' };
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
  mockup ??= createMockupGenerator(mockupCfg.kind, { model: mockupCfg.model, projectBrief: mockupCfg.projectBrief });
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
  sim = new MeetingSimulation(
    body.preset,
    body.aiMode === 'claude' ? 'claude' : 'mock',
    body.model || 'sonnet',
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

// 폴더 목록·프로젝트 파일을 읽는 API 가 있으므로 이 컴퓨터에서만 접속을 받는다.
const server = app.listen(PORT, '127.0.0.1', () => console.log(`도담이 서버: http://127.0.0.1:${PORT}`));

function shutdown() {
  ai?.dispose();
  mockup?.dispose();
  sim?.dispose();
  killLoginProc();
  server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
