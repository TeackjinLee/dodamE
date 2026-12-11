// 서버와 화면이 함께 쓰는 타입

export type NodeKind = 'agenda' | 'claim' | 'evidence' | 'question' | 'decision' | 'action';
export const NODE_KINDS: NodeKind[] = ['agenda', 'claim', 'evidence', 'question', 'decision', 'action'];
export const KIND_LABEL: Record<NodeKind, string> = {
  agenda: '안건',
  claim: '주장',
  evidence: '근거',
  question: '질문',
  decision: '결정',
  action: '할 일',
};

export type DirectionStatus = 'on_track' | 'drifting' | 'looping' | 'stalled';
export const DIRECTION_LABEL: Record<DirectionStatus, string> = {
  on_track: '목표로 가는 중',
  drifting: '주제에서 벗어남',
  looping: '같은 논쟁 반복',
  stalled: '결론 없이 정체',
};

export interface Segment {
  id: number;
  ts: number; // 회의 시작부터 지난 ms
  text: string;
  speaker?: string;
  /** Whisper 화자 분리가 붙인 원래 번호(예: '화자 1'). 이름을 다시 연결할 때 쓴다. */
  voice?: string;
  /** 로컬 음성 처리 서버가 매긴 자막 번호(뒤늦은 수정을 맞춰 넣을 때 쓴다) */
  sttId?: number;
  /** Claude 문맥 보정 전 원문. 보정했을 때만 채운다(text 는 보정본). */
  raw?: string;
}

/** WhisperLiveKit(로컬 Whisper + 화자 분리) 서버 상태 */
export interface WlkStatus {
  state: 'missing' | 'stopped' | 'starting' | 'ready' | 'error';
  message?: string;
  log?: string;
  port: number;
  model: string;
  home: string;
}

/** 도담이 로컬 음성 처리 서버(stt/server.py) 상태 */
export interface SttStatus {
  state: 'missing' | 'stopped' | 'loading' | 'ready' | 'error';
  message?: string;
  log?: string;
  port: number;
  home: string;
  /** 지금 쓰는(또는 쓰려는) Whisper 모델 이름 */
  model: string;
  modelLabel?: string;
  language: string;
  device?: 'cuda' | 'cpu' | string;
  computeType?: string;
  diarization?: string;
  diarizationLabel?: string;
  warnings?: string[];
  loadMs?: Record<string, number>;
  gpu?: { totalMiB: number; usedMiB: number; torchAllocatedMiB: number; torchReservedMiB: number } | null;
  /** 고를 수 있는 모델 목록 */
  models?: { name: string; label: string; note?: string; benchOnly?: boolean }[];
}

/** 로컬 음성 처리 서버가 확정한 발언 하나(원문). 보정본은 Segment.text 로 따로 둔다. */
export interface SttFinal {
  id: number;
  startMs: number;
  endMs: number;
  speakerId: number;
  raw: string;
}

/** 로컬 음성 처리 서버 → 브라우저 이벤트 */
export type SttEvent =
  | ({ type: 'ready' } & SttStatus)
  | { type: 'hotwords'; terms: string[] }
  | { type: 'partial'; id: number; startMs: number; endMs: number; text: string }
  | { type: 'final'; id: number; startMs: number; endMs: number; text: string; speakerId: number | null; speakerName?: string | null; decodeMs?: number; latencyMs?: number }
  | { type: 'revision'; id: number; speakerId?: number; speakerName?: string | null; text?: string }
  | { type: 'metrics'; audioSec: number; finals: number; decodeMsMedian: number | null; latencyMsMedian: number | null; gpu?: SttStatus['gpu'] }
  | { type: 'error'; message: string; fatal?: boolean }
  | { type: 'ready_to_stop' }
  | { type: 'pong' };

/** 확정 발언 문맥 보정 요청 */
export interface RefineRequest {
  meetingId: string;
  meeting: MeetingInfo;
  /** 보정할 확정 발언들(원문) */
  segments: { sttId: number; raw: string; speakerId?: number; speaker?: string }[];
  /** 앞 발언 몇 개(문맥용, 보정하지 않는다) */
  context?: { speaker?: string; text: string }[];
  aiMode?: AiMode;
}

