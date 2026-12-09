// 노드 종류 → Astryx 색 이름. 카드·배지·범례가 같은 색을 쓴다.
import {
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon,
  DocumentTextIcon,
  QuestionMarkCircleIcon,
} from '@heroicons/react/24/outline';
import type { ComponentType, SVGProps } from 'react';
import type { NodeKind } from '../../../shared/types';

export type AstryxColor = 'purple' | 'blue' | 'teal' | 'orange' | 'green' | 'pink';

export const KIND_COLOR_NAME: Record<NodeKind, AstryxColor> = {
  agenda: 'purple',
  claim: 'blue',
  evidence: 'teal',
  question: 'orange',
  decision: 'green',
  action: 'pink',
};

export const KIND_ICON: Record<NodeKind, string> = {
  agenda: '📋',
  claim: '📣',
  evidence: '📄',
  question: '❓',
  decision: '✅',
  action: '☑️',
};

/** Astryx Icon 에 넘기는 SVG 아이콘 (heroicons, Astryx 템플릿과 같은 세트) */
export const KIND_SVG: Record<NodeKind, ComponentType<SVGProps<SVGSVGElement>>> = {
  agenda: ClipboardDocumentListIcon,
  claim: ChatBubbleLeftRightIcon,
  evidence: DocumentTextIcon,
  question: QuestionMarkCircleIcon,
  decision: CheckCircleIcon,
  action: ClipboardDocumentCheckIcon,
};

/** 칸 안에서 먼저 보여 줄 순서: 결정 → 할 일 → 질문 → 주장 → 근거 */
export const KIND_ORDER: Record<NodeKind, number> = {
  decision: 0,
  action: 1,
  question: 2,
  claim: 3,
  evidence: 4,
  agenda: 5,
};

/** 화자마다 고정 색 (참석자 순서대로) */
export const SPEAKER_COLORS = ['purple', 'teal', 'blue', 'orange', 'pink', 'green'] as const;

export function speakerColor(name: string | undefined, participants: string[]) {
  if (!name) return 'gray';
  const i = participants.indexOf(name);
  if (i >= 0) return SPEAKER_COLORS[i % SPEAKER_COLORS.length];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPEAKER_COLORS[h % SPEAKER_COLORS.length];
}
