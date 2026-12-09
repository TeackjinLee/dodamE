// 주제 비종속(Topic-agnostic) '회의 결과 한 장' 범용 블록 모델.
// 여행·개발·쇼핑몰·운영 등 어떤 회의 주제든 공통 블록(flow · agendas · decisions · metrics · actions · open)을
// 회의 데이터(목표·안건·노드·결론·자막)에 맞게 동적으로 조합해 그린다.

import type { ConclusionSummary, MeetingInfo, Segment } from '../../shared/types';
import type { MeetingFlowNode } from '../components/MeetingNode';
import { findEvidenceSegments } from './evidence';

export type SlotStatus = 'empty' | 'proposed' | 'confirmed';

export interface FlowStepItem {
  id: string;
  label: string;
  value?: string;       // 예: '3박', '1차 (12/23)', '1단계'
  status: SlotStatus;
  tags: string[];
  sourceSegIds: number[];
  updatedAt?: number;
}

export interface AgendaOutcomeItem {
  id: string;
  title: string;
  status: SlotStatus;
  highlights: {
    id: string;
    label: string;
    detail?: string;
    kind: 'decision' | 'claim' | 'question' | 'action';
    sourceSegIds: number[];
    updatedAt?: number;
  }[];
  sourceSegIds: number[];
  updatedAt?: number;
}

export interface MetricResultItem {
  id: string;
  label: string;
  valueText: string;    // 예: '120만 원', '최근 20건 · 90일', '3~4개'
  numeric?: number;     // 비례 막대 표시용(선택, 동종 단위 비교가 가능할 때)
  detail?: string;
  status: SlotStatus;
  sourceSegIds: number[];
  updatedAt?: number;
}

export interface ActionResultItem {
  id: string;
  owner?: string;
  task: string;
  due?: string;
  status: SlotStatus;
  sourceSegIds: number[];
  updatedAt?: number;
}

export interface OpenResultItem {
  id: string;
  label: string;
  detail?: string;
  sourceSegIds: number[];
  updatedAt?: number;
}

export type ResultBlock =
  | {
      id: string;
      kind: 'flow';
      title: string;
      subtitle?: string;
      status: SlotStatus;
      fullWidth: true;
      items: FlowStepItem[];
      sourceSegIds: number[];
      updatedAt?: number;
    }
  | {
      id: string;
      kind: 'agendas';
      title: string;
      status: SlotStatus;
      fullWidth: true;
      items: AgendaOutcomeItem[];
      sourceSegIds: number[];
      updatedAt?: number;
    }
  | {
      id: string;
      kind: 'metrics';
      title: string;
      status: SlotStatus;
      fullWidth?: boolean;
      headline?: { value: string; note?: string };
      showBars?: boolean;
      items: MetricResultItem[];
      sourceSegIds: number[];
      updatedAt?: number;
    }
  | {
      id: string;
      kind: 'actions';
      title: string;
      status: SlotStatus;
      fullWidth?: boolean;
      emptyLabel?: string;
      items: ActionResultItem[];
      sourceSegIds: number[];
      updatedAt?: number;
    }
  | {
      id: string;
      kind: 'open';
      title: string;
      status: SlotStatus;
      fullWidth?: boolean;
      items: OpenResultItem[];
      sourceSegIds: number[];
      updatedAt?: number;
    };

export interface ResultSheet {
  title: string;
  overallStatus: 'empty' | 'in_progress' | 'completed';
  blocks: ResultBlock[];
}

// ───────── 헬퍼 ─────────
function nodeSegIds(node: MeetingFlowNode, transcript: Segment[]): number[] {
  if (node.data.sourceSegIds?.length) return node.data.sourceSegIds;
  const m = findEvidenceSegments(node, transcript);
  return m ? m.segIds : [];
}

function textSegIds(label: string, detail: string | undefined, transcript: Segment[]): number[] {
  if (!transcript.length || !label.trim()) return [];
  const synthetic = {
    id: '_synthetic',
    position: { x: 0, y: 0 },
    data: { kind: 'decision' as const, label, detail },
  } as MeetingFlowNode;
  const m = findEvidenceSegments(synthetic, transcript);
  return m ? m.segIds : [];
}

function findOwner(text: string, participants: string[]): string | undefined {
  for (const p of participants) {
    if (p && text.includes(p)) return p;
  }
  const m = text.match(/담당\s*[:：]?\s*([가-힣a-zA-Z0-9]{2,10})/);
  return m?.[1];
}

function findDue(text: string): string | undefined {
  return text.match(
    /(다음\s*주\s*[월화수목금토일]요일(?:까지)?|이번\s*주\s*[월화수목금토일]요일(?:까지)?|이번\s*주\s*안(?:에)?|내일(?:까지)?|오늘(?:까지)?|\d{1,2}\/\d{1,2}(?:까지)?|\d{1,2}월\s*(?:초|중순|말|\d{1,2}일)(?:까지)?|출발\s*\d+\s*주\s*전(?:까지)?)/,
  )?.[1]?.replace(/에$/, '');
}