export interface RefinedSegment {
  sttId: number;
  raw: string;
  /** 실제로 쓸 글자. 검사에 걸리면 원문과 같다. */
  text: string;
  changed: boolean;
  /** 보정을 받아들이지 않은 이유 */
  reason?: string;
}

export interface RefineResult {
  segments: RefinedSegment[];
}

export interface CompactNode {
  id: string;
  kind: NodeKind;
  label: string;
  detail?: string;
  parent?: string;
  /** 이 노드의 근거가 된 발언(Segment) id 목록 */
  sourceSegIds?: number[];
}

/** 참석자 한 명. 이름만 필수이고 소속·직급은 적으면 AI 맥락과 머리말에 쓰인다. */
export interface ParticipantProfile {
  name: string;
  /** 소속 (팀·부서·회사) */
  org?: string;
  /** 직급·직책 */
  title?: string;
}

/** 회의 전 마이크 테스트에서 등록해 둔 목소리 하나. embedding 은 길이를 1 로 맞춘 성문 벡터다. */
export interface EnrolledVoice {
  name: string;
  embedding: number[];
}

export interface MeetingInfo {
  goal: string;
  agenda: string[];
  /** 화자 이름 목록. 화자 버튼·색·담당자 찾기가 이 문자열을 그대로 쓴다. */
  participants: string[];
  /** 이름에 딸린 소속·직급. participants 와 같은 순서이며, 예전 회의에는 없을 수 있다. */
  participantProfiles?: ParticipantProfile[];
}

/** "지은(디자인팀 팀장)" 처럼 사람을 한 줄로 적는다. 소속·직급이 없으면 이름만. */
export function participantLabel(p: ParticipantProfile): string {
  const extra = [p.org, p.title].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
  return extra ? `${p.name}(${extra})` : p.name;
}

export type CliProvider = 'claude' | 'agy' | 'gemini' | 'ollama';
export type AiMode = CliProvider | 'mock';

export type MockupEngine = 'forms' | 'astryx' | 'tailwind';

export interface StartRequest extends MeetingInfo {
  aiMode: AiMode;
  models: { live: string; heavy: string };
  /** 목업을 그리는 방식: Astryx 디자인 시스템 컴포넌트 또는 Tailwind 자유형 */
  mockupEngine?: MockupEngine;
  /** 참고할 프로젝트 폴더. git 저장소면 feature/dodam-* 브랜치에서 진행한다. */
  project?: { path: string; resumeBranch?: string; uiFiles?: string[] };
}

export interface StartResponse {
  ok: true;
  project?: ProjectRef;
}

export type GraphOp =
  | { op: 'add_node'; id: string; kind: NodeKind; label: string; detail?: string; parent?: string; sourceSegIds?: number[] }
  | { op: 'update_node'; id: string; label?: string; detail?: string; kind?: NodeKind; sourceSegIds?: number[] }
  | { op: 'remove_node'; id: string }
  | { op: 'add_edge'; from: string; to: string; label?: string };

export interface Direction {
  score: number;
  status: DirectionStatus;
  message: string;
  question?: string;
}

export interface MockupSuggest {
  topic: string;
  reason: string;
}

export type Trigger = 'auto' | 'wake' | 'button';

export interface UpdateRequest {
  trigger: Trigger;
  newSegments: Segment[];
  edits: string[];
  command?: string;
  graph: CompactNode[];
  nextId: number;
}

// /api/update 가 한 줄씩 흘려보내는 이벤트
export type UpdateEvent =
  | { t: 'op'; op: GraphOp }
  | { t: 'direction'; direction: Direction }
  | { t: 'mockup_suggest'; suggest: MockupSuggest }
  | { t: 'error'; kind: ErrorKind; message: string }
  | { t: 'done' };

export type ErrorKind = 'rate_limit' | 'auth' | 'process' | 'timeout' | 'other';

export interface CheckQuestion {
  q: string;
  why: string;
  options: string[];
}

