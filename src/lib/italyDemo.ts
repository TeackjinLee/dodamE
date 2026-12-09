// 인터랙티브 '결과 도식 프로토타입'(/result-demo.html)용 다중 주제 데모 데이터.
// 여행(이동 루트+예산+사전 예약)과 AI추천서비스(UI/UX+변수+담당)가
// 완전히 같은 범용 ResultSheet 블록 구조(flow · agendas · metrics · actions · open)로 렌더링됨을 보여 준다.

import type { Segment } from '../../shared/types';
import type { ActionResultItem, FlowStepItem, MetricResultItem, ResultBlock, ResultSheet, SlotStatus } from './resultState';

export interface DemoTopic {
  id: string;
  label: string;
  title: string;
  participants: string[];
  createSkeleton: () => ResultSheet;
  steps: { segment: Segment; caption: string }[];
  revisions: { label: string; segment: Segment }[];
  applyUtterance: (prev: ResultSheet, seg: Segment, tick: number) => ResultSheet;
}

const mergeIds = (prev: number[], id: number) => (prev.includes(id) ? prev : [...prev, id]);
const addTag = (tags: string[], t: string) => (tags.includes(t) ? tags : [...tags, t]);
const CONFIRM_RE = /확정|합의|그렇게\s*가|걸로\s*하|잡자|하자|맡고|예약하자|정하자|좋아|가죠/;

// ───────── 주제 1: 이탈리아 7박 9일 자유여행 (flow + metrics + actions) ─────────
function createItalySkeleton(): ResultSheet {
  return {
    title: '이탈리아 7박 9일 자유여행',
    overallStatus: 'empty',
    blocks: [
      {
        id: 'blk-route',
        kind: 'flow',
        title: '이동 루트',
        status: 'empty',
        fullWidth: true,
        items: [
          { id: 'stop-1', label: '', status: 'empty', tags: [], sourceSegIds: [] },
          { id: 'stop-2', label: '', status: 'empty', tags: [], sourceSegIds: [] },
          { id: 'stop-3', label: '', status: 'empty', tags: [], sourceSegIds: [] },
        ],
        sourceSegIds: [],
      },
      {
        id: 'blk-budget',
        kind: 'metrics',
        title: '1인 예산',
        status: 'empty',
        showBars: true,
        items: [],
        sourceSegIds: [],
      },
      {
        id: 'blk-res',
        kind: 'actions',
        title: '사전 예약',
        status: 'empty',
        emptyLabel: '담당 미정',
        items: [],
        sourceSegIds: [],
      },
    ],
  };
}