const NUMBER_UNIT_RE = /(?:약\s*)?\d+(?:[.,]\d+)?(?:\s*[~·-]\s*\d+(?:[.,]\d+)?)?\s*(?:억|만\s*원|만원|천\s*원|원|유로|달러|%|건|개|명|박|일|주|개월|시간|분|점|배)/g;

/** 노드에서 눈에 띄는 수치 표현(예산·기간·건수·지표 개수 등)을 추출한다. */
function extractMetricFromNode(node: MeetingFlowNode, transcript: Segment[]): MetricResultItem | undefined {
  const full = `${node.data.label} ${node.data.detail ?? ''}`;
  const matches = full.match(NUMBER_UNIT_RE);
  if (!matches?.length) return undefined;
  const valueText = matches.slice(0, 2).join(' · ');
  const wonMatch = full.match(/(\d+(?:[.,]\d+)?)\s*만\s*원/);
  return {
    id: `metric-${node.id}`,
    label: node.data.label,
    valueText,
    numeric: wonMatch ? Number(wonMatch[1].replace(/,/g, '')) : undefined,
    detail: node.data.detail,
    status: node.data.kind === 'decision' ? 'confirmed' : 'proposed',
    sourceSegIds: nodeSegIds(node, transcript),
    updatedAt: node.data.flash,
  };
}

/**
 * 주제와 무관하게, 노드 안에 명확한 순서·흐름("A → B → C" 또는 "X 3박·Y 2박·Z 2박")이
 * 있을 때만 flow 블록을 자동 추출한다. 특정 도메인 키워드를 하드코딩하지 않는다.
 */
function extractFlowBlock(nodes: MeetingFlowNode[], transcript: Segment[]): Extract<ResultBlock, { kind: 'flow' }> | undefined {
  const candidates = nodes
    .filter((n) => n.data.kind === 'decision' || n.data.kind === 'claim')
    .sort((a, b) => Number(b.data.kind === 'decision') - Number(a.data.kind === 'decision'));

  for (const n of candidates) {
    const label = n.data.label.trim();
    let parts: string[] = [];
    if (/(?:→|->)/.test(label)) {
      parts = label.split(/\s*(?:→|->)\s*/).map((s) => s.trim()).filter(Boolean);
    } else if (/·/.test(label)) {
      const split = label.split(/\s*·\s*/).map((s) => s.trim()).filter(Boolean);
      if (split.length >= 2 && split.length <= 5 && split.every((p) => /\d+\s*(?:박|단계|차|일|주)$/.test(p))) {
        parts = split;
      }
    }
    if (parts.length < 2 || parts.length > 5) continue;

    const segs = nodeSegIds(n, transcript);
    const st: SlotStatus = n.data.kind === 'decision' ? 'confirmed' : 'proposed';
    const items: FlowStepItem[] = parts.map((raw, i) => {
      const m = raw.match(/^(.+?)\s+(\d+(?:[~-]\d+)?\s*(?:박|단계|차|일|주))$/);
      return {
        id: `flow-${n.id}-${i}`,
        label: m ? m[1].trim() : raw,
        value: m ? m[2].trim() : undefined,
        status: st,
        tags: [],
        sourceSegIds: segs,
        updatedAt: n.data.flash,
      };
    });
    return {
      id: `blk-flow-${n.id}`,
      kind: 'flow',
      title: '핵심 흐름 · 단계',
      subtitle: n.data.detail,
      status: st,
      fullWidth: true,
      items,
      sourceSegIds: segs,
      updatedAt: n.data.flash,
    };
  }
  return undefined;
}

/**
 * 실제 도담이 회의(어떤 주제든!)의 목표·안건·도식 노드·결론·자막을
 * 범용 ResultSheet(블록 조합)로 변환한다. 여행·개발·쇼핑몰 등 특정 주제를 하드코딩하지 않는다.
 */