export interface CheckResult {
  score: number;
  status: DirectionStatus;
  summary: string;
  questions: CheckQuestion[];
}

export interface CheckRequest {
  graph: CompactNode[];
  newSegments: Segment[];
}

export interface ConclusionOption {
  id: string;
  label: string;
  desc?: string;
}

export interface ConclusionQuestion {
  id: string;
  title: string;
  body: string;
  options: ConclusionOption[];
  recommended?: string;
  recommendReason?: string;
}

export interface ConclusionSummary {
  title: string;
  goalMet: string;
  decisions: { title: string; choice: string; reason?: string }[];
  actions: { task: string; owner?: string; due?: string }[];
  openIssues: string[];
}

export type ConclusionResponse =
  | { done: false; round: number; intro?: string; questions: ConclusionQuestion[] }
  | { done: true; summary: ConclusionSummary };

export interface ConclusionAnswer {
  questionId: string;
  title: string;
  choice: string; // 고른 선택지 글자 또는 직접 쓴 답
}

export interface ConcludeRequest {
  transcript: Segment[];
  graph: CompactNode[];
  answers?: ConclusionAnswer[];
  /** 진행자가 질문에 답하지 않았을 때 대화 전체에서 최종 결론을 도담이가 직접 추려 마무리한다 */
  autoResolve?: boolean;
}

export interface MockupRequest {
  topic: string;
  instruction?: string;
  recent: Segment[];
  revise: boolean;
  /** 수정 요청 때 직전 양식 목업의 화면 데이터(JSON). 자유형 목업이면 없다. */
  previousSpec?: unknown;
}

export type MockupEvent =
  | { t: 'progress'; chars: number }
  | { t: 'html'; html: string }
  | { t: 'error'; kind: ErrorKind; message: string };

export interface SaveRequest {
  /** 있으면 <프로젝트>/.dodami/meetings 에 저장한다 */
  project?: ProjectRef;
  /** 이어서 하기용 전체 상태 (session.json) */
  session?: SessionSnapshot;
  meeting: MeetingInfo;
  startedAt: number;
  transcript: Segment[];
  graph: { nodes: CompactNode[]; edges: { from: string; to: string; label?: string }[] };
  png?: string; // data URL
  conclusion?: ConclusionSummary;
  decisionsLog?: ConclusionAnswer[];
  mockups: { topic: string; html: string }[];
}

// ───────── AI 가상 회의 (다중 에이전트 시뮬레이션) ─────────
export interface SimStartRequest {
  preset?: string;
  aiMode: AiMode;
  model: string;
  turns: number;
  /** preset === 'custom' 일 때 사용자가 입력한 회의 목표·안건·참석자 */
  meeting?: MeetingInfo;
}

export interface SimPersona {
  name: string;
  role: string;
}

export interface SimPresetInfo {
  id: string;
  label: string;
  description: string;
  defaultTurns: number;
  goal: string;
  agenda: string[];
  personas: SimPersona[];
}

export interface SimStartResponse {
  id: string;
  preset: string;
  total: number;
  goal: string;
  agenda: string[];
  personas: SimPersona[];
}

export type SimEvent =
  | { t: 'delta'; speaker: string; text: string }
  | { t: 'line'; speaker: string; text: string; index: number; total: number }
  | { t: 'end' }
  | { t: 'error'; kind: ErrorKind; message: string };

// ───────── 프로젝트 폴더 (참고·이어서 하기) ─────────
export interface ProjectRef {
  path: string;
  name: string;
  /** 이 회의가 진행되는 git 브랜치 (git 저장소가 아니면 없음) */
  branch?: string;
  /** 회의 시작 시 분석해 맥락에 반영한 현재 화면 파일 목록 */
  uiScreens?: string[];
}

export interface AnalyzedScreen {
  path: string;
  kind: 'screen' | 'route' | 'style';
  score: number;
  headings: string[];
  controls: string[];
  apis: string[];
  excerpt: string;
}

export interface UiAnalysis {
  isUiAgenda: boolean;
  keywords: string[];
  uiStack: string[];
  styleTokens: string[];
  routes: string[];
  screens: AnalyzedScreen[];
  totalUiFiles: number;
}

