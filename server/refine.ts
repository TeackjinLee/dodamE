// 확정 발언의 문맥 보정. Claude CLI 가 말을 다듬고, 코드가 "바꾸면 안 되는 것"을 검사해 막는다.
//
// 바꾸면 안 되는 것(프롬프트로만 부탁하지 않고 코드로 막는다):
//   - 숫자          "3개" → "세 개", "2시" → "3시" 금지
//   - 부정 표현      "안 됩니다" → "됩니다" 금지
//   - 사람 이름      참석자 이름을 넣거나 빼거나 다른 이름으로 바꾸기 금지
//   - 화자(speakerId) 모델 출력에서 화자를 아예 읽지 않는다. 화자는 음성 처리 서버가 정한 값만 쓴다.
// 검사에 걸리면 그 발언은 원문을 그대로 쓴다(reason 에 왜 막혔는지 남는다).

import type { CliProvider, MeetingInfo, RefineRequest, RefineResult, RefinedSegment } from '../shared/types';
import { createCliSession, extractJsonObject, type CliSession } from './cliSession';
import { refineMessage, refineSystemPrompt } from './prompts';

/**
 * 부정 표현. 개수가 달라지면 뜻이 바뀐 것으로 본다.
 * 띄어쓰기를 지운 글자에서 세기 때문에 "안 됩니다"와 "안됩니다"가 같게 세어지고,
 * 보정이 띄어쓰기만 고쳐도 막히지 않는다("미안"의 안처럼 부정이 아닌 글자도 양쪽에서 똑같이 세어 서로 상쇄된다).
 */
const NEGATIONS = ['안', '못', '없', '않', '아니', '말고', '빼고', '불가', '반대', '아직'];

/** 수량 표현("세 개", "두 명"). 숫자를 한글로 쓴 경우도 바뀌지 않게 센다. */
const QUANTITY = /(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스물|서른)\s*(개|명|건|시|시간|일|주|달|번|차|가지|원|층|배|쪽)/g;

const digits = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));

function countAll(text: string, needle: string) {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = text.indexOf(needle, from);
    if (at < 0) return count;
    count++;
    from = at + needle.length;
  }
}

const squeeze = (text: string) => text.replace(/\s+/g, '');
const quantities = (text: string) => (text.match(QUANTITY) ?? []).map((m) => m.replace(/\s+/g, '')).sort();

/**
 * 보정본을 받아들일지 판단한다.
 * @returns text 는 실제로 쓸 글자(막히면 원문), reason 은 막힌 이유(없으면 받아들임)
 */
export function guardCorrection(raw: string, corrected: string, names: string[] = []): { text: string; reason?: string } {
  const next = (corrected ?? '').trim();
  const keep = (reason: string) => ({ text: raw, reason });
  if (!next) return keep('보정본이 비어 있습니다');
  if (next === raw.trim()) return { text: raw };
  if (next.length < raw.length * 0.5 || next.length > raw.length * 1.8) return keep('길이가 너무 많이 달라졌습니다');

  const before = digits(raw);
  const after = digits(next);
  if (before.length !== after.length || before.some((d, i) => d !== after[i])) return keep(`숫자가 바뀌었습니다 (${before.join(',') || '없음'} → ${after.join(',') || '없음'})`);

  const rawTight = squeeze(raw);
  const nextTight = squeeze(next);
  for (const token of NEGATIONS) {
    if (countAll(rawTight, token) !== countAll(nextTight, token)) return keep(`부정 표현이 바뀌었습니다 (${token})`);
  }
  const beforeQty = quantities(raw);
  const afterQty = quantities(next);
  if (beforeQty.length !== afterQty.length || beforeQty.some((q, i) => q !== afterQty[i])) {
    return keep(`수량 표현이 바뀌었습니다 (${beforeQty.join(',') || '없음'} → ${afterQty.join(',') || '없음'})`);
  }
  for (const name of names) {
    const key = squeeze(name);
    if (key.length >= 2 && countAll(rawTight, key) !== countAll(nextTight, key)) return keep(`사람 이름이 바뀌었습니다 (${key})`);
  }
  return { text: next };
}

/** 모의 모드: 아무것도 고치지 않는다(같은 입력 → 같은 출력). */
export function refineMock(req: RefineRequest): RefineResult {
  return {
    segments: req.segments.map((s) => ({ sttId: s.sttId, raw: s.raw, text: s.raw, changed: false, reason: '모의 모드에서는 보정하지 않습니다' })),
  };
}

let session: CliSession | undefined;
let sessionKey = '';

function ensureSession(provider: CliProvider, meeting: MeetingInfo, model: string, brief?: string) {
  const key = `${provider}|${model}|${meeting.goal}|${meeting.participants.join(',')}|${brief ?? ''}`;
  if (session && sessionKey === key) return session;
  session?.close();
  sessionKey = key;
  session = createCliSession(provider, { label: 'refine', model, systemPrompt: refineSystemPrompt(meeting, brief), turnTimeoutMs: 90_000 });
  return session;
}

export function disposeRefine() {
  session?.close();
  session = undefined;
  sessionKey = '';
}

/** 확정 발언 묶음을 AI CLI(Claude/Gemini)로 보정한다. 숫자·부정·이름·화자는 코드가 막는다. */
export async function refineSegments(req: RefineRequest, model: string, brief?: string, provider: CliProvider = 'claude'): Promise<RefineResult> {
  if (!req.segments.length) return { segments: [] };
  const answer = await ensureSession(provider, req.meeting, model, brief).ask(refineMessage(req));
  const parsed = extractJsonObject(answer);
  const byId = new Map<number, string>();
  for (const item of Array.isArray(parsed.corrections) ? parsed.corrections : []) {
    const id = Number(item?.id);
    // 모델이 보낸 화자(speaker 등)는 읽지 않는다.
    if (Number.isFinite(id) && typeof item?.text === 'string') byId.set(id, item.text);
  }
  const names = req.meeting.participants ?? [];
  const segments: RefinedSegment[] = req.segments.map((s) => {
    const suggested = byId.get(s.sttId);
    if (suggested === undefined) return { sttId: s.sttId, raw: s.raw, text: s.raw, changed: false, reason: '보정 결과가 오지 않았습니다' };
    const { text, reason } = guardCorrection(s.raw, suggested, names);
    return { sttId: s.sttId, raw: s.raw, text, changed: text !== s.raw, ...(reason ? { reason } : {}) };
  });
  return { segments };
}