export function buildResultSheetFromMeeting(
  meeting: MeetingInfo,
  nodes: MeetingFlowNode[],
  transcript: Segment[],
  conclusion?: ConclusionSummary,
): ResultSheet {
  const title = conclusion?.title || meeting.goal || '회의 결과';
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const allAgendas = nodes.filter((n) => n.data.kind === 'agenda');
  // 다른 안건의 부모 역할을 하는 최상위 목표 노드는 안건 카드에서 제외한다.
  const parentAgendaIds = new Set(allAgendas.map((n) => n.data.parent).filter((p): p is string => !!p));
  const agendaNodes = allAgendas
    .filter((n) => !/^목표/.test(n.data.label) && !(parentAgendaIds.has(n.id) && allAgendas.length > 1))
    .sort((a, b) => a.data.label.localeCompare(b.data.label, 'ko', { numeric: true }));
  const agendaIdSet = new Set(agendaNodes.map((n) => n.id));

  // 각 노드가 속한 최상위 안건 ID 찾기
  const rootAgendaOf = (n: MeetingFlowNode): string | undefined => {
    let p = n.data.parent;
    const seen = new Set<string>();
    while (p && !agendaIdSet.has(p) && !seen.has(p)) {
      seen.add(p);
      p = byId.get(p)?.data.parent;
    }
    return p && agendaIdSet.has(p) ? p : undefined;
  };

  // 1) 상단 히어로 블록: 안건별 핵심 결과 요약 (노드가 아직 없으면 입력된 meeting.agenda로 빈 뼈대 생성!)
  const agendaItems: AgendaOutcomeItem[] = [];
  if (agendaNodes.length > 0) {
    for (const ag of agendaNodes) {
      const children = nodes.filter((n) => n.data.kind !== 'agenda' && rootAgendaOf(n) === ag.id);
      const decisions = children.filter((n) => n.data.kind === 'decision');
      const claims = children.filter((n) => n.data.kind === 'claim');
      const questions = children.filter((n) => n.data.kind === 'question');
      const actions = children.filter((n) => n.data.kind === 'action');
      const picked =
        decisions.length >= 3
          ? decisions.slice(0, 4)
          : [...decisions, ...claims, ...actions, ...questions].slice(0, 4);

      const status: SlotStatus = decisions.length > 0 ? 'confirmed' : picked.length > 0 ? 'proposed' : 'empty';
      const segSet = new Set<number>();
      const highlights = picked.map((c) => {
        const ids = nodeSegIds(c, transcript);
        ids.forEach((id) => segSet.add(id));
        return {
          id: c.id,
          label: c.data.label,
          detail: c.data.detail,
          kind: (c.data.kind === 'evidence' ? 'claim' : c.data.kind) as 'decision' | 'claim' | 'question' | 'action',
          sourceSegIds: ids,
          updatedAt: c.data.flash,
        };
      });

      agendaItems.push({
        id: ag.id,
        title: ag.data.label.replace(/^\d+\.\s*/, '').replace(/^안건\s*\d*[.:]?\s*/, '') || ag.data.label,
        status,
        highlights,
        sourceSegIds: [...segSet],
        updatedAt: ag.data.flash,
      });
    }
  } else {
    const rawAgendas = meeting.agenda.length ? meeting.agenda : [meeting.goal || '핵심 논의'];
    rawAgendas.forEach((a, i) => {
      agendaItems.push({
        id: `agenda-slot-${i + 1}`,
        title: a,
        status: 'empty',
        highlights: [],
        sourceSegIds: [],
      });
    });
  }

  // 안건에 소속되지 않은 결정이 있으면 '주요 합의' 칸으로 묶는다.
  const orphanDecisions = nodes.filter((n) => n.data.kind === 'decision' && !rootAgendaOf(n));
  if (orphanDecisions.length > 0) {
    const segSet = new Set<number>();
    const highlights = orphanDecisions.slice(0, 4).map((c) => {
      const ids = nodeSegIds(c, transcript);
      ids.forEach((id) => segSet.add(id));
      return {
        id: c.id,
        label: c.data.label,
        detail: c.data.detail,
        kind: 'decision' as const,
        sourceSegIds: ids,
        updatedAt: c.data.flash,
      };
    });
    agendaItems.push({
      id: 'agenda-orphan',
      title: '주요 합의',
      status: 'confirmed',
      highlights,
      sourceSegIds: [...segSet],
    });
  }

  const blocks: ResultBlock[] = [];

  // 1-A) 순서·단계 흐름("A → B → C" 등)이 명시적으로 합의/제안된 경우 상단 flow 블록으로 자동 배치
  const flowBlock = extractFlowBlock(nodes, transcript);
  if (flowBlock) blocks.push(flowBlock);

  // 1-B) 안건별 핵심 정리 / 확정 결과 블록 (어떤 주제든 안건 구조 그대로 채워짐)
  const allAgendasConfirmed = agendaItems.length > 0 && agendaItems.every((a) => a.status === 'confirmed');
  const anyAgendaFilled = agendaItems.some((a) => a.status !== 'empty');
  blocks.push({
    id: 'blk-agendas',
    kind: 'agendas',
    title: conclusion ? '안건별 확정 결과' : '안건별 핵심 정리',
    status: allAgendasConfirmed || !!conclusion ? 'confirmed' : anyAgendaFilled ? 'proposed' : 'empty',
    fullWidth: true,
    items: agendaItems,
    sourceSegIds: [...new Set(agendaItems.flatMap((a) => a.sourceSegIds))],
  });

  // 2) 수치·기준 블록 (metrics): 실제 수치/예산/기간/건수가 나온 경우에만 표시 (없으면 빈 가짜 예산 박스를 만들지 않음!)
  const metricCandidates = nodes
    .filter((n) => n.data.kind === 'decision' || n.data.kind === 'evidence' || n.data.kind === 'claim')
    .map((n) => extractMetricFromNode(n, transcript))
    .filter((x): x is MetricResultItem => !!x);

  // 중복 라벨 제거 후 확정(decision) 우선 최대 5개
  const seenMetric = new Set<string>();
  const metrics = metricCandidates
    .sort((a, b) => Number(b.status === 'confirmed') - Number(a.status === 'confirmed'))
    .filter((m) => (seenMetric.has(m.label) ? false : (seenMetric.add(m.label), true)))
    .slice(0, 5);

  if (metrics.length > 0) {
    const totalCandidate = metrics.find((m) => m.numeric !== undefined && /총|합계|전체|1인\s*예산/.test(m.label));
    const listItems = totalCandidate && metrics.length >= 3 ? metrics.filter((m) => m.id !== totalCandidate.id) : metrics;
    const wonItems = listItems.filter((m) => m.numeric !== undefined);
    const hasComparableBars = wonItems.length >= 2 && wonItems.length === listItems.length;
    const confirmedMetrics = metrics.some((m) => m.status === 'confirmed');
    blocks.push({
      id: 'blk-metrics',
      kind: 'metrics',
      title: wonItems.length >= 2 ? '예산 · 주요 수치' : '주요 기준 · 수치',
      status: confirmedMetrics ? 'confirmed' : 'proposed',
      headline: totalCandidate ? { value: totalCandidate.valueText, note: totalCandidate.label } : undefined,
      showBars: hasComparableBars,
      items: listItems,
      sourceSegIds: [...new Set(metrics.flatMap((m) => m.sourceSegIds))],
    });
  }

  // 3) 담당 · 할 일 블록 (actions): conclusion.actions 우선, 없으면 action 노드 사용
  const actionItems: ActionResultItem[] = conclusion?.actions?.length
    ? conclusion.actions.map((a, i) => ({
        id: `c-act-${i}`,
        owner: a.owner || findOwner(a.task, meeting.participants),
        task: a.task,
        due: a.due || findDue(a.task),
        status: 'confirmed' as const,
        sourceSegIds: textSegIds(a.task, [a.owner, a.due].filter(Boolean).join(' '), transcript),
      }))
    : nodes
        .filter((n) => n.data.kind === 'action')
        .map((n) => {
          const full = `${n.data.label} ${n.data.detail ?? ''}`;
          return {
            id: n.id,
            owner: findOwner(full, meeting.participants),
            task: n.data.label,
            due: findDue(full),
            status: 'confirmed' as const,
            sourceSegIds: nodeSegIds(n, transcript),
            updatedAt: n.data.flash,
          };
        });

  blocks.push({
    id: 'blk-actions',
    kind: 'actions',
    title: '담당 · 할 일',
    status: actionItems.length > 0 ? 'confirmed' : 'empty',
    emptyLabel: '담당 미정',
    items: actionItems,
    sourceSegIds: [...new Set(actionItems.flatMap((a) => a.sourceSegIds))],
  });

  // 4) 논의 중 · 미결 질문 블록 (open): 아직 남아 있는 질문이 있으면 하단에 명확히 표시
  const openItems: OpenResultItem[] = conclusion
    ? conclusion.openIssues.map((txt, i) => ({
        id: `c-open-${i}`,
        label: txt,
        sourceSegIds: textSegIds(txt, undefined, transcript),
      }))
    : nodes
        .filter((n) => n.data.kind === 'question')
        .slice(0, 5)
        .map((n) => ({
          id: n.id,
          label: n.data.label,
          detail: n.data.detail,
          sourceSegIds: nodeSegIds(n, transcript),
          updatedAt: n.data.flash,
        }));

  if (openItems.length > 0 || metrics.length === 0) {
    blocks.push({
      id: 'blk-open',
      kind: 'open',
      title: '남은 쟁점 · 논의 중',
      status: openItems.length > 0 ? 'proposed' : 'empty',
      items: openItems,
      sourceSegIds: [...new Set(openItems.flatMap((o) => o.sourceSegIds))],
    });
  }

  const hasDecisions = nodes.some((n) => n.data.kind === 'decision') || !!conclusion?.decisions.length;
  const overallStatus: ResultSheet['overallStatus'] = conclusion
    ? 'completed'
    : nodes.length > 0 || hasDecisions
      ? 'in_progress'
      : 'empty';

  return { title, overallStatus, blocks };
}