function applyItalyUtterance(prev: ResultSheet, seg: Segment, tick: number): ResultSheet {
  const text = seg.text;
  const confirmed = CONFIRM_RE.test(text);
  const CITIES = ['로마', '피렌체', '베네치아'];

  const blocks = prev.blocks.map((blk): ResultBlock => {
    // 1) 이동 루트(flow)
    if (blk.kind === 'flow') {
      const mentioned = CITIES.filter((c) => text.includes(c)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
      const nights = new Map<string, number>();
      for (const c of CITIES) {
        const corr = text.match(new RegExp(`${c}[^.,?!]*?\\d+\\s*박[^.,?!]*?아니라\\s*(\\d+)\\s*박`));
        if (corr) {
          nights.set(c, Number(corr[1]));
          continue;
        }
        const dir = text.match(new RegExp(`${c}\\s*(?:은|는)?\\s*(\\d+)\\s*박`));
        if (dir) nights.set(c, Number(dir[1]));
      }
      if (!mentioned.length && !nights.size) return blk;

      const items: FlowStepItem[] = blk.items.map((x) => ({ ...x, tags: [...x.tags], sourceSegIds: [...x.sourceSegIds] }));
      for (const city of mentioned) {
        let slot = items.find((s) => s.label === city) ?? items.find((s) => s.status === 'empty');
        if (!slot) {
          slot = { id: `stop-${items.length + 1}`, label: city, status: 'proposed', tags: [], sourceSegIds: [] };
          items.push(slot);
        }
        let touched = false;
        if (slot.label !== city) {
          slot.label = city;
          slot.status = confirmed ? 'confirmed' : 'proposed';
          touched = true;
        }
        const n = nights.get(city);
        if (n !== undefined && slot.value !== `${n}박`) {
          slot.value = `${n}박`;
          touched = true;
        }
        if (confirmed && slot.status !== 'confirmed') {
          slot.status = 'confirmed';
          touched = true;
        }
        if (city === '로마' && /로마\s*입국/.test(text)) {
          slot.tags = addTag(slot.tags, '로마 입국');
          touched = true;
        }
        if (city === '로마' && /테르미니.*10분/.test(text)) {
          slot.tags = addTag(slot.tags, '테르미니 도보 10분 내 숙소');
          touched = true;
        }
        if (city === '피렌체' && /우피치/.test(text)) {
          slot.tags = addTag(slot.tags, '우피치·두오모');
          touched = true;
        }
        if (city === '피렌체' && /와이너리/.test(text)) {
          slot.tags = addTag(slot.tags, '와이너리 투어');
          touched = true;
        }
        if (city === '베네치아' && /베네치아\s*출국/.test(text)) {
          slot.tags = addTag(slot.tags, '베네치아 출국');
          touched = true;
        }
        if (touched) {
          slot.sourceSegIds = mergeIds(slot.sourceSegIds, seg.id);
          slot.updatedAt = tick;
        }
      }
      const filled = items.filter((s) => s.label);
      const status: SlotStatus = filled.length && filled.every((s) => s.status === 'confirmed') ? 'confirmed' : filled.length ? 'proposed' : 'empty';
      const subtitle = /로마\s*입국/.test(text) && /베네치아\s*출국/.test(text) ? '로마 입국 · 베네치아 출국' : blk.subtitle;
      return { ...blk, status, subtitle, items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
    }

    // 2) 1인 예산(metrics)
    if (blk.kind === 'metrics') {
      const totalM = text.match(/(\d+)\s*만\s*원(?:으로|에)\s*잡/);
      const pats: [string, string, RegExp][] = [
        ['b-food', '식비·투어', /식비[·\s]*투어\s*(\d+)/],
        ['b-lodging', '숙소', /숙소\s*(\d+)/],
        ['b-ticket', '티켓', /티켓\s*(\d+)/],
        ['b-train', '기차', /기차\s*(\d+)/],
      ];
      const found: MetricResultItem[] = [];
      for (const [id, label, re] of pats) {
        const m = text.match(re);
        if (m) {
          found.push({
            id,
            label,
            valueText: `${m[1]}만 원`,
            numeric: Number(m[1]),
            status: confirmed ? 'confirmed' : 'proposed',
            sourceSegIds: [seg.id],
            updatedAt: tick,
          });
        }
      }
      if (!totalM && !found.length) return blk;
      const items = [...blk.items];
      for (const f of found) {
        const idx = items.findIndex((x) => x.id === f.id);
        if (idx >= 0) items[idx] = { ...f, sourceSegIds: mergeIds(items[idx].sourceSegIds, seg.id) };
        else items.push(f);
      }
      const total = totalM ? Number(totalM[1]) : items.reduce((s, x) => s + (x.numeric ?? 0), 0);
      return {
        ...blk,
        status: confirmed ? 'confirmed' : 'proposed',
        headline: { value: `약 ${total.toLocaleString()}만 원`, note: /항공\s*빼고/.test(text) ? '항공 제외' : blk.headline?.note },
        items,
        sourceSegIds: mergeIds(blk.sourceSegIds, seg.id),
        updatedAt: tick,
      };
    }

    // 3) 사전 예약(actions)
    if (blk.kind === 'actions') {
      const dueFrom = (sub: string) =>
        sub.match(/(다음\s*주\s*금요일(?:까지)?|이번\s*주\s*안(?:에)?)/)?.[1]?.replace(/에$/, '');
      const sliceAfter = (name: string) => {
        const i = text.indexOf(name);
        return i >= 0 ? text.slice(i) : text;
      };
      const clauseOf = (name: string) => {
        const sub = sliceAfter(name);
        const next = ['지훈', '서연', '민재'].filter((n) => n !== name).map((n) => sub.indexOf(n)).filter((i) => i > 0);
        return next.length ? sub.slice(0, Math.min(...next)) : sub;
      };
      const added: ActionResultItem[] = [];
      if (/지훈/.test(text) && /항공|숙소|기차/.test(text)) {
        added.push({ id: 'a-1', owner: '지훈', task: '항공·숙소·기차', due: dueFrom(clauseOf('지훈')) ?? dueFrom(sliceAfter('지훈')), status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick });
      }
      if (/서연/.test(text) && /티켓|입장권/.test(text)) {
        added.push({ id: 'a-2', owner: '서연', task: '바티칸·콜로세움·우피치 티켓', due: dueFrom(clauseOf('서연')) ?? dueFrom(sliceAfter('서연')), status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick });
      }
      if (/민재/.test(text) && /와이너리|식당/.test(text)) {
        added.push({ id: 'a-3', owner: '민재', task: '와이너리 투어·트라스테베레 식당', due: dueFrom(clauseOf('민재')) ?? dueFrom(sliceAfter('민재')), status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick });
      }
      if (!added.length) return blk;
      return { ...blk, status: 'confirmed', items: added, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
    }
    return blk;
  });

  const allDone = blocks.every((b) => b.status === 'confirmed');
  return { ...prev, overallStatus: allDone ? 'completed' : 'in_progress', blocks };
}

// ───────── 주제 2: AI추천서비스 고도화 (flow + metrics + actions — 같은 렌더러!) ─────────
function createAiRecSkeleton(): ResultSheet {
  return {
    title: 'AI추천서비스 UI/UX 및 기능 고도화',
    overallStatus: 'empty',
    blocks: [
      {
        id: 'blk-stages',
        kind: 'flow',
        title: '단계별 고도화 흐름',
        status: 'empty',
        fullWidth: true,
        items: [
          { id: 'st-1', label: '', status: 'empty', tags: [], sourceSegIds: [] },
          { id: 'st-2', label: '', status: 'empty', tags: [], sourceSegIds: [] },
          { id: 'st-3', label: '', status: 'empty', tags: [], sourceSegIds: [] },
        ],
        sourceSegIds: [],
      },
      {
        id: 'blk-criteria',
        kind: 'metrics',
        title: '핵심 기준 · 정책',
        status: 'empty',
        showBars: false,
        items: [],
        sourceSegIds: [],
      },
      {
        id: 'blk-owners',
        kind: 'actions',
        title: '담당 · 일정',
        status: 'empty',
        emptyLabel: '담당 미정',
        items: [],
        sourceSegIds: [],
      },
    ],
  };
}

function applyAiRecUtterance(prev: ResultSheet, seg: Segment, tick: number): ResultSheet {
  const text = seg.text;
  const confirmed = CONFIRM_RE.test(text);
  const blocks = prev.blocks.map((blk): ResultBlock => {
    if (blk.kind === 'flow') {
      if (/추천 입력.*성능 비교.*v2/.test(text)) {
        const items: FlowStepItem[] = [
          { id: 'st-1', label: '조건 입력 · 변수', value: confirmed ? '1단계' : undefined, status: confirmed ? 'confirmed' : 'proposed', tags: confirmed ? ['필수 변수 고정'] : [], sourceSegIds: [seg.id], updatedAt: tick },
          { id: 'st-2', label: '성능 비교 카드', value: confirmed ? '2단계' : undefined, status: confirmed ? 'confirmed' : 'proposed', tags: confirmed ? ['TB 정규화', '1−|LTR|'] : [], sourceSegIds: [seg.id], updatedAt: tick },
          { id: 'st-3', label: 'v2 설계 연결', value: confirmed ? '3단계' : undefined, status: confirmed ? 'confirmed' : 'proposed', tags: confirmed ? ['추천 ID 전달'] : [], sourceSegIds: [seg.id], updatedAt: tick },
        ];
        return { ...blk, status: confirmed ? 'confirmed' : 'proposed', items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
      }
      if (/1차|2차/.test(text) && /가중치|슬라이더|비교표/.test(text)) {
        const items = blk.items.map((x, idx) => ({
          ...x,
          value: idx === 0 ? '1차 · 12/16' : idx === 1 ? '1차 · 12/23' : '2차 · 1월 초',
          status: 'confirmed' as const,
          tags: idx === 0 ? ['저장 · ID 발급', '정규화 지표 저장'] : idx === 1 ? ['핵심 지표 3~4개', '인라인 만료 안내'] : ['가중치 슬라이더', '예상 건수 프리뷰'],
          sourceSegIds: mergeIds(x.sourceSegIds, seg.id),
          updatedAt: tick,
        }));
        return { ...blk, status: 'confirmed', subtitle: '1차(저장·비교표·v2 연결) → 2차(가중치·예상 건수)', items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
      }
      if (/핵심 지표.*5개.*아니라.*3~4개|핵심 지표.*5개/.test(text)) {
        const isFive = /5개로/.test(text) && !/아니라/.test(text);
        const items = blk.items.map((x) =>
          x.id === 'st-2'
            ? {
                ...x,
                tags: [isFive ? '핵심 지표 5개' : '핵심 지표 3~4개', '인라인 만료 안내'],
                sourceSegIds: mergeIds(x.sourceSegIds, seg.id),
                updatedAt: tick,
              }
            : x,
        );
        return { ...blk, items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
      }
    }
    if (blk.kind === 'metrics' && /보관|핵심 지표|90일|20건/.test(text)) {
      const isFive = /5개로/.test(text) && !/아니라/.test(text);
      const items: MetricResultItem[] = [
        { id: 'm-1', label: '기본 노출 지표', valueText: isFive ? '5개' : '3~4개', detail: 'TB 정규화 · 1−|LTR| 우선', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
        { id: 'm-2', label: '추천 보관 한도', valueText: '최근 20건', detail: '계정별 · 설정값화', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
        { id: 'm-3', label: '보관 기간', valueText: '90일', detail: '마지막 열람일 기준 갱신', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
      ];
      return { ...blk, status: 'confirmed', headline: { value: '1차 · 3개 정책 확정', note: '설정값으로 운영' }, items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
    }
    if (blk.kind === 'actions' && /지훈|민재|서연/.test(text) && /12\/|금요일|수요일/.test(text)) {
      const items: ActionResultItem[] = [
        { id: 'ar-1', owner: '지훈', task: '저장·ID 발급 및 지표 메타 API', due: '12/16까지', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
        { id: 'ar-2', owner: '민재', task: '비교표·카드·v2 연결 화면 구현', due: '12/23까지', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
        { id: 'ar-3', owner: '서연', task: '만료 인라인 안내 및 검수 시나리오', due: '이번 주 금요일까지', status: 'confirmed', sourceSegIds: [seg.id], updatedAt: tick },
      ];
      return { ...blk, status: 'confirmed', items, sourceSegIds: mergeIds(blk.sourceSegIds, seg.id), updatedAt: tick };
    }
    return blk;
  });
  const allDone = blocks.every((b) => b.status === 'confirmed');
  return { ...prev, overallStatus: allDone ? 'completed' : 'in_progress', blocks };
}

export const DEMO_TOPICS: DemoTopic[] = [
  {
    id: 'ai-recommend',
    label: 'AI추천서비스 고도화 (개발·UX)',
    title: 'AI추천서비스 UI/UX 및 기능 고도화',
    participants: ['서연', '민재', '지훈'],
    createSkeleton: createAiRecSkeleton,
    steps: [
      {
        segment: { id: 1, ts: 10_000, speaker: '서연', text: '추천 입력부터 성능 비교, v2 설계 연결까지 세 단계로 흐름을 잡아보는 건 어때요?' },
        caption: '후보 3단계와 점선 흐름(제안)이 나타납니다.',
      },
      {
        segment: { id: 2, ts: 36_000, speaker: '지훈', text: '좋아요. 1차는 저장·ID 발급과 비교표, v2 연결까지 확정하고 가중치 슬라이더랑 예상 건수는 2차 1월 초로 잡자.' },
        caption: '같은 자리에 1차·2차 단계가 확정(실선)으로 채워집니다.',
      },
      {
        segment: { id: 3, ts: 72_000, speaker: '지훈', text: '핵심 지표는 3~4개만 기본 노출하고, 추천 결과는 계정별 최근 20건, 마지막 열람일 기준 90일 보관으로 확정하자.' },
        caption: '핵심 기준 · 정책 블록이 같은 자리에 채워집니다.',
      },
      {
        segment: { id: 4, ts: 108_000, speaker: '서연', text: '지훈은 저장·ID 발급 API를 12/16까지, 민재는 비교표·v2 연결 화면을 12/23까지, 서연은 만료 안내 검수를 이번 주 금요일까지 맡자.' },
        caption: '담당 · 일정이 채워져 한 장의 회의 결과가 완성됩니다.',
      },
    ],
    revisions: [
      { label: '수정 시험 (지표 5개)', segment: { id: 5, ts: 130_000, speaker: '민재', text: '핵심 지표는 5개로 늘려서 확정하자.' } },
      { label: '수정 시험 (5개→3~4개)', segment: { id: 6, ts: 145_000, speaker: '서연', text: '모바일 폭 때문에 핵심 지표는 5개가 아니라 3~4개로 확정하자.' } },
    ],
    applyUtterance: applyAiRecUtterance,
  },
  {
    id: 'italy',
    label: '이탈리아 7박 9일 자유여행',
    title: '이탈리아 7박 9일 자유여행',
    participants: ['서연', '민재', '지훈'],
    createSkeleton: createItalySkeleton,
    steps: [
      {
        segment: { id: 1, ts: 12_000, speaker: '민재', text: '로마, 피렌체, 베네치아 순서로 가는 건 어때?' },
        caption: '후보 도시 세 개와 점선 루트(제안)가 나타납니다.',
      },
      {
        segment: { id: 2, ts: 38_000, speaker: '서연', text: '좋아. 로마 3박, 피렌체 2박, 베네치아 2박으로 확정하자. 로마 입국, 베네치아 출국이고 로마는 테르미니 도보 10분 내 숙소, 피렌체는 우피치·두오모와 와이너리 투어로 가자.' },
        caption: '같은 자리에 숙박 일수와 핵심 정보가 채워지고 노선이 실선(확정)으로 바뀝니다.',
      },
      {
        segment: { id: 3, ts: 74_000, speaker: '지훈', text: '항공 빼고 1인 216만 원으로 잡자. 숙소 75, 식비·투어 120, 기차 10, 티켓 11만 원이야.' },
        caption: '1인 예산 합계와 항목별 막대가 같은 자리에 채워집니다.',
      },
      {
        segment: { id: 4, ts: 112_000, speaker: '서연', text: '지훈은 항공·숙소·기차를 이번 주 안에 맡고, 서연은 바티칸·콜로세움·우피치 티켓, 민재는 와이너리 투어·트라스테베레 식당을 다음 주 금요일까지 예약하자.' },
        caption: '사전 예약 담당자와 기한이 채워져 한 장의 회의 결과가 완성됩니다.',
      },
    ],
    revisions: [
      { label: '수정 시험 (피렌체 3박)', segment: { id: 5, ts: 135_000, speaker: '민재', text: '피렌체는 2박이 아니라 3박으로 확정하자.' } },
      { label: '수정 시험 (3박→2박)', segment: { id: 6, ts: 152_000, speaker: '지훈', text: '일정이 7박이니까 피렌체는 3박이 아니라 2박으로 하자.' } },
    ],
    applyUtterance: applyItalyUtterance,
  },
];
