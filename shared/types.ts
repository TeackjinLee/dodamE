// 서버와 화면이 함께 쓰는 타입
import type { MockupBlockSpec } from './mockupBlocks';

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

export interface MeetingInfo {
  goal: string;
  agenda: string[];
  participants: string[];
}

export type AiMode = 'claude' | 'mock';

export type MockupEngine = 'blocks' | 'astryx' | 'tailwind';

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
  previousBlocks?: MockupBlockSpec;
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

// ───────── Claude CLI 계정 상태·로그인 ─────────
export interface ClaudeAuthStatus {
  loggedIn: boolean;
  email?: string;
  authMethod?: string;
  subscriptionType?: string;
  orgName?: string;
  loginState: 'idle' | 'pending' | 'success' | 'error';
  loginUrl?: string;
  loginOutput?: string;
  loginError?: string;
  needsCode?: boolean;
}
