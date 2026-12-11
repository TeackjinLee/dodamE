import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  getNodesBounds,
  getViewportForBounds,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
} from '@xyflow/react';
import { toPng } from 'html-to-image';
import { readMockupSpec } from '../../shared/astryxHtml';
import { useEffect, useRef, useState } from 'react';
import {
  DIRECTION_LABEL,
  KIND_LABEL,
  type DirectionStatus,
  type CheckResult,
  type CliProvider,
  type CompactNode,
  type ConclusionAnswer,
  type ConclusionResponse,
  type ConclusionSummary,
  type Direction,
  type MeetingInfo,
  type MockupEvent,
  type MockupSuggest,
  type NodeKind,
  type ProjectRef,
  type RoomChat,
  type RoomEvent,
  type RoomLive,
  type SessionSnapshot,
  type SaveRequest,
  type Segment,
  type Trigger,
  type RefineRequest,
  type RefineResult,
  type UpdateEvent,
  type UpdateRequest,
} from '../../shared/types';
import { ApiError, postJson, streamNdjson } from '../lib/api';
import { findEvidenceSegments, pickBatchSources } from '../lib/evidence';
import { placeNode, relayout } from '../lib/layout';
import { buildResultSheetFromMeeting } from '../lib/resultState';
import { activeModels, type Settings } from '../lib/settings';
import { MicSource, ReplaySource, SimSource, parseScript, type SpeechMeta, type SpeechSource } from '../lib/speech';
import { WhisperSource } from '../lib/whisper';
import { AudioFileSttSource, SttSource } from '../lib/sttLive';
import { detectWake, type WakeCall } from '../lib/wake';
import { listenRoom, openRoom, pushLive, sendChat } from '../lib/room';
import { nodeTypes, type MeetingFlowNode } from './MeetingNode';
import {
  AppShell,
  Banner,
  Button,
  Icon,
  SegmentedControl,
  SegmentedControlItem,
  Selector,
  StatusDot,
  Text,
  TextInput,
  ToggleButton,
  Token,
  Toolbar,
  useToast,
} from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, VStack } from '@astryxdesign/core/Layout';
import { BoltIcon, ChatBubbleLeftRightIcon, ChevronLeftIcon, ChevronRightIcon, LinkIcon, PaintBrushIcon, PauseIcon, PlayIcon, SparklesIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { ConclusionModal, LoadingStatus, NodeEditModal, RateLimitModal } from './Modals';
import { KanbanBoard } from './v4/KanbanBoard';
import { GoalBar, MeetingTopNav } from './v4/MeetingHeader';
import { KIND_COLOR_NAME } from './v4/kinds';
import { MockupSheet } from './v4/MockupSheet';
import { PanelResizer, usePanelRatio } from './v4/PanelResizer';
import { ResultBoard, type ResultEvidenceTarget } from './v4/ResultBoard';
import { CheckInlineDock, ConclusionInlineDock, DirectionStrip, SuggestRow } from './v4/SuggestPanel';
import { TranscriptList } from './v4/TranscriptList';
import type { InputSource } from './StartScreen';

const KIND_COLOR: Record<NodeKind, string> = {
  agenda: '#4f46e5',
  claim: '#2563eb',
  evidence: '#0d9488',
  question: '#d97706',
  decision: '#16a34a',
  action: '#db2777',
};

const STATUS_TONE: Record<DirectionStatus, 'success' | 'warning' | 'error'> = {
  on_track: 'success',
  drifting: 'warning',
  looping: 'warning',
  stalled: 'error',
};

// PNG 저장(html-to-image)에도 선이 보이도록 인라인 스타일로 지정한다.
const TREE_EDGE_STYLE = { stroke: '#cbd5e1', strokeWidth: 2 };
const REL_EDGE_STYLE = { stroke: '#94a3b8', strokeWidth: 1.5, strokeDasharray: '6 4' };

/** 저장해 둔 회의(session.json)를 React Flow 노드·선으로 되돌린다. */
function restoreFlow(r?: SessionSnapshot): { nodes: MeetingFlowNode[]; edges: Edge[] } {
  if (!r) return { nodes: [], edges: [] };
  const nodes: MeetingFlowNode[] = r.nodes.map((n) => ({
    id: n.id,
    type: 'meeting',
    position: { x: n.x, y: n.y },
    data: { kind: n.kind, label: n.label, detail: n.detail, parent: n.parent, sourceSegIds: n.sourceSegIds },
  }));
  const edges: Edge[] = r.edges.map((e) =>
    e.tree
      ? { id: `t-${e.from}-${e.to}`, source: e.from, target: e.to, type: 'smoothstep', data: { tree: true }, className: 'tree-edge', style: TREE_EDGE_STYLE }
      : {
          id: `r-${e.from}-${e.to}`,
          source: e.from,
          target: e.to,
          label: e.label,
          type: 'default',
          data: { tree: false },
          className: 'rel-edge',
          style: REL_EDGE_STYLE,
          markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8' },
        },
  );
  return { nodes, edges };
}

const maxNum = (ids: string[]) => ids.reduce((m, id) => Math.max(m, Number(id.match(/^n(\d+)$/)?.[1] ?? 0)), 0);

function fmtElapsed(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function errText(e: unknown, provider: CliProvider = 'claude') {
  const brand =
    provider === 'agy' ? 'Gemini (agy)' : provider === 'gemini' ? 'Gemini' : provider === 'ollama' ? '로컬 LLM(Ollama)' : 'Claude';
  if (e instanceof ApiError && e.kind === 'rate_limit') return `${brand} 사용 한도에 걸렸습니다: ${e.message}`;
  if (e instanceof ApiError && e.kind === 'auth') return `${brand} 로그인이 필요합니다. 상단 [계정]에서 로그인해 주세요. (${e.message})`;
  return e instanceof Error ? e.message : String(e);
}

interface Props {
  meeting: MeetingInfo;
  input: InputSource;
  /** 참고 프로젝트 (git 저장소면 이 회의의 feature/dodam-* 브랜치 포함) */
  project?: ProjectRef;
  /** 이전 회의 이어서 하기 */
  resume?: SessionSnapshot;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onExit: () => void;
}

export function Meeting(props: Props) {
  return (
    <ReactFlowProvider>
      <MeetingInner {...props} />
    </ReactFlowProvider>
  );
}

function MeetingInner({ meeting, input, settings, onSettings, onExit, project, resume }: Props) {
  const rf = useReactFlow();
  // 회의방: 진행자는 AI 를 돌리고 화면 상태를 올린다. 참여자(guest)는 받은 화면을 보고 채팅만 보낸다.
  const guest = input.kind === 'guest' ? input : undefined;
  const typing = input.kind === 'chat' || input.kind === 'guest';
  const myName = input.kind === 'chat' || input.kind === 'guest' ? input.name : settings.myName.trim() || '진행자';
  const [restored] = useState(() => restoreFlow(resume));
  const [nodes, setNodes, onNodesChange] = useNodesState<MeetingFlowNode>(restored.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(restored.edges);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef(edges);
  edgesRef.current = edges;

  const lastTs = resume?.transcript.at(-1)?.ts ?? 0;
  const [startedAt] = useState(() => (resume ? Date.now() - lastTs - 1000 : Date.now()));
  // 저장 폴더 이름은 처음 시작한 시각 기준이라, 이어서 한 회의도 같은 폴더에 덮어쓴다.
  const saveKeyAt = resume?.startedAt ?? startedAt;
  const [now, setNow] = useState(Date.now());

  // 발언
  const [transcript, setTranscript] = useState<Segment[]>(() => resume?.transcript ?? []);
  const transcriptRef = useRef<Segment[]>(resume?.transcript ?? []);
  const wakeSegIds = useRef(new Set<number>());
  const segIdRef = useRef(resume?.transcript.reduce((m, s) => Math.max(m, s.id), 0) ?? 0);
  const [interim, setInterim] = useState<{ text: string; speaker?: string } | null>(null);
  const [speaker, setSpeaker] = useState<string>();
  const speakerRef = useRef<string | undefined>(undefined);
  speakerRef.current = speaker;
  // Whisper 화자 분리: '화자 1' → 참석자 이름. 회의 중에 연결하면 지난 발언 이름도 바뀐다.
  const whisper = input.kind === 'mic' && input.engine === 'whisper';
  // 목소리로 화자를 나누는 엔진(WhisperLiveKit·로컬 음성 처리 서버·음성 파일 스트리밍) 모두 화자 번호 ↔ 이름 연결이 필요하다.
  const speakerSplit = (input.kind === 'mic' && (input.engine === 'whisper' || input.engine === 'local')) || input.kind === 'audio';
  const [sttMetrics, setSttMetrics] = useState<{ latencyMsMedian: number | null; gpu?: { usedMiB: number; totalMiB: number } | null }>();
  const [voiceMap, setVoiceMap] = useState<Record<string, string>>({});
  const voiceMapRef = useRef(voiceMap);
  voiceMapRef.current = voiceMap;
  const [voices, setVoices] = useState<string[]>(() => [...new Set((resume?.transcript ?? []).map((s) => s.voice).filter((v): v is string => !!v))]);
  const nameOf = (voice?: string) => (voice ? voiceMapRef.current[voice] || voice : undefined);
  const noteVoice = (voice?: string) => {
    if (voice) setVoices((vs) => (vs.includes(voice) ? vs : [...vs, voice].sort()));
  };
  const assignVoice = (voice: string, name: string) => {
    setVoiceMap((m) => ({ ...m, [voice]: name }));
    transcriptRef.current = transcriptRef.current.map((s) => (s.voice === voice ? { ...s, speaker: name || voice } : s));
    setTranscript(transcriptRef.current);
  };
  /** 문맥 보정을 이미 보낸 자막 번호 (두 번 보내지 않는다) */
  const refinedIds = useRef(new Set<number>());
  const [refineNote, setRefineNote] = useState<string>();

  /**
   * 확정 발언 문맥 보정: 원문은 Segment.raw 에 남기고 보정본을 text 로 바꾼다.
   * 숫자·부정 표현·사람 이름·화자는 서버(server/refine.ts)가 코드로 막는다.
   */
  const runRefine = async () => {
    const todo = transcriptRef.current.filter((s) => s.sttId !== undefined && !refinedIds.current.has(s.sttId)).slice(0, 10);
    if (todo.length < 2) return;
    for (const s of todo) refinedIds.current.add(s.sttId!);
    const context = transcriptRef.current.filter((s) => !todo.includes(s)).slice(-4).map((s) => ({ speaker: s.speaker, text: s.text }));
    try {
      const result = await postJson<RefineResult>('/api/stt/refine', {
        meetingId: String(startedAt),
        meeting: { goal: meeting.goal, agenda: meeting.agenda, participants: meeting.participants },
        segments: todo.map((s) => ({ sttId: s.sttId!, raw: s.raw ?? s.text, speaker: s.speaker })),
        context,
        aiMode: settings.aiMode,
      } satisfies RefineRequest);
      const byId = new Map(result.segments.map((r) => [r.sttId, r]));
      let changed = 0;
      let blocked = 0;
      transcriptRef.current = transcriptRef.current.map((s) => {
        const r = s.sttId === undefined ? undefined : byId.get(s.sttId);
        if (!r) return s;
        if (r.reason) blocked++;
        if (!r.changed) return s;
        changed++;
        return { ...s, raw: r.raw, text: r.text };
      });
      if (changed) setTranscript(transcriptRef.current);
      setRefineNote(changed || blocked ? `문맥 보정 ${changed}건${blocked ? ` · 원문 유지 ${blocked}건` : ''}` : undefined);
    } catch {
      // 보정은 거들기만 하는 기능이다. 실패하면 원문을 그대로 쓰고 다시 시도하지 않는다.
      setRefineNote('문맥 보정을 하지 못해 원문을 그대로 씁니다');
    }
  };

  /** 음성 처리 서버가 뒤늦게 고친 화자·글자를 이미 기록한 발언에 맞춰 넣는다. */
  const reviseSegment = (sttId: number, patch: { voice?: string; text?: string; speaker?: string }) => {
    noteVoice(patch.voice);
    let hit = false;
    transcriptRef.current = transcriptRef.current.map((s) => {
      if (s.sttId !== sttId) return s;
      hit = true;
      const voice = patch.voice ?? s.voice;
      const manual = voice ? voiceMapRef.current[voice] : undefined;
      // onFinal 과 같은 차례: 사람이 직접 연결한 것 > 사전 등록으로 찾은 이름 > 화자 번호
      const named = manual || patch.speaker || voice;
      return { ...s, ...(patch.text ? { text: patch.text } : {}), ...(voice ? { voice, speaker: named ?? voice } : named ? { speaker: named } : {}) };
    });
    if (hit) setTranscript(transcriptRef.current);
  };
  const [sourceState, setSourceState] = useState<'running' | 'paused' | 'stopped'>('stopped');
  const sourceRef = useRef<SpeechSource | undefined>(undefined);
  const [replayProgress, setReplayProgress] = useState<{ i: number; n: number }>();

  // AI 갱신
  // 이어서 하면 지난 발언은 이미 도식에 들어가 있으므로 보낸 것으로 친다.
  const lastSentRef = useRef(segIdRef.current);
  const editsRef = useRef<string[]>(
    resume ? [`지난 회의(${new Date(resume.startedAt).toLocaleString('ko-KR')})를 이어서 진행한다. 지금 도식은 지난번까지 정리한 내용이니 지우지 말고 이어서 다듬는다.`] : [],
  );
  const nextIdRef = useRef(maxNum(restored.nodes.map((n) => n.id)) + 1);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<{ trigger: Trigger; command?: string } | null>(null);
  const intervalRef = useRef(settings.intervalSec);
  const [intervalSec, setIntervalSec] = useState(settings.intervalSec);
  const lastRunRef = useRef(Date.now());
  const [direction, setDirection] = useState<Direction | null>(resume?.direction ?? null);
  const [suggests, setSuggests] = useState<MockupSuggest[]>(resume?.suggests ?? []);
  const [banner, setBanner] = useState<string | null>(null);
  const [authAlert, setAuthAlert] = useState<{ kind: 'rate_limit' | 'auth' | 'switch'; message?: string; modalOpen: boolean } | null>(null);
  const authAlertRef = useRef(authAlert);
  authAlertRef.current = authAlert;
  const [cmdText, setCmdText] = useState('');

  // 목업
  const [mockups, setMockups] = useState<{ topic: string; html: string }[]>(resume?.mockups ?? []);
  const mockupsRef = useRef(mockups);
  mockupsRef.current = mockups;
  const [mockIdx, setMockIdx] = useState(Math.max(0, (resume?.mockups.length ?? 1) - 1));
  const [mockGen, setMockGen] = useState<{ topic: string; chars: number; revise: boolean } | null>(null);
  const mockGenRef = useRef(mockGen);
  mockGenRef.current = mockGen;
  const [mockOpen, setMockOpen] = useState(false);
  // 도식 보기 방식: 모든 회의 주제에서 범용 블록 기반 '결과' 보기를 기본으로 둔다.
  const [view, setView] = useState<'result' | 'cards' | 'graph'>('result');
  // 목업 패널 너비: 화면 폭의 45%(비율로 기억), 왼쪽 경계를 끌어서 조절
  const mockPanel = usePanelRatio('dodami-mockup-ratio');
  // 화면 밖에 있던 그래프를 꺼내 보일 때 화면에 맞춘다.
  useEffect(() => {
    if (view !== 'graph') return;
    const t = window.setTimeout(() => void rf.fitView({ padding: 0.15, duration: 300 }), 60);
    return () => clearTimeout(t);
  }, [view]);

  // 점검(도식 위 비차단 인라인)·결론(로딩은 도식 위, 결정 필요/완료 시에만 팝업)·편집
  const [check, setCheck] = useState<{ loading: boolean; error?: string; result?: CheckResult } | null>(null);
  const [concl, setConcl] = useState<{
    loading: boolean;
    autoResolving?: boolean;
    autoResolved?: boolean;
    modalOpen: boolean;
    error?: string;
    data?: ConclusionResponse;
    lastAnswers?: ConclusionAnswer[];
  } | null>(null);
  const [conclLog, setConclLog] = useState<ConclusionAnswer[]>(resume?.decisionsLog ?? []);
  const [finalSummary, setFinalSummary] = useState<ConclusionSummary | undefined>(resume?.conclusion);
  const [editing, setEditingRaw] = useState<string | null>(null);
  const setEditing = (id: string | null) => (guest && id ? showToast('도식 편집은 진행자 화면에서 합니다. 채팅으로 요청해 주세요.') : setEditingRaw(id));
  // 카드 > 아이콘 클릭 시 강조할 근거 자막 상태
  const [evidence, setEvidence] = useState<{ nodeId: string; label: string; segIds: number[]; idx: number; tick: number } | null>(null);

  // 짧은 알림은 Astryx Toast 로 띄운다.
  const axToast = useToast();
  const showToast = (t: string) => axToast({ body: t, isAutoHide: true, autoHideDuration: 4000 });

  // ───────── 도식 ─────────
  const fitTimer = useRef<number | undefined>(undefined);
  const follow = () => {
    if (!settings.followView) return;
    clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(() => rf.fitView({ duration: 600, padding: 0.15, maxZoom: 1.2 }), 250);
  };

  const compactGraph = (): CompactNode[] =>
    nodesRef.current.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      detail: n.data.detail,
      parent: n.data.parent,
      sourceSegIds: n.data.sourceSegIds,
    }));

  const showNodeEvidence = (node: MeetingFlowNode) => {
    const m = findEvidenceSegments(node, transcriptRef.current);
    if (!m) {
      showToast('아직 연결할 자막 발언이 없습니다.');
      return;
    }
    const primaryIdx = Math.max(0, m.segIds.indexOf(m.primaryId));
    setEvidence((prev) => ({
      nodeId: node.id,
      label: node.data.label,
      segIds: m.segIds,
      idx: primaryIdx,
      tick: (prev?.tick ?? 0) + 1,
    }));
  };

  const showNodeEvidenceById = (id: string) => {
    const node = nodesRef.current.find((n) => n.id === id);
    if (node) showNodeEvidence(node);
  };

  const showResultEvidence = (target: ResultEvidenceTarget) => {
    if (!target.segIds.length) return;
    setEvidence((prev) => ({
      nodeId: target.itemId,
      label: target.label,
      segIds: target.segIds,
      idx: target.segIds.length - 1,
      tick: (prev?.tick ?? 0) + 1,
    }));
  };

  const resultSheet = buildResultSheetFromMeeting(meeting, nodes, transcript, finalSummary);

  const stepEvidence = (delta: -1 | 1) => {
    setEvidence((prev) => {
      if (!prev || prev.segIds.length <= 1) return prev;
      const nextIdx = (prev.idx + delta + prev.segIds.length) % prev.segIds.length;
      return { ...prev, idx: nextIdx, tick: prev.tick + 1 };
    });
  };

  const bumpId = (id: string) => {
    const m = id.match(/^n(\d+)$/);
    if (m) nextIdRef.current = Math.max(nextIdRef.current, Number(m[1]) + 1);
  };

  const setNodesBoth = (fn: (prev: MeetingFlowNode[]) => MeetingFlowNode[]) => {
    nodesRef.current = fn(nodesRef.current);
    setNodes(fn);
  };
  const setEdgesBoth = (fn: (prev: Edge[]) => Edge[]) => {
    edgesRef.current = fn(edgesRef.current);
    setEdges(fn);
  };

  const updateNodeData = (id: string, patch: Partial<MeetingFlowNode['data']>) =>
    setNodesBoth((prev) => prev.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch, flash: Date.now() } } : n)));

  const removeNodes = (ids: string[]) => {
    const set = new Set(ids);
    setNodesBoth((prev) => prev.filter((n) => !set.has(n.id)));
    setEdgesBoth((prev) => prev.filter((e) => !set.has(e.source) && !set.has(e.target)));
  };

  const applyEvent = (ev: UpdateEvent, batchSegs: Segment[] = []) => {
    if (ev.t === 'direction') return setDirection(ev.direction);
    if (ev.t === 'mockup_suggest') {
      setSuggests((prev) => (prev.some((s) => s.topic === ev.suggest.topic) ? prev : [...prev, ev.suggest].slice(-3)));
      return;
    }
    if (ev.t !== 'op') return;
    const op = ev.op;
    switch (op.op) {
      case 'add_node': {
        bumpId(op.id);
        const srcIds = op.sourceSegIds ?? pickBatchSources(op.label, op.detail, batchSegs);
        if (nodesRef.current.some((n) => n.id === op.id)) {
          updateNodeData(op.id, { kind: op.kind, label: op.label, detail: op.detail, ...(srcIds ? { sourceSegIds: srcIds } : {}) });
          break;
        }
        const parent = op.parent && nodesRef.current.some((n) => n.id === op.parent) ? op.parent : undefined;
        const position = placeNode(nodesRef.current, parent);
        const node: MeetingFlowNode = {
          id: op.id,
          type: 'meeting',
          position,
          data: { kind: op.kind, label: op.label, detail: op.detail, parent, sourceSegIds: srcIds },
        };
        setNodesBoth((prev) => [...prev, node]);
        if (parent) {
          setEdgesBoth((prev) => [...prev, { id: `t-${parent}-${op.id}`, source: parent, target: op.id, type: 'smoothstep', data: { tree: true }, className: 'tree-edge', style: TREE_EDGE_STYLE }]);
        }
        follow();
        break;
      }
      case 'update_node': {
        const patch: Partial<MeetingFlowNode['data']> = {};
        if (op.label) patch.label = op.label;
        if (op.detail) patch.detail = op.detail;
        if (op.kind) patch.kind = op.kind;
        const existing = nodesRef.current.find((n) => n.id === op.id);
        const addedSrc = op.sourceSegIds ?? (batchSegs.length ? pickBatchSources(op.label ?? existing?.data.label ?? '', op.detail ?? existing?.data.detail, batchSegs) : undefined);
        if (addedSrc?.length) {
          patch.sourceSegIds = [...new Set([...(existing?.data.sourceSegIds ?? []), ...addedSrc])];
        }
        updateNodeData(op.id, patch);
        break;
      }
      case 'remove_node':
        removeNodes([op.id]);
        break;
      case 'add_edge': {
        const id = `r-${op.from}-${op.to}`;
        if (edgesRef.current.some((e) => e.id === id)) break;
        setEdgesBoth((prev) => [
          ...prev,
          {
            id,
            source: op.from,
            target: op.to,
            label: op.label,
            type: 'default',
            data: { tree: false },
            className: 'rel-edge',
            style: REL_EDGE_STYLE,
            markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8' },
          },
        ]);
        break;
      }
    }
  };

  const cliProvider: CliProvider =
    settings.aiMode === 'agy'
      ? 'agy'
      : settings.aiMode === 'gemini'
        ? 'gemini'
        : settings.aiMode === 'ollama'
          ? 'ollama'
          : 'claude';
  const fmtErr = (e: unknown) => errText(e, cliProvider);

  // ───────── AI 갱신 ─────────
  const handleAiError = (e: unknown) => {
    const kind = e instanceof ApiError ? e.kind : 'other';
    if (kind === 'rate_limit' || kind === 'auth') {
      if (input.kind === 'sim') sourceRef.current?.pause();
      const rawMsg = e instanceof Error ? e.message : String(e);
      setAuthAlert((prev) => ({ kind, message: rawMsg, modalOpen: prev ? prev.modalOpen : true }));
      setBanner(`${fmtErr(e)} — 다른 계정으로 로그인한 뒤 이어서 진행해 주세요.`);
    } else {
      setBanner(fmtErr(e));
    }
  };

  const ensureServerMeeting = async () => {
    const h = (await fetch('/api/health').then((r) => r.json())) as { meeting?: boolean; aiMode?: string };
    if (h.meeting && h.aiMode === settings.aiMode) return;
    await postJson('/api/meeting/start', {
      ...meeting,
      aiMode: settings.aiMode,
      models: activeModels(settings),
      mockupEngine: settings.mockupEngine,
      project: project ? { path: project.path, resumeBranch: project.branch, uiFiles: project.uiScreens } : undefined,
    });
  };

  const resumeAfterAccountSwitch = async (email?: string) => {
    authAlertRef.current = null;
    setAuthAlert(null);
    setBanner(null);
    lastRunRef.current = Date.now();
    try {
      await ensureServerMeeting();
    } catch {}
    showToast(email ? `다른 계정(${email})으로 연결했습니다. 회의를 이어서 진행합니다.` : '새 계정으로 연결했습니다. 회의를 이어서 진행합니다.');
    if (sourceRef.current) sourceRef.current.start();
    if (!nodesRef.current.length) {
      void runUpdate('button', '회의 목표와 안건으로 시작 도식을 깔아줘');
    } else if (unsentSegments().length > 0 || editsRef.current.length > 0) {
      void runUpdate('button');
    }
  };

  const unsentSegments = () => transcriptRef.current.filter((s) => s.id > lastSentRef.current && !wakeSegIds.current.has(s.id));

  const runUpdate = async (trigger: Trigger, command?: string) => {
    if (guest) {
      if (trigger !== 'auto') say(`도담아 ${command || '지금까지 이야기 바로 반영해줘'}`);
      return;
    }
    if (busyRef.current) {
      if (trigger !== 'auto') {
        const prev = pendingRef.current?.command;
        pendingRef.current = { trigger, command: [prev, command].filter(Boolean).join(' / ') || undefined };
      }
      return;
    }
    const segs = unsentSegments();
    const edits = editsRef.current;
    if (trigger === 'auto' && !segs.length && !edits.length) return;

    busyRef.current = true;
    setBusy(true);
    lastRunRef.current = Date.now();
    const prevLastSent = lastSentRef.current;
    lastSentRef.current = transcriptRef.current.at(-1)?.id ?? lastSentRef.current;
    editsRef.current = [];
    const req: UpdateRequest = { trigger, newSegments: segs, edits, command, graph: compactGraph(), nextId: nextIdRef.current };
    let failed = false;
    try {
      await ensureServerMeeting();
      await streamNdjson<UpdateEvent>('/api/update', req, (ev) => {
        if (ev.t === 'error') {
          failed = true;
          handleAiError(new ApiError(ev.message, ev.kind));
        } else applyEvent(ev, segs);
      });
    } catch (e) {
      failed = true;
      handleAiError(e);
    }
    if (failed) {
      // 다음 갱신 때 다시 보내도록 되돌린다.
      lastSentRef.current = Math.min(lastSentRef.current, prevLastSent);
      editsRef.current = [...edits, ...editsRef.current];
    } else {
      authAlertRef.current = null;
      setAuthAlert(null);
      setBanner(null);
    }
    busyRef.current = false;
    setBusy(false);
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) void runUpdate(pending.trigger, pending.command);
  };

  // ───────── 방향성 점검 ─────────
  const openCheck = async () => {
    if (guest) return say('도담아 우리 회의 방향 잘 가고 있어?');
    setCheck({ loading: true });
    // 아직 도식에 반영 안 된 발언은 참고로만 보내고, 다음 갱신 때 도식용으로 다시 보낸다.
    const newSegments = unsentSegments();
    try {
      await ensureServerMeeting();
      const result = await postJson<CheckResult>('/api/check', { graph: compactGraph(), newSegments });
      setCheck({ loading: false, result });
      setDirection({ score: result.score, status: result.status, message: result.summary });
    } catch (e) {
      setCheck({ loading: false, error: fmtErr(e) });
    }
  };

  // ───────── 결론 (로딩은 도식 위 비차단 바, 결정 필요/완료 시에만 팝업) ─────────
  const requestConclusion = async (answers?: ConclusionAnswer[], opts?: { autoResolve?: boolean }) => {
    const autoResolve = !!opts?.autoResolve;
    setConcl((c) => ({
      loading: true,
      autoResolving: autoResolve,
      autoResolved: autoResolve ? true : c?.autoResolved,
      modalOpen: false, // 로딩 중에는 팝업을 닫아 대화를 막지 않는다
      data: c?.data,
      lastAnswers: answers,
    }));
    try {
      await ensureServerMeeting();
      const data = await postJson<ConclusionResponse>('/api/conclude', {
        transcript: transcriptRef.current,
        graph: compactGraph(),
        answers,
        autoResolve,
      });
      if (answers) setConclLog((l) => [...l, ...answers]);
      if (data.done) {
        setFinalSummary(data.summary);
        setConcl({ loading: false, autoResolving: false, autoResolved: autoResolve, modalOpen: true, data });
        return;
      }
      // 질문이 0개면 빈 팝업을 띄우지 않고 바로 대화에서 최종 추림으로 넘긴다.
      if (!data.questions.length && !autoResolve) {
        void requestConclusion(undefined, { autoResolve: true });
        return;
      }
      // 결정이 필요한 질문이 있을 때만 팝업을 연다.
      setConcl({ loading: false, autoResolving: false, autoResolved: false, modalOpen: true, data });
    } catch (e) {
      setConcl((c) => ({
        loading: false,
        autoResolving: false,
        autoResolved: c?.autoResolved,
        modalOpen: false,
        data: c?.data,
        error: fmtErr(e),
        lastAnswers: answers,
      }));
    }
  };
  const openConclusion = () => {
    if (guest) return say('도담아 결론 정리해줘');
    if (concl?.loading) {
      showToast('결론을 정리하는 중입니다. 대화를 계속하셔도 됩니다.');
      return;
    }
    if (concl?.data && !concl.error) {
      setConcl((c) => (c ? { ...c, modalOpen: true } : c));
      return;
    }
    setConclLog([]);
    void requestConclusion();
  };

  // ───────── 목업 ─────────
  const generateMockup = async (topic: string, instruction: string | undefined, revise: boolean) => {
    if (guest) return say(revise ? `도담아 목업 ${instruction ?? ''} 수정해줘` : `도담아 ${topic} 목업 만들어줘`);
    if (mockGenRef.current) return showToast('목업을 만드는 중입니다. 끝나면 다시 요청해 주세요.');
    const previous = revise ? mockupsRef.current.at(-1) : undefined;
    revise = !!previous;
    const baseTopic = previous?.topic ?? topic;
    const previousSpec = previous ? readMockupSpec(previous.html) : undefined;
    setMockOpen(true);
    setMockGen({ topic: baseTopic, chars: 0, revise });
    const recent = transcriptRef.current.filter((s) => !wakeSegIds.current.has(s.id)).slice(-12);
    let html: string | undefined;
    try {
      await ensureServerMeeting();
      await streamNdjson<MockupEvent>('/api/mockup', { topic: baseTopic, instruction, recent, revise, previousSpec }, (ev) => {
        if (ev.t === 'progress') setMockGen((g) => (g ? { ...g, chars: ev.chars } : g));
        else if (ev.t === 'html') html = ev.html;
        else if (ev.t === 'error') throw new ApiError(ev.message, ev.kind);
      });
    } catch (e) {
      handleAiError(e);
    }
    if (html) {
      const h = html;
      setMockups((prev) => {
        const next = revise ? [...prev.slice(0, -1), { topic: baseTopic, html: h }] : [...prev, { topic: baseTopic, html: h }];
        setMockIdx(next.length - 1);
        return next;
      });
      setSuggests((prev) => prev.filter((s) => s.topic !== topic));
    }
    setMockGen(null);
  };

  // Astryx 목업이 실행 중 오류를 알리면(iframe → postMessage) 같은 화면을 한 번 자동으로 고친다.
  const autoFixedRef = useRef(new Set<string>());
  const onMockupError = (message: string) => {
    if (guest) return; // 고치는 요청은 진행자 화면 한 곳에서만 보낸다
    const cur = mockupsRef.current[mockIdx];
    if (!cur || mockGenRef.current || mockIdx !== mockupsRef.current.length - 1) return;
    if (autoFixedRef.current.has(cur.html)) return void showToast(`목업 실행 오류: ${message}`);
    autoFixedRef.current.add(cur.html);
    showToast(`🛠 목업 오류를 고치는 중: ${message}`);
    void generateMockup('', `화면을 띄우니 "${message}" 오류가 났어. 같은 화면을 오류 없이 다시 만들어줘.`, true);
  };
  const mockupErrorRef = useRef(onMockupError);
  mockupErrorRef.current = onMockupError;
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'dodami-mockup-error') mockupErrorRef.current(String(e.data.message ?? ''));
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const topicFromCommand = (cmd: string) =>
    cmd.replace(/(목업|시안)\s*(좀)?\s*(만들어|그려|보여)\s*(줘|주세요|줄래)?\.?/g, '').replace(/\s+/g, ' ').trim() || suggests.at(-1)?.topic || '회의에서 이야기한 화면';

  // ───────── 회의방: 채팅과 화면 공유 ─────────
  const roomRef = useRef<{ id: string; key?: string } | undefined>(guest ? { id: guest.roomId } : undefined);
  const [invite, setInvite] = useState<{ urls: string[]; shared: boolean } | null>(null);
  const [people, setPeople] = useState<string[]>(guest?.room.people ?? []);
  const [roomOnline, setRoomOnline] = useState(false);
  const [chatText, setChatText] = useState('');
  const lastChatRef = useRef(0);
  const hostOnline = people.some((p) => p.endsWith('(진행자)'));

  /** 채팅 한 줄을 회의방에 보낸다. 진행자 화면이 받아 발언으로 넣고, 도담이 호출이면 처리한다. */
  const say = (text: string) => {
    const r = roomRef.current;
    if (!r) return showToast('회의방에 아직 연결되지 않았습니다.');
    sendChat(r.id, myName, text).catch((e) => showToast(`채팅을 보내지 못했습니다: ${fmtErr(e)}`));
  };
  const submitChat = () => {
    const t = chatText.trim();
    if (!t) return;
    setChatText('');
    say(t);
  };

  const copyInvite = async () => {
    if (!invite) return;
    const url = invite.urls.at(-1)!;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`초대 링크를 복사했습니다: ${url}${invite.shared ? '' : ' (같은 컴퓨터에서만 열립니다)'}`);
    } catch {
      window.prompt('초대 링크', url);
    }
  };

  // 참여자 화면: 진행자가 올린 회의 상태를 그대로 그린다.
  const applyLive = (live: RoomLive) => {
    if (live.transcript) {
      transcriptRef.current = live.transcript;
      setTranscript(live.transcript);
    }
    if (live.nodes || live.edges) {
      const f = restoreFlow({ nodes: live.nodes ?? snapNodes(), edges: live.edges ?? snapEdges() } as SessionSnapshot);
      setNodes(f.nodes);
      setEdges(f.edges);
    }
    if ('direction' in live) setDirection(live.direction ?? null);
    if (live.suggests) setSuggests(live.suggests);
    if ('conclusion' in live) setFinalSummary(live.conclusion);
    if (live.mockups) {
      const grew = live.mockups.length > mockupsRef.current.length;
      setMockups(live.mockups);
      if (grew) {
        setMockIdx(live.mockups.length - 1);
        setMockOpen(true);
      }
    }
    if ('mockGen' in live) {
      setMockGen(live.mockGen ?? null);
      if (live.mockGen) setMockOpen(true);
    }
    if (typeof live.busy === 'boolean') setBusy(live.busy);
  };

  const onRoomEvent = (ev: RoomEvent) => {
    if (ev.t === 'people') setPeople(ev.people);
    else if (ev.t === 'closed') showToast('진행자가 회의방을 닫았습니다.');
    else if (ev.t === 'hello') {
      setPeople(ev.room.people);
      // 다시 붙을 때 이미 받은 채팅을 또 발언으로 넣지 않는다.
      lastChatRef.current = Math.max(lastChatRef.current, ...ev.room.chat.map((c) => c.id));
      if (guest) applyLive(ev.room.live);
    } else if (ev.t === 'live') {
      if (guest) applyLive(ev.live);
    } else if (ev.t === 'chat' && !guest && ev.msg.id > lastChatRef.current) {
      lastChatRef.current = ev.msg.id;
      latest.current.onChat(ev.msg);
    }
  };
  const roomEventRef = useRef(onRoomEvent);
  roomEventRef.current = onRoomEvent;

  // 진행자는 회의방을 열고, 참여자는 받은 방에 붙는다.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    const listen = (id: string, who: { name?: string; key?: string }) =>
      listenRoom(id, who, (ev) => roomEventRef.current(ev), setRoomOnline);
    if (guest) stop = listen(guest.roomId, { name: myName });
    else
      openRoom(meeting, myName)
        .then((r) => {
          if (cancelled) return;
          roomRef.current = { id: r.roomId, key: r.hostKey };
          setInvite({ urls: r.urls, shared: r.shared });
          stop = listen(r.roomId, { key: r.hostKey });
        })
        .catch((e) => showToast(`회의방을 열지 못했습니다: ${fmtErr(e)}`));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  // 진행자: 회의 상태가 바뀌면 잠시 모았다가 참여자에게 올린다. 목업 HTML 은 바뀔 때만 보낸다.
  const sentMockupsRef = useRef<unknown>(undefined);
  useEffect(() => {
    const r = roomRef.current;
    if (guest || !r?.key) return;
    const t = window.setTimeout(() => {
      const live: RoomLive = {
        transcript: transcriptRef.current,
        nodes: snapNodes(),
        edges: snapEdges(),
        direction,
        suggests,
        conclusion: finalSummary,
        mockGen,
        busy,
      };
      if (sentMockupsRef.current !== mockups) {
        live.mockups = mockups;
        sentMockupsRef.current = mockups;
      }
      pushLive(r.id, r.key!, live).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [invite, transcript, nodes, edges, direction, suggests, finalSummary, mockups, mockGen, busy, people.length]);

  // ───────── 호출 명령 ─────────
  const handleWake = (w: WakeCall) => {
    showToast(`🌿 도담이 호출: ${w.command || '(바로 반영)'}`);
    switch (w.kind) {
      case 'check':
        return void openCheck();
      case 'conclude':
        return openConclusion();
      case 'mockup':
        return void generateMockup(topicFromCommand(w.command), w.command, false);
      case 'mockup_revise':
        return void generateMockup('', w.command, true);
      default:
        return void runUpdate('wake', w.command || '지금까지 발언을 바로 반영해줘');
    }
  };

  const onFinal = (text: string, sp?: string, voice?: string, meta?: SpeechMeta) => {
    noteVoice(voice);
    const seg: Segment = {
      id: ++segIdRef.current,
      ts: meta?.startMs !== undefined && input.kind === 'mic' ? meta.startMs : Date.now() - startedAt,
      text,
      // 이름을 정하는 차례: 회의 중에 사람이 직접 연결한 것 > 사전 등록으로 서버가 찾은 이름 > 화자 번호
      speaker: (voice ? voiceMapRef.current[voice] : undefined) || sp || voice || speakerRef.current,
      ...(voice ? { voice } : {}),
      ...(meta?.sttId !== undefined ? { sttId: meta.sttId } : {}),
    };
    transcriptRef.current = [...transcriptRef.current, seg];
    setTranscript(transcriptRef.current);
    const wake = detectWake(text, settings.wakeNames, mockupsRef.current.length > 0);
    if (wake) {
      wakeSegIds.current.add(seg.id);
      handleWake(wake);
    } else if (input.kind === 'sim' && unsentSegments().length >= 2) {
      // AI 가상 회의는 발언이 길고 빨리 쌓이므로 30초를 기다리지 않고 두 발언마다 바로 그린다.
      void runUpdate('auto');
    }
  };

  const submitTyped = () => {
    const t = cmdText.trim();
    setCmdText('');
    if (guest) return void runUpdate('button', t || undefined);
    if (!t) return void runUpdate('button');
    const w = detectWake(`도담아 ${t}`, ['도담아'], mockupsRef.current.length > 0)!;
    handleWake(w);
  };

  // ───────── 진행자 편집 ─────────
  const editNode = editing ? nodes.find((n) => n.id === editing) : undefined;
  const selected = nodes.filter((n) => n.selected);

  const recordEdit = (s: string) => editsRef.current.push(s);

  const mergeSelected = () => {
    if (selected.length < 2) return;
    const [keep, ...rest] = [...selected].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const restIds = new Set(rest.map((n) => n.id));
    const extra = rest.map((n) => n.data.label).join(' / ');
    updateNodeData(keep.id, { detail: [keep.data.detail, extra].filter(Boolean).join(' · ').slice(0, 120), byHost: true });
    setEdgesBoth((prev) => {
      const seen = new Set<string>();
      return prev
        .map((e) => ({ ...e, source: restIds.has(e.source) ? keep.id : e.source, target: restIds.has(e.target) ? keep.id : e.target }))
        .filter((e) => e.source !== e.target)
        .map((e) => ({ ...e, id: `${e.data?.tree ? 't' : 'r'}-${e.source}-${e.target}` }))
        .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
    });
    setNodesBoth((prev) => prev.filter((n) => !restIds.has(n.id)).map((n) => (n.data.parent && restIds.has(n.data.parent) ? { ...n, data: { ...n.data, parent: keep.id } } : n)));
    recordEdit(`노드 ${rest.map((n) => `${n.id}("${n.data.label}")`).join(', ')} 를 ${keep.id}("${keep.data.label}") 로 합침`);
  };

  const deleteSelected = () => {
    if (!selected.length) return;
    recordEdit(`노드 ${selected.map((n) => `${n.id}("${n.data.label}")`).join(', ')} 삭제함 — 잘못 이해한 내용`);
    removeNodes(selected.map((n) => n.id));
  };

  const doRelayout = () => {
    const next = relayout(nodesRef.current, edgesRef.current);
    setNodesBoth(() => next);
    window.setTimeout(() => rf.fitView({ duration: 500, padding: 0.15 }), 50);
  };

  // ───────── 저장 ─────────
  const graphPng = async () => {
    const el = document.querySelector<HTMLElement>('.react-flow__viewport');
    if (!el || !nodesRef.current.length) return undefined;
    const w = 1920;
    const h = 1080;
    const vp = getViewportForBounds(getNodesBounds(nodesRef.current), w, h, 0.2, 2, 0.08);
    try {
      return await toPng(el, {
        backgroundColor: '#f8fafc',
        width: w,
        height: h,
        style: { width: `${w}px`, height: `${h}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
      });
    } catch {
      return undefined;
    }
  };

  function snapNodes(): SessionSnapshot['nodes'] {
    return nodesRef.current.map((n) => ({
      id: n.id,
      kind: n.data.kind,
      label: n.data.label,
      detail: n.data.detail,
      parent: n.data.parent,
      sourceSegIds: n.data.sourceSegIds,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    }));
  }
  function snapEdges(): SessionSnapshot['edges'] {
    return edgesRef.current.map((e) => ({ from: e.source, to: e.target, label: typeof e.label === 'string' ? e.label : undefined, tree: !!(e.data as any)?.tree }));
  }

  const save = async (summary?: ConclusionSummary) => {
    if (guest) return showToast('저장은 진행자 화면에서 합니다.');
    const conclusion = summary ?? finalSummary;
    const session: SessionSnapshot = {
      version: 1,
      meeting,
      startedAt: saveKeyAt,
      savedAt: Date.now(),
      branch: project?.branch,
      transcript: transcriptRef.current,
      nodes: snapNodes(),
      edges: snapEdges(),
      mockups,
      decisionsLog: conclLog,
      conclusion,
      direction: direction ?? undefined,
      suggests,
    };
    const req: SaveRequest = {
      project,
      session,
      meeting,
      startedAt: saveKeyAt,
      transcript: transcriptRef.current,
      graph: {
        nodes: compactGraph(),
        edges: edgesRef.current.map((e) => ({ from: e.source, to: e.target, label: typeof e.label === 'string' ? e.label : undefined })),
      },
      png: await graphPng(),
      conclusion,
      decisionsLog: conclLog,
      mockups,
    };
    try {
      const r = await postJson<{ dir: string }>('/api/save', req);
      showToast(`💾 저장했습니다: ${r.dir}`);
    } catch (e) {
      showToast(`저장 실패: ${fmtErr(e)}`);
    }
  };

  // ───────── 최신 함수 보관 (타이머·음성 콜백용) ─────────
  const onChat = (msg: RoomChat) => onFinal(msg.text, msg.name);
  const latest = useRef({ runUpdate, onFinal, handleAiError, onChat, reviseSegment, runRefine });
  latest.current = { runUpdate, onFinal, handleAiError, onChat, reviseSegment, runRefine };

  // 음성 입력 시작
  useEffect(() => {
    if (input.kind === 'chat' || input.kind === 'guest') return;
    const cb = {
      onInterim: (t: string, sp?: string, voice?: string) => setInterim(t ? { text: t, speaker: sp ?? nameOf(voice) } : null),
      onFinal: (t: string, sp?: string, voice?: string, meta?: SpeechMeta) => latest.current.onFinal(t, sp, voice, meta),
      onRevise: (sttId: number, patch: { voice?: string; text?: string }) => latest.current.reviseSegment(sttId, patch),
      onState: (s: 'running' | 'paused' | 'stopped', msg?: string) => {
        setSourceState(s);
        // 가상 회의나 음성 파일 스트리밍이 끝나면 남은 발언까지 보정·도식에 반영한다.
        if (s === 'stopped' && (input.kind === 'sim' || input.kind === 'audio')) {
          if (input.kind === 'audio') void latest.current.runRefine();
          window.setTimeout(() => void latest.current.runUpdate('auto'), 600);
        }
        if (msg) showToast(msg);
      },
      onError: (err: ApiError) => latest.current.handleAiError(err),
    };
    let src: SpeechSource;
    try {
      src =
        input.kind === 'mic'
          ? input.engine === 'whisper'
            ? new WhisperSource(cb)
            : input.engine === 'local'
              ? new SttSource(cb, { meetingId: String(startedAt), meeting, enrolled: input.enrolled, onMetrics: (m) => setSttMetrics(m) })
              : new MicSource(cb)
          : input.kind === 'audio'
            ? new AudioFileSttSource(cb, {
                meetingId: String(startedAt),
                meeting,
                audioId: input.audioId,
                durationSec: input.durationSec,
                speed: input.speed,
                audible: input.audible,
                enrolled: input.enrolled,
                onMetrics: (m) => setSttMetrics(m),
                onProgress: (i, n) => setReplayProgress({ i, n }),
              })
            : input.kind === 'sim'
              ? new SimSource({ preset: input.preset, aiMode: settings.aiMode, model: input.model, turns: input.turns, meeting }, cb, (i, n) => setReplayProgress({ i, n }))
              : input.kind === 'replay'
                ? new ReplaySource(parseScript(input.script), cb, input.speed, (i, n) => setReplayProgress({ i, n }))
                : undefined!;
    } catch (e) {
      showToast(fmtErr(e));
      return;
    }
    sourceRef.current = src;
    src.start();
    return () => src.stop();
  }, []);

  // 확정 발언 문맥 보정 타이머 (로컬 음성 처리 서버로 들을 때: 마이크 또는 음성 파일)
  useEffect(() => {
    if (!((input.kind === 'mic' && input.engine === 'local') || input.kind === 'audio')) return;
    const t = window.setInterval(() => void latest.current.runRefine(), 15000);
    return () => clearInterval(t);
  }, []);

  // 자동 갱신 타이머 + 경과 시간
  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (!guest && settings.autoUpdate && !authAlertRef.current && Date.now() - lastRunRef.current >= intervalRef.current * 1000) {
        lastRunRef.current = Date.now();
        void latest.current.runUpdate('auto');
      }
    }, 1000);
    return () => clearInterval(t);
  }, [settings.autoUpdate]);

  // 첫 갱신: 안건을 바로 깔아 둔다
  useEffect(() => {
    if (guest) return;
    const t = window.setTimeout(() => void latest.current.runUpdate('button', '회의 목표와 안건으로 시작 도식을 깔아줘'), 300);
    return () => clearTimeout(t);
  }, []);

  const nextAutoIn = settings.autoUpdate ? Math.max(0, Math.ceil(intervalSec - (now - lastRunRef.current) / 1000)) : null;
  const status = direction?.status ?? 'on_track';
  const checking = !!check?.loading;

  return (
    <>
    <AppShell
      variant="section"
      banner={
        banner ? (
          <Banner
            status="warning"
            container="section"
            title={banner}
            isDismissable
            onDismiss={() => setBanner(null)}
            endContent={
              authAlert ? (
                <Button
                  size="sm"
                  variant="primary"
                  label="다른 계정으로 로그인"
                  onClick={() => setAuthAlert((a) => (a ? { ...a, modalOpen: true } : a))}
                />
              ) : undefined
            }
          />
        ) : undefined
      }
      topNav={
        <MeetingTopNav
          busy={busy}
          checking={checking}
          autoUpdate={settings.autoUpdate}
          nextAutoIn={nextAutoIn}
          pausedLabel={authAlert && authAlert.kind !== 'switch' ? '다른 계정 로그인 대기' : undefined}
          aiLabel={
            settings.aiMode === 'agy'
              ? 'Gemini (agy)'
              : settings.aiMode === 'gemini'
                ? 'Gemini'
                : settings.aiMode === 'ollama'
                  ? '로컬 LLM'
                  : settings.aiMode === 'claude'
                    ? 'Claude'
                    : '모의 AI'
          }
          onAccount={
            (settings.aiMode === 'claude' ||
              settings.aiMode === 'agy' ||
              settings.aiMode === 'gemini' ||
              settings.aiMode === 'ollama') &&
            !guest
              ? () => setAuthAlert((a) => (a ? { ...a, modalOpen: true } : { kind: 'switch', modalOpen: true }))
              : undefined
          }
          onCheck={() => void openCheck()}
          onConclude={openConclusion}
          onSave={() => void save()}
          onExit={() => confirm('회의를 끝내고 처음 화면으로 갈까요? 저장하지 않은 내용은 사라집니다.') && onExit()}
        />
      }
    >
      <Layout
        header={
          <LayoutHeader hasDivider padding={4}>
            <GoalBar
              project={project}
              goal={meeting.goal}
              participants={meeting.participants}
              participantProfiles={meeting.participantProfiles}
              elapsed={fmtElapsed(now - startedAt)}
              score={direction?.score ?? 0}
              statusLabel={DIRECTION_LABEL[status]}
              statusTone={STATUS_TONE[status]}
              checking={checking}
              autoUpdate={settings.autoUpdate}
              onToggleAuto={(v) => onSettings({ ...settings, autoUpdate: v })}
            />
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <Layout
              header={
                check || concl || (direction && (status !== 'on_track' || direction.question)) ? (
                  <LayoutHeader padding={4} paddingBlockEnd={0}>
                    <VStack gap={2}>
                      {concl && (concl.loading || concl.error || (!concl.modalOpen && concl.data)) && (
                        <ConclusionInlineDock
                          loading={concl.loading}
                          autoResolving={concl.autoResolving}
                          error={concl.error}
                          data={concl.data}
                          onOpenPopup={() => setConcl((c) => (c ? { ...c, modalOpen: true } : c))}
                          onAutoResolve={() => void requestConclusion(undefined, { autoResolve: true })}
                          onRetry={() => void requestConclusion(concl.lastAnswers, { autoResolve: concl.autoResolving })}
                          onSave={concl.data?.done ? () => void save(concl.data!.done ? concl.data!.summary : undefined) : undefined}
                          onClose={() => setConcl(null)}
                        />
                      )}
                      {check ? (
                        <CheckInlineDock
                          loading={check.loading}
                          error={check.error}
                          result={check.result}
                          onAnswer={(q, a) => recordEdit(`방향 점검 질문 "${q}" 에 진행자 답: ${a}`)}
                          onRetry={() => void openCheck()}
                          onClose={() => setCheck(null)}
                        />
                      ) : direction && (status !== 'on_track' || direction.question) ? (
                        <DirectionStrip
                          tone={STATUS_TONE[status]}
                          label={status === 'on_track' ? '방향성 점검' : DIRECTION_LABEL[status]}
                          message={direction.message}
                          question={direction.question}
                          onOpen={() => void openCheck()}
                        />
                      ) : null}
                    </VStack>
                  </LayoutHeader>
                ) : undefined
              }
              content={
                <LayoutContent padding={0} isScrollable={false}>
                  <div className="m5-split">
                    {/* ───── 도식: 카드(안건별 칸반) / 그래프 ───── */}
                    <section className="m5-region m5-board" aria-label="회의 도식">
                      <Toolbar
                        label="회의 도식 도구"
                        startContent={
                          <HStack gap={2} vAlign="center">
                            <Heading level={3}>회의 도식</Heading>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {nodes.length}개
                            </Text>
                          </HStack>
                        }
                        endContent={
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            {view === 'graph' && (
                              <>
                                <Button size="sm" variant="ghost" label="정렬" tooltip="나무 구조로 전체를 다시 배치" onClick={doRelayout} />
                                <Button size="sm" variant="ghost" label="화면 맞춤" onClick={() => rf.fitView({ duration: 400, padding: 0.15 })} />
                                <ToggleButton
                                  size="sm"
                                  label="따라가기"
                                  tooltip="새 노드가 생기면 화면을 맞춤"
                                  isPressed={settings.followView}
                                  onPressedChange={(v) => onSettings({ ...settings, followView: v })}
                                >
                                  따라가기
                                </ToggleButton>
                                {selected.length >= 2 && <Button size="sm" label={`합치기 (${selected.length})`} onClick={mergeSelected} />}
                                {selected.length >= 1 && <Button size="sm" variant="destructive" label={`삭제 (${selected.length})`} onClick={deleteSelected} />}
                              </>
                            )}
                            <SegmentedControl value={view} onChange={(v) => setView(v as 'result' | 'cards' | 'graph')} label="도식 보기 방식" size="sm">
                              <SegmentedControlItem value="result" label="결과" />
                              <SegmentedControlItem value="cards" label="카드" />
                              <SegmentedControlItem value="graph" label="그래프" />
                            </SegmentedControl>
                          </HStack>
                        }
                      />
                      <div className="m5-board-body">
                        {view === 'result' && (
                          <ResultBoard
                            sheet={resultSheet}
                            activeItemId={evidence?.nodeId}
                            onSelectEvidence={showResultEvidence}
                            onExported={(name) => showToast(`결과 이미지를 저장했습니다: ${name}`)}
                            showHeader={false}
                          />
                        )}
                        {view === 'cards' && (
                          <KanbanBoard
                            nodes={nodes}
                            activeNodeId={evidence?.nodeId}
                            onEdit={setEditing}
                            onEvidence={showNodeEvidence}
                            busy={busy}
                          />
                        )}
                        {/* 그래프는 결과·카드 보기일 때도 화면 밖에 그려 둔다: 저장할 때 도식 PNG 를 만들기 위해 */}
                        <div className={`flow-wrap ${view !== 'graph' ? 'offscreen' : ''}`}>
                          <ReactFlow
                            nodes={nodes.map((n) => ({ ...n, data: { ...n.data, onEvidence: showNodeEvidenceById } }))}
                            edges={edges}
                            nodeTypes={nodeTypes}
                            onNodesChange={onNodesChange}
                            onEdgesChange={onEdgesChange}
                            onNodeDoubleClick={(_, n) => setEditing(n.id)}
                            onNodesDelete={(del) => recordEdit(`노드 ${del.map((n) => `${n.id}("${(n.data as any).label}")`).join(', ')} 삭제함 — 잘못 이해한 내용`)}
                            onEdgesDelete={(del) => del.forEach((e) => recordEdit(`연결 ${e.source}→${e.target} 삭제함`))}
                            onConnect={(c) => {
                              if (!c.source || !c.target) return;
                              setEdgesBoth((prev) => [...prev, { id: `r-${c.source}-${c.target}`, source: c.source!, target: c.target!, data: { tree: false }, className: 'rel-edge', style: REL_EDGE_STYLE, markerEnd: { type: MarkerType.ArrowClosed, color: '#94a3b8' } }]);
                              recordEdit(`${c.source} 와 ${c.target} 를 관련 있다고 연결함`);
                            }}
                            deleteKeyCode={view === 'graph' && !guest ? ['Delete', 'Backspace'] : null}
                            multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
                            minZoom={0.15}
                            maxZoom={2}
                            fitView
                            proOptions={{ hideAttribution: true }}
                          >
                            <Background gap={24} color="#e2e8f0" />
                            <Controls showInteractive={false} />
                            <MiniMap pannable zoomable nodeColor={(n) => KIND_COLOR[(n.data as any).kind as NodeKind] ?? '#94a3b8'} />
                            <Panel position="top-left">
                              <HStack gap={1} wrap="wrap">
                                {(Object.keys(KIND_COLOR) as NodeKind[]).map((k) => (
                                  <Token key={k} size="sm" color={KIND_COLOR_NAME[k]} label={KIND_LABEL[k]} />
                                ))}
                              </HStack>
                            </Panel>
                            {nodes.length === 0 && (
                              <Panel position="top-center" className="empty-hint">
                                {busy ? <LoadingStatus text="시작 도식을 그리는 중…" showMascot /> : '말이 쌓이면 여기에 도식이 자랍니다. 노드를 두 번 누르면 고칠 수 있어요.'}
                              </Panel>
                            )}
                          </ReactFlow>
                        </div>
                      </div>
                    </section>

                    {/* ───── 실시간 자막 ───── */}
                    <section className="m5-region m5-trans" aria-label="실시간 자막">
                      <Toolbar
                        label="실시간 자막"
                        dividers={['top']}
                        startContent={
                          <HStack gap={2} vAlign="center">
                            <Heading level={3}>실시간 자막</Heading>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {transcript.length}개 발언
                            </Text>
                          </HStack>
                        }
                        endContent={
                          evidence ? (
                            <HStack gap={1} vAlign="center" className="tl-ev-bar">
                              <Token size="sm" color="blue" label={`근거: ${evidence.label.slice(0, 18)}${evidence.label.length > 18 ? '…' : ''}`} />
                              {evidence.segIds.length > 1 && (
                                <>
                                  <Text type="supporting" color="secondary" hasTabularNumbers>
                                    {evidence.idx + 1}/{evidence.segIds.length}
                                  </Text>
                                  <Button size="sm" variant="ghost" icon={<Icon icon={ChevronLeftIcon} />} label="이전" onClick={() => stepEvidence(-1)} />
                                  <Button size="sm" variant="ghost" icon={<Icon icon={ChevronRightIcon} />} label="다음" onClick={() => stepEvidence(1)} />
                                </>
                              )}
                              <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="해제" onClick={() => setEvidence(null)} />
                            </HStack>
                          ) : undefined
                        }
                      />
                      <TranscriptList
                        transcript={transcript}
                        interim={interim}
                        fallbackSpeaker={speaker}
                        participants={meeting.participants}
                        wakeIds={wakeSegIds.current}
                        lastSentId={lastSentRef.current}
                        highlightIds={evidence?.segIds}
                        focusSegId={evidence ? evidence.segIds[evidence.idx] : undefined}
                        focusTick={evidence?.tick}
                        emptyText={typing ? '아래 채팅창에 이야기를 적어 주세요. "도담아, …"로 부르면 바로 반영합니다.' : sourceState === 'running' ? '듣고 있어요…' : '음성 입력이 멈춰 있습니다.'}
                      />
                    </section>
                  </div>
                </LayoutContent>
              }
              footer={
                <LayoutFooter hasDivider padding={3}>
                  <VStack gap={2}>
                    <SuggestRow suggests={suggests} onMake={(topic) => void generateMockup(topic, undefined, false)} />
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <HStack gap={1} vAlign="center" wrap="wrap">
                        <StatusDot variant={roomOnline ? 'success' : 'neutral'} label={roomOnline ? '회의방 연결됨' : '회의방 연결 안 됨'} />
                        {people.map((p) => (
                          <Token key={p} size="sm" label={p} color={p === myName || p === `${myName} (진행자)` ? 'blue' : 'default'} />
                        ))}
                      </HStack>
                      <div className="m5-cmd">
                        <TextInput
                          label="채팅"
                          isLabelHidden
                          startIcon={<Icon icon={ChatBubbleLeftRightIcon} />}
                          value={chatText}
                          onChange={setChatText}
                          onEnter={submitChat}
                          placeholder={`${myName}(으)로 채팅 · "도담아, …"로 부르면 바로 반영`}
                          width="100%"
                        />
                      </div>
                      <Button label="보내기" onClick={submitChat} isDisabled={!roomRef.current} />
                      {invite && <Button icon={<Icon icon={LinkIcon} />} label="초대 링크" tooltip={invite.shared ? '다른 컴퓨터에서도 열립니다' : '같은 컴퓨터에서만 열립니다 (DODAMI_SHARE=1 로 켜면 사내망 공유)'} onClick={copyInvite} />}
                      {guest && !hostOnline && <Text type="supporting" color="secondary">진행자 화면이 닫혀 있어 도담이가 반영하지 않습니다</Text>}
                    </HStack>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      {typing ? null : sourceState === 'running' ? (
                        <Button
                          icon={<Icon icon={PauseIcon} />}
                          label={input.kind === 'mic' ? '듣는 중' : input.kind === 'audio' ? '음성 스트리밍 중' : input.kind === 'sim' ? 'AI 대화 중' : '재생 중'}
                          tooltip="일시 정지"
                          onClick={() => sourceRef.current?.pause()}
                        />
                      ) : (
                        <Button
                          icon={<Icon icon={PlayIcon} />}
                          label={input.kind === 'mic' ? '듣기 시작' : input.kind === 'audio' ? '음성 재개' : input.kind === 'sim' ? 'AI 대화 재개' : '재생'}
                          onClick={() => sourceRef.current?.start()}
                        />
                      )}
                      {sourceState === 'running' && <StatusDot variant="error" label="입력 중" isPulsing />}
                      {input.kind !== 'mic' && replayProgress && (
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {input.kind === 'audio'
                            ? `${fmtElapsed(replayProgress.i * 1000)} / ${fmtElapsed(replayProgress.n * 1000)}`
                            : `${replayProgress.i}/${replayProgress.n}`}
                        </Text>
                      )}
                      {(input.kind === 'mic' || input.kind === 'audio') && sourceState === 'running' && (
                        <Text type="supporting" color="secondary">
                          {input.kind === 'audio' ? `${input.name} (${input.speed}배속)` : '녹음·전송 중'}
                          {sttMetrics?.latencyMsMedian != null ? ` · 자막 지연 ${(sttMetrics.latencyMsMedian / 1000).toFixed(1)}초` : ''}
                          {sttMetrics?.gpu ? ` · GPU ${sttMetrics.gpu.usedMiB}/${sttMetrics.gpu.totalMiB}MiB` : ''}
                          {refineNote ? ` · ${refineNote}` : ''}
                        </Text>
                      )}
                      {speakerSplit && voices.length === 0 && (
                        <Text type="supporting" color="secondary">
                          목소리를 구분하면 화자 번호가 여기 나옵니다
                        </Text>
                      )}
                      {speakerSplit &&
                        voices.map((v) => (
                          <Selector
                            key={v}
                            label={v}
                            size="sm"
                            width={150}
                            placeholder={`${v} = ?`}
                            value={voiceMap[v] ?? null}
                            onChange={(name) => assignVoice(v, name ?? '')}
                            options={[{ value: '', label: `${v} (이름 없음)` }, ...meeting.participants.map((p) => ({ value: p, label: `${v} = ${p}` }))]}
                            isLabelHidden
                          />
                        ))}
                      {meeting.participants.length > 0 && input.kind === 'mic' && !speakerSplit && (
                        <HStack gap={1} vAlign="center">
                          {meeting.participants.map((p) => (
                            <ToggleButton key={p} size="sm" label={p} isPressed={speaker === p} onPressedChange={() => setSpeaker(speaker === p ? undefined : p)}>
                              {p}
                            </ToggleButton>
                          ))}
                        </HStack>
                      )}
                      <div className="m5-cmd">
                        <TextInput
                          label="도담이에게 지시"
                          isLabelHidden
                          startIcon={<Icon icon={SparklesIcon} />}
                          value={cmdText}
                          onChange={setCmdText}
                          onEnter={submitTyped}
                          placeholder="도담이에게 지시 (비우면 지금 바로 반영)"
                          width="100%"
                        />
                      </div>
                      <Button variant="primary" icon={<Icon icon={BoltIcon} />} label="도담이 호출" onClick={submitTyped} />
                      {!mockOpen && mockups.length > 0 && (
                        <Button icon={<Icon icon={PaintBrushIcon} />} label={`목업 ${mockups.length}개 펼치기`} onClick={() => setMockOpen(true)} />
                      )}
                    </HStack>
                  </VStack>
                </LayoutFooter>
              }
            />
          </LayoutContent>
        }
        end={
          mockOpen ? (
            <LayoutPanel width={mockPanel.width} hasDivider padding={0} isScrollable={false} label="목업">
              <PanelResizer ratio={mockPanel.ratio} onRatio={mockPanel.setRatio} onReset={mockPanel.reset} />
              <MockupSheet
                mockups={mockups}
                index={mockIdx}
                onIndex={setMockIdx}
                gen={mockGen}
                onRevise={(t) => void generateMockup('', t, true)}
                onClose={() => setMockOpen(false)}
              />
            </LayoutPanel>
          ) : undefined
        }
      />
    </AppShell>


      {/* ───── 모달 ───── */}
      {authAlert?.modalOpen && (
        <RateLimitModal
          provider={cliProvider}
          kind={authAlert.kind}
          message={authAlert.message}
          onResumed={(email) => void resumeAfterAccountSwitch(email)}
          onClose={() =>
            setAuthAlert((a) => (a && a.kind !== 'switch' ? { ...a, modalOpen: false } : null))
          }
        />
      )}
      {concl && !concl.loading && concl.data && concl.modalOpen && (
        <ConclusionModal
          data={concl.data}
          log={conclLog}
          autoResolved={concl.autoResolved}
          onSubmit={(answers) => void requestConclusion(answers)}
          onAutoResolve={() => void requestConclusion(undefined, { autoResolve: true })}
          onSave={(s) => void save(s)}
          onClose={() => setConcl((c) => (c ? { ...c, modalOpen: false } : null))}
        />
      )}
      {editNode && (
        <NodeEditModal
          initial={editNode.data}
          onClose={() => setEditing(null)}
          onDelete={() => {
            recordEdit(`노드 ${editNode.id}("${editNode.data.label}") 삭제함 — 잘못 이해한 내용`);
            removeNodes([editNode.id]);
            setEditing(null);
          }}
          onSave={(v) => {
            const d = editNode.data;
            const changes: string[] = [];
            if (v.label !== d.label) changes.push(`내용 "${d.label}" → "${v.label}"`);
            if ((v.detail ?? '') !== (d.detail ?? '')) changes.push(`설명 → "${v.detail ?? ''}"`);
            if (v.kind !== d.kind) changes.push(`종류 ${d.kind} → ${v.kind}`);
            if (changes.length) {
              recordEdit(`노드 ${editNode.id} 고침: ${changes.join(', ')}`);
              updateNodeData(editNode.id, { ...v, byHost: true });
            }
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
