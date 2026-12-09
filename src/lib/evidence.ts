// 도식 노드(카드)의 근거가 된 자막(Segment)을 찾는다.
// 1) 노드에 명시적으로 기록된 sourceSegIds 가 있으면 우선 사용한다.
// 2) 기존 노드나 이어서 한 회의처럼 sourceSegIds 가 없는 경우, 한국어 키워드·숫자·화자 매칭으로 가장 관련 높은 자막을 찾아낸다.

import type { Segment } from '../../shared/types';
import type { MeetingFlowNode } from '../components/MeetingNode';

const STOP = new Set([
  '진행자', '확인', '제안', '합의', '요청', '의견', '논의', '안건', '결정', '질문', '주장', '근거',
  '관련', '기준', '예정', '부분', '내용', '일정', '방향', '방식', '정도', '경우', '이상', '이하',
  '안쪽', '안팎', '이내', '전부', '모두', '각자', '같이', '함께', '따로', '별도', '포함', '제외',
  '하루', '다음', '이번', '지금', '여기', '저기', '그냥', '정말', '진짜', '너무', '조금', '많이',
]);

const PARTICLE_RE = /(?:에서|으로|까지|부터|처럼|보다|하고|이나|에는|에도|과는|와는|은|는|이|가|을|를|의|에|로|와|과|도|만|께)$/;

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const out = new Set<string>();
  for (const w of raw) {
    const stem = w.length >= 3 ? w.replace(PARTICLE_RE, '') : w;
    if (w.length >= 2 && !STOP.has(w)) out.add(w);
    if (stem.length >= 2 && !STOP.has(stem)) out.add(stem);
  }
  return [...out];
}

function extractNumbers(text: string): string[] {
  return [...new Set((text.match(/\d+(?:[.,]\d+)?\s*(?:만\s*원|만원|천\s*원|원|유로|박|일|주|시간|분|곳|개|명|회|%|배)?/g) ?? []).map((s) => s.replace(/\s+/g, '')))];
}

export interface EvidenceMatch {
  segIds: number[];
  primaryId: number;
  exact: boolean;
}

export function findEvidenceSegments(node: MeetingFlowNode, transcript: Segment[]): EvidenceMatch | null {
  if (!transcript.length) return null;
  const byId = new Map(transcript.map((s) => [s.id, s]));

  // 1) 명시적 근거 발언 ID가 있으면 우선 사용
  const explicit = (node.data.sourceSegIds ?? []).filter((id) => byId.has(id));
  if (explicit.length) {
    return { segIds: explicit, primaryId: explicit[0], exact: true };
  }

  // 2) 텍스트 + 수치 + 화자 기반 점수 계산
  const labelText = node.data.label ?? '';
  const detailText = node.data.detail ?? '';
  const fullText = `${labelText} ${detailText}`;
  const labelTokens = tokenize(labelText);
  const detailTokens = tokenize(detailText).filter((t) => !labelTokens.includes(t));
  const numbers = extractNumbers(fullText);

  const scored: { seg: Segment; score: number }[] = [];
  for (const seg of transcript) {
    const segNorm = seg.text.toLowerCase();
    const segCompact = segNorm.replace(/\s+/g, '');
    let score = 0;

    for (const tok of labelTokens) {
      if (segNorm.includes(tok)) score += tok.length >= 3 ? 4.5 : 2.8;
    }
    for (const tok of detailTokens) {
      if (segNorm.includes(tok)) score += tok.length >= 3 ? 2.6 : 1.5;
    }
    for (const num of numbers) {
      if (num.length >= 2 && segCompact.includes(num)) score += 3.5;
    }
    // detail이나 label에 화자 이름이 언급된 경우 보너스
    if (seg.speaker && fullText.includes(seg.speaker)) {
      score += 2.2;
    }

    if (score > 0) scored.push({ seg, score });
  }

  if (!scored.length) {
    // 일치하는 키워드가 전혀 없으면 가장 최근 발언을 fallback으로 반환
    const last = transcript[transcript.length - 1];
    return { segIds: [last.id], primaryId: last.id, exact: false };
  }

  scored.sort((a, b) => b.score - a.score || b.seg.id - a.seg.id);
  const best = scored[0].score;
  // 최고 점수의 58% 이상인 핵심 근거 자막 최대 3개까지 묶어 표시
  const picked = scored
    .filter((x) => x.score >= Math.max(4, best * 0.58))
    .slice(0, 3);
  const segIds = (picked.length ? picked : [scored[0]]).map((x) => x.seg.id).sort((a, b) => a - b);
  return { segIds, primaryId: scored[0].seg.id, exact: false };
}

/** 업데이트 시 AI가 sourceSegIds를 생략한 경우, 해당 배치의 새 발언 중 가장 잘 맞는 1~2개를 자동 연결한다. */
export function pickBatchSources(label: string, detail: string | undefined, batch: Segment[]): number[] | undefined {
  if (!batch.length) return undefined;
  if (batch.length === 1) return [batch[0].id];
  const fakeNode = { id: '', position: { x: 0, y: 0 }, data: { kind: 'claim', label, detail } } as MeetingFlowNode;
  const m = findEvidenceSegments(fakeNode, batch);
  return m?.segIds;
}
