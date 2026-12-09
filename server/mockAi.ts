// 모의 AI: Claude 를 부르지 않고 규칙만으로 도식·알림·결론을 흉내 낸다.
// 사용 한도가 없을 때나 화면 흐름을 시험할 때 쓴다. 결과 품질은 실제 AI 보다 훨씬 낮다.

import type {
  CheckRequest,
  CheckResult,
  CompactNode,
  ConcludeRequest,
  ConclusionResponse,
  Direction,
  MeetingInfo,
  NodeKind,
  Segment,
  UpdateEvent,
  UpdateRequest,
} from '../shared/types';
import type { MeetingAi } from './backend';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const UI_WORDS = /화면|UI|버튼|페이지|레이아웃|대시보드|목업|디자인|메뉴|탭/i;

function words(s: string) {
  return s
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function overlap(a: string, b: string) {
  const bw = new Set(words(b).map((w) => w.slice(0, 2)));
  return words(a).filter((w) => bw.has(w.slice(0, 2))).length;
}

function classify(text: string): NodeKind {
  if (/하기로|결정|확정|합의|그렇게 가죠|그걸로 하죠/.test(text)) return 'decision';
  if (/까지|담당|맡아|맡을|해 ?주세요|하겠습니다|할게요|정리해서 공유/.test(text)) return 'action';
  if (/\?|까요|나요|할지|인가요|어때요|어떨까/.test(text)) return 'question';
  if (/때문|데이터|수치|%|퍼센트|결과|사례|조사|지표|통계/.test(text)) return 'evidence';
  return 'claim';
}

function shorten(text: string, n = 30) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

export class MockMeetingAi implements MeetingAi {
  private suggested = new Set<string>();
  private recentKinds: NodeKind[] = [];
  private conclusionRound = 0;
  private answersSoFar: { title: string; choice: string }[] = [];

  constructor(private meeting: MeetingInfo) {}

  async update(req: UpdateRequest, emit: (ev: UpdateEvent) => void) {
    let next = req.nextId;
    const nodes: CompactNode[] = [...req.graph];
    const add = async (kind: NodeKind, label: string, detail?: string, parent?: string, sourceSegIds?: number[]) => {
      const id = `n${next++}`;
      nodes.push({ id, kind, label, detail, parent, sourceSegIds });
      emit({ t: 'op', op: { op: 'add_node', id, kind, label, detail, parent, sourceSegIds } });
      this.recentKinds.push(kind);
      await sleep(180);
      return id;
    };

    await sleep(400);
    // 첫 갱신: 안건을 뿌리 노드로 깐다.
    if (!nodes.some((n) => n.kind === 'agenda')) {
      const agenda = this.meeting.agenda.length ? this.meeting.agenda : [this.meeting.goal || '오늘 회의'];
      for (const a of agenda) await add('agenda', shorten(a, 28));
    }

    if (req.command && !req.command.includes('시작 도식')) {
      if (/확정|결정/.test(req.command)) {
        const target = [...nodes].reverse().find((n) => n.kind === 'claim' || n.kind === 'question');
        if (target) {
          emit({ t: 'op', op: { op: 'update_node', id: target.id, kind: 'decision' } });
          target.kind = 'decision';
          this.recentKinds.push('decision');
        }
      } else {
        await add('claim', shorten(req.command.replace(/^(반영|추가)해 ?줘?/, '') || '진행자 요청', 28), '진행자 요청', this.pickAgenda(nodes, req.command));
      }
    }

    for (const seg of req.newSegments) {
      const text = seg.text.trim();
      if (text.length < 6 || /^(네|예|아|음|좋아요|그렇죠)[.!]?$/.test(text)) continue;
      const kind = classify(text);
      let parent: string | undefined;
      if (kind === 'evidence') parent = [...nodes].reverse().find((n) => n.kind === 'claim')?.id;
      parent ??= this.pickAgenda(nodes, text);
      await add(kind, shorten(text), seg.speaker, parent, [seg.id]);

      if (UI_WORDS.test(text)) {
        const topic = shorten(text.match(/[^,.?!]*(화면|UI|버튼|페이지|레이아웃|대시보드|메뉴|탭)[^,.?!]*/i)?.[0] ?? text, 24);
        const key = words(text).slice(0, 3).join(' ');
        if (!this.suggested.has(key) && this.suggested.size < 3) {
          this.suggested.add(key);
          emit({ t: 'mockup_suggest', suggest: { topic, reason: '화면 이야기가 나왔어요. 목업으로 보면서 이야기해 보세요.' } });
        }
      }
    }

    emit({ t: 'direction', direction: this.direction(nodes, req.newSegments) });
    emit({ t: 'done' });
  }

  private pickAgenda(nodes: CompactNode[], text: string) {
    const agendas = nodes.filter((n) => n.kind === 'agenda');
    let best = agendas.at(-1);
    let bestScore = 0;
    for (const a of agendas) {
      const s = overlap(text, a.label);
      if (s > bestScore) {
        best = a;
        bestScore = s;
      }
    }
    return best?.id;
  }

  private direction(nodes: CompactNode[], segs: Segment[]): Direction {
    const target = [this.meeting.goal, ...this.meeting.agenda].join(' ');
    const recent = segs.map((s) => s.text).join(' ');
    const decisions = nodes.filter((n) => n.kind === 'decision').length;
    const actions = nodes.filter((n) => n.kind === 'action').length;
    const score = Math.min(100, 15 + decisions * 18 + actions * 10 + Math.min(20, nodes.length * 2));
    const last = this.recentKinds.slice(-8);
    if (recent && target.trim() && overlap(recent, target) === 0 && segs.length >= 2 && !UI_WORDS.test(recent)) {
      return { score, status: 'drifting', message: '최근 이야기가 회의 목표와 멀어 보여요.', question: `지금 이야기가 "${this.meeting.goal}"에 어떻게 연결되나요?` };
    }
    if (last.length >= 6 && last.every((k) => k === 'claim' || k === 'question')) {
      return { score, status: 'stalled', message: '의견만 쌓이고 결정이 나오지 않고 있어요.', question: '지금까지 나온 안 중 하나로 정해 볼까요?' };
    }
    return { score, status: 'on_track', message: '목표를 향해 진행 중이에요.' };
  }

  async check(req: CheckRequest): Promise<CheckResult> {
    await sleep(700);
    const d = this.direction(req.graph, req.newSegments);
    const questions = req.graph.filter((n) => n.kind === 'question').slice(-2);
    return {
      score: d.score,
      status: d.status,
      summary: `지금까지 노드 ${req.graph.length}개, 결정 ${req.graph.filter((n) => n.kind === 'decision').length}개가 나왔습니다. (모의 AI 요약)`,
      questions: [
        { q: `오늘 목표 "${this.meeting.goal || '미입력'}"에 가까워지고 있다고 보시나요?`, why: '목표 기준으로 진행 상황을 함께 확인합니다.', options: ['네, 잘 가고 있음', '조금 벗어남', '목표를 다시 정하자'] },
        ...questions.map((q) => ({ q: `"${q.label}" 이 질문, 오늘 답을 내야 하나요?`, why: '열린 질문이 결론을 막고 있을 수 있어요.', options: ['오늘 정하자', '다음 회의로', '담당자가 조사'] })),
      ],
    };
  }

  async conclude(req: ConcludeRequest): Promise<ConclusionResponse> {
    await sleep(900);
    if (!req.answers) {
      this.conclusionRound = 0;
      this.answersSoFar = [];
    } else {
      this.answersSoFar.push(...req.answers);
    }
    this.conclusionRound++;
    const open = req.graph.filter((n) => n.kind === 'question');
    const asked = new Set(this.answersSoFar.map((a) => a.title));
    const pending = open.filter((q) => !asked.has(q.label)).slice(0, 3);
    if (!req.autoResolve && pending.length && this.conclusionRound <= 2) {
      return {
        done: false,
        round: this.conclusionRound,
        intro: '회의에서 답이 나오지 않은 질문들입니다. (모의 AI)',
        questions: pending.map((q, i) => {
          const siblings = req.graph.filter((n) => n.parent === q.parent && n.kind === 'claim').slice(-2);
          const options = [
            ...siblings.map((s, j) => ({ id: String.fromCharCode(97 + j), label: s.label, desc: '회의에서 나온 의견' })),
            { id: 'x', label: '다음 회의에서 다시 논의', desc: '오늘은 보류' },
          ];
          return { id: `Q${i + 1}`, title: q.label, body: `${q.detail ? q.detail + '님이 꺼낸 ' : ''}질문입니다. 어떻게 정할까요?`, options, recommended: options[0].id, recommendReason: '회의에서 가장 최근에 나온 의견입니다.' };
        }),
      };
    }
    const inferred = req.autoResolve
      ? pending.map((q) => {
          const sibling = req.graph.filter((n) => n.parent === q.parent && n.kind === 'claim').at(-1);
          return {
            title: q.label,
            choice: sibling ? sibling.label : '다음 회의에서 확정',
            reason: '대화 기반 도담이 추림',
          };
        })
      : [];
    return {
      done: true,
      summary: {
        title: this.meeting.goal || '회의 결론',
        goalMet: req.autoResolve
          ? '대화 내용을 바탕으로 미결 항목을 추려 최종 결론을 정리했습니다. (모의 AI)'
          : '모의 AI 요약입니다. 실제 판단은 Claude 모드에서 확인하세요.',
        decisions: [
          ...req.graph.filter((n) => n.kind === 'decision').map((n) => ({ title: n.label, choice: '합의됨', reason: n.detail })),
          ...this.answersSoFar.map((a) => ({ title: a.title, choice: a.choice })),
          ...inferred,
        ],
        actions: req.graph.filter((n) => n.kind === 'action').map((n) => ({ task: n.label, owner: n.detail })),
        openIssues: req.autoResolve ? [] : req.graph.filter((n) => n.kind === 'question' && !asked.has(n.label)).map((n) => n.label),
      },
    };
  }

  dispose() {}
}