export interface DirEntry {
  name: string;
  path: string;
  isProject: boolean; // package.json·.git 등이 있음
}

export interface DirListing {
  path: string;
  parent?: string;
  dirs: DirEntry[];
  /** Windows 드라이브 목록 등, 처음 고를 때 보여 줄 바로가기 */
  roots: { name: string; path: string }[];
}

export interface ProjectMeeting {
  dir: string;
  goal: string;
  startedAt: number;
  savedAt: number;
  branch?: string;
  nodes: number;
  segments: number;
  hasConclusion: boolean;
}

export interface ProjectInfo {
  path: string;
  name: string;
  isGit: boolean;
  branch?: string;
  /** 커밋 안 한 변경 파일 수 */
  dirty: number;
  stack: string[];
  description?: string;
  files: number;
  meetings: ProjectMeeting[];
}

export interface SessionSnapshot {
  version: 1;
  meeting: MeetingInfo;
  startedAt: number;
  savedAt: number;
  branch?: string;
  transcript: Segment[];
  nodes: (CompactNode & { x: number; y: number })[];
  edges: { from: string; to: string; label?: string; tree: boolean }[];
  mockups: { topic: string; html: string }[];
  decisionsLog: ConclusionAnswer[];
  conclusion?: ConclusionSummary;
  direction?: Direction;
  suggests: MockupSuggest[];
}

// ───────── CLI(Claude / Gemini) 계정 상태·로그인 ─────────
export interface CliAuthStatus {
  loggedIn: boolean;
  email?: string;
  authMethod?: string;
  subscriptionType?: string;
  orgName?: string;
  cloudProject?: string;
  quotaSummary?: string[];
  cliInstalled?: boolean;
  loginState: 'idle' | 'pending' | 'success' | 'error';
  loginUrl?: string;
  loginOutput?: string;
  loginError?: string;
  needsCode?: boolean;
}
export type ClaudeAuthStatus = CliAuthStatus;
export type GeminiAuthStatus = CliAuthStatus;

// ───────── 로컬 LLM (Ollama) 상태·모델 목록 ─────────
export interface OllamaModelInfo {
  name: string;
  sizeGb: number;
  parameterSize?: string;
  quantization?: string;
}

export interface OllamaStatus {
  installed: boolean;
  running: boolean;
  url: string;
  models: OllamaModelInfo[];
  pulling?: { model: string; status: string; completed?: number; total?: number } | null;
  error?: string;
}

// ───────── 회의방: 여러 사람이 채팅으로 같은 화면을 함께 만든다 ─────────
export interface RoomChat {
  id: number;
  name: string;
  text: string;
  ts: number;
}

/** 진행자 화면이 올리는 회의 상태. 바뀐 항목만 보내고 받는 쪽이 합친다. */
export interface RoomLive {
  transcript?: Segment[];
  nodes?: SessionSnapshot['nodes'];
  edges?: SessionSnapshot['edges'];
  direction?: Direction | null;
  suggests?: MockupSuggest[];
  conclusion?: ConclusionSummary;
  mockups?: { topic: string; html: string }[];
  mockGen?: { topic: string; chars: number; revise: boolean } | null;
  busy?: boolean;
}

export interface RoomInfo {
  roomId: string;
  meeting: MeetingInfo;
  hostName: string;
  people: string[];
  live: RoomLive;
  chat: RoomChat[];
}

export type RoomEvent =
  | { t: 'hello'; room: RoomInfo }
  | { t: 'chat'; msg: RoomChat }
  | { t: 'live'; live: RoomLive }
  | { t: 'people'; people: string[] }
  | { t: 'closed' };

export interface RoomOpenResponse {
  roomId: string;
  hostKey: string;
  /** 초대 링크 후보 (같은 컴퓨터용 localhost 와, 공유 모드면 사내망 주소) */
  urls: string[];
  /** 다른 컴퓨터에서도 들어올 수 있게 켜져 있는지 (DODAMI_SHARE=1) */
  shared: boolean;
}
