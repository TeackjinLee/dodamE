import type {
  CheckRequest,
  CheckResult,
  CliProvider,
  ConcludeRequest,
  ConclusionResponse,
  MeetingInfo,
  UpdateEvent,
  UpdateRequest,
} from '../shared/types';
import { OpLineParser, type MeetingAi } from './backend';
import { createCliSession, extractJsonObject, type CliSession } from './cliSession';
import {
  checkMessage,
  conclusionAnswerMessage,
  conclusionAutoResolveMessage,
  conclusionFirstMessage,
  conclusionSystemPrompt,
  liveSystemPrompt,
  liveUpdateMessage,
} from './prompts';

/** 실제 CLI(Claude 또는 Gemini)를 쓰는 회의 AI. 진행 중 도식은 live 세션, 결론 정리는 별도 세션을 쓴다. */
export class ClaudeMeetingAi implements MeetingAi {
  private live: CliSession;
  private conclusion?: CliSession;
  private turns = 0;
  private lastConcludeSegId = -1;

  constructor(
    private meeting: MeetingInfo,
    private models: { live: string; heavy: string },
    private projectBrief?: string,
    private provider: CliProvider = 'claude',
  ) {
    this.live = createCliSession(this.provider, {
      label: 'live',
      model: models.live,
      systemPrompt: liveSystemPrompt(meeting, projectBrief),
      turnTimeoutMs: 120_000,
    });
  }

  async update(req: UpdateRequest, emit: (ev: UpdateEvent) => void) {
    // 진행자가 고친 것이 있거나 10번에 한 번은 현재 도식 전체를 같이 보내 AI 기억을 맞춘다.
    const includeGraph = this.turns === 0 || req.edits.length > 0 || this.turns % 10 === 0;
    this.turns++;
    const parser = new OpLineParser(emit);
    await this.live.ask(liveUpdateMessage({ ...req, includeGraph }), (d) => parser.push(d));
    parser.end();
  }

  async check(req: CheckRequest): Promise<CheckResult> {
    const text = await this.live.ask(checkMessage(req));
    const o = extractJsonObject(text);
    return {
      score: Math.max(0, Math.min(100, Number(o.score) || 0)),
      status: ['on_track', 'drifting', 'looping', 'stalled'].includes(o.status) ? o.status : 'on_track',
      summary: String(o.summary ?? ''),
      questions: Array.isArray(o.questions)
        ? o.questions.map((q: any) => ({ q: String(q.q ?? ''), why: String(q.why ?? ''), options: Array.isArray(q.options) ? q.options.map(String) : [] }))
        : [],
    };
  }

  async conclude(req: ConcludeRequest): Promise<ConclusionResponse> {
    let message: string;
    if (req.autoResolve) {
      const hasExisting = !!this.conclusion;
      if (!this.conclusion) {
        this.conclusion = createCliSession(this.provider, {
          label: 'conclusion',
          model: this.models.heavy,
          systemPrompt: conclusionSystemPrompt(this.meeting, this.projectBrief),
          turnTimeoutMs: 240_000,
        });
      }
      const newSegments = hasExisting ? req.transcript.filter((s) => s.id > this.lastConcludeSegId) : [];
      message = conclusionAutoResolveMessage({
        transcript: req.transcript,
        graph: req.graph,
        newSegments,
        hasExistingSession: hasExisting,
      });
    } else if (!req.answers || !this.conclusion) {
      // 새로 시작: 이전 결론 세션은 버리고 전체 회의를 넘긴다.
      this.conclusion?.close();
      this.conclusion = createCliSession(this.provider, {
        label: 'conclusion',
        model: this.models.heavy,
        systemPrompt: conclusionSystemPrompt(this.meeting, this.projectBrief),
        turnTimeoutMs: 240_000,
      });
      message = conclusionFirstMessage(req);
    } else {
      const newSegments = req.transcript.filter((s) => s.id > this.lastConcludeSegId);
      message = conclusionAnswerMessage({ answers: req.answers, newSegments });
    }
    this.lastConcludeSegId = req.transcript.at(-1)?.id ?? this.lastConcludeSegId;
    const text = await this.conclusion.ask(message);
    return normalizeConclusion(extractJsonObject(text));
  }

  reset() {
    this.live.reset();
    this.conclusion?.close();
    this.conclusion = undefined;
    this.turns = 0;
  }

  dispose() {
    this.live.close();
    this.conclusion?.close();
  }
}

export function normalizeConclusion(o: any): ConclusionResponse {
  if (o?.done) {
    const s = o.summary ?? {};
    return {
      done: true,
      summary: {
        title: String(s.title ?? '회의 결론'),
        goalMet: String(s.goalMet ?? ''),
        decisions: Array.isArray(s.decisions) ? s.decisions.map((d: any) => ({ title: String(d.title ?? ''), choice: String(d.choice ?? ''), reason: d.reason ? String(d.reason) : undefined })) : [],
        actions: Array.isArray(s.actions) ? s.actions.map((a: any) => ({ task: String(a.task ?? ''), owner: a.owner ? String(a.owner) : undefined, due: a.due ? String(a.due) : undefined })) : [],
        openIssues: Array.isArray(s.openIssues) ? s.openIssues.map(String) : [],
      },
    };
  }
  return {
    done: false,
    round: Number(o?.round) || 1,
    intro: o?.intro ? String(o.intro) : undefined,
    questions: (Array.isArray(o?.questions) ? o.questions : []).map((q: any, i: number) => ({
      id: String(q.id ?? `Q${i + 1}`),
      title: String(q.title ?? ''),
      body: String(q.body ?? ''),
      options: (Array.isArray(q.options) ? q.options : []).map((op: any, j: number) => ({
        id: String(op.id ?? String.fromCharCode(97 + j)),
        label: String(op.label ?? ''),
        desc: op.desc ? String(op.desc) : undefined,
      })),
      recommended: q.recommended ? String(q.recommended) : undefined,
      recommendReason: q.recommendReason ? String(q.recommendReason) : undefined,
    })),
  };
}
