import {
  NODE_KINDS,
  type CheckRequest,
  type CheckResult,
  type ConcludeRequest,
  type ConclusionResponse,
  type UpdateEvent,
  type UpdateRequest,
} from '../shared/types';

/** 회의 AI 하나(실제 Claude 또는 모의 AI)가 해야 하는 일 */
export interface MeetingAi {
  update(req: UpdateRequest, emit: (ev: UpdateEvent) => void): Promise<void>;
  check(req: CheckRequest): Promise<CheckResult>;
  conclude(req: ConcludeRequest): Promise<ConclusionResponse>;
  reset?(): void;
  dispose(): void;
}

/** AI 가 흘려보내는 글자에서 완성된 줄을 하나씩 꺼내 이벤트로 바꾼다. */
export class OpLineParser {
  private buf = '';
  constructor(private emit: (ev: UpdateEvent) => void) {}

  push(delta: string) {
    this.buf += delta;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      this.handle(line);
    }
  }

  end() {
    if (this.buf.trim()) this.handle(this.buf);
    this.buf = '';
  }

  private handle(raw: string) {
    const line = raw.trim().replace(/^```(json)?/, '').replace(/```$/, '').trim();
    if (!line.startsWith('{')) return;
    let o: any;
    try {
      o = JSON.parse(line);
    } catch {
      return;
    }
    const ev = toEvent(o);
    if (ev) this.emit(ev);
  }
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const segIds = (v: unknown): number[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const nums = v.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0);
  return nums.length ? [...new Set(nums)] : undefined;
};

export function toEvent(o: any): UpdateEvent | undefined {
  switch (o?.op) {
    case 'add_node': {
      const id = str(o.id), label = str(o.label);
      if (!id || !label) return;
      const kind = NODE_KINDS.includes(o.kind) ? o.kind : 'claim';
      return {
        t: 'op',
        op: { op: 'add_node', id, kind, label, detail: str(o.detail), parent: str(o.parent), sourceSegIds: segIds(o.source ?? o.sourceSegIds) },
      };
    }
    case 'update_node': {
      const id = str(o.id);
      if (!id) return;
      return {
        t: 'op',
        op: {
          op: 'update_node',
          id,
          label: str(o.label),
          detail: str(o.detail),
          kind: NODE_KINDS.includes(o.kind) ? o.kind : undefined,
          sourceSegIds: segIds(o.source ?? o.sourceSegIds),
        },
      };
    }
    case 'remove_node': {
      const id = str(o.id);
      return id ? { t: 'op', op: { op: 'remove_node', id } } : undefined;
    }
    case 'add_edge': {
      const from = str(o.from), to = str(o.to);
      return from && to ? { t: 'op', op: { op: 'add_edge', from, to, label: str(o.label) } } : undefined;
    }
    case 'direction': {
      const status = ['on_track', 'drifting', 'looping', 'stalled'].includes(o.status) ? o.status : 'on_track';
      const score = Math.max(0, Math.min(100, Number(o.score) || 0));
      return { t: 'direction', direction: { score, status, message: str(o.message) ?? '', question: str(o.question) } };
    }
    case 'mockup_suggest': {
      const topic = str(o.topic);
      return topic ? { t: 'mockup_suggest', suggest: { topic, reason: str(o.reason) ?? '' } } : undefined;
    }
  }
}
