// 회의 도식 위 비차단 영역: 방향성 알림, 인라인 방향성 점검, 인라인 결론 정리 대기 바, 도담이 목업 제안 줄.
// 대화를 끊지 않고 도식 위에서 바로 상태를 확인·선택할 수 있게 하며, 정말 결정이 필요할 때만 팝업을 연다.
import { Banner, Button, Icon, ProgressBar, StatusDot, Text, ToggleButton, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PaintBrushIcon,
  SparklesIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useState } from 'react';
import {
  DIRECTION_LABEL,
  type CheckResult,
  type ConclusionResponse,
  type DirectionStatus,
  type MockupSuggest,
} from '../../../shared/types';
import { Dodami } from './Dodami';

const BANNER_STATUS = { success: 'info', warning: 'warning', error: 'error' } as const;
const STATUS_TONE: Record<DirectionStatus, 'success' | 'warning' | 'error'> = {
  on_track: 'success',
  drifting: 'warning',
  looping: 'warning',
  stalled: 'error',
};

export function DirectionStrip(props: {
  tone: 'success' | 'warning' | 'error';
  label: string;
  message: string;
  question?: string;
  checking?: boolean;
  onOpen: () => void;
}) {
  if (props.checking) {
    return (
      <div className="dock-bar is-info" role="status">
        <Dodami mood="investigating" size={34} />
        <div className="dock-body">
          <Text weight="semibold">점검 중...</Text>
          <Text type="supporting" color="secondary">
            대화를 계속하셔도 됩니다. 도담이가 지금까지의 흐름을 조사하고 있습니다...
          </Text>
        </div>
      </div>
    );
  }
  return (
    <Banner
      status={BANNER_STATUS[props.tone]}
      title={props.label}
      description={props.question || props.message}
      collapsible={false}
      endContent={<Button label="점검" size="sm" onClick={props.onOpen} />}
    />
  );
}

/** 회의 도식 위에 비차단으로 띄우는 방향성 점검 카드 (로딩 중에도 대화를 계속할 수 있다) */
export function CheckInlineDock(props: {
  loading: boolean;
  error?: string;
  result?: CheckResult;
  onAnswer: (q: string, answer: string) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [picked, setPicked] = useState<Record<number, string>>({});

  if (props.loading) {
    return (
      <div className="dock-bar is-info" role="status">
        <Dodami mood="investigating" size={38} decorative={false} />
        <div className="dock-body">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">점검 중...</Text>
            <Token size="sm" color="blue" label="대화 계속 가능" />
          </HStack>
          <Text type="supporting" color="secondary">
            도담이가 대화를 방해하지 않고 지금까지의 흐름을 조사하고 있습니다...
          </Text>
        </div>
        <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="숨기기" onClick={props.onClose} />
      </div>
    );
  }

  if (props.error) {
    return (
      <Banner
        status="error"
        title="점검하지 못했습니다"
        description={props.error}
        collapsible={false}
        endContent={
          <HStack gap={1}>
            <Button size="sm" label="다시 시도" onClick={props.onRetry} />
            <Button size="sm" variant="ghost" label="닫기" onClick={props.onClose} />
          </HStack>
        }
      />
    );
  }

  const r = props.result;
  if (!r) return null;
  const tone = STATUS_TONE[r.status];

  return (
    <div className={`dock-card tone-${tone}`}>
      <div className="dock-card-head">
        <Dodami mood="listening" size={30} />
        <div className="dock-body">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <StatusDot variant={tone} label={DIRECTION_LABEL[r.status]} />
            <Text weight="semibold">
              방향성 점검 · {DIRECTION_LABEL[r.status]} ({r.score}%)
            </Text>
            <div className="dock-mini-bar">
              <ProgressBar label="목표 근접도" isLabelHidden value={r.score} variant={tone} />
            </div>
            {r.questions.length > 0 && (
              <Token size="sm" color={tone === 'success' ? 'green' : 'orange'} label={`확인 질문 ${r.questions.length}개`} />
            )}
          </HStack>
          <Text type="supporting" color="secondary" display="block" maxLines={expanded ? undefined : 2}>
            {r.summary}
          </Text>
        </div>
        <HStack gap={1} vAlign="center">
          {r.questions.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Icon icon={expanded ? ChevronUpIcon : ChevronDownIcon} />}
              label={expanded ? '접기' : '질문 보기'}
              onClick={() => setExpanded((v) => !v)}
            />
          )}
          <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="닫기" onClick={props.onClose} />
        </HStack>
      </div>

      {expanded && r.questions.length > 0 && (
        <div className="dock-questions">
          {r.questions.map((q, i) => (
            <div key={i} className="dock-q-item">
              <Text weight="semibold" display="block">
                {i + 1}. {q.q}
              </Text>
              {q.why && (
                <Text type="supporting" color="secondary" display="block">
                  {q.why}
                </Text>
              )}
              <HStack gap={1} wrap="wrap">
                {q.options.map((o) => (
                  <ToggleButton
                    key={o}
                    size="sm"
                    label={o}
                    isPressed={picked[i] === o}
                    onPressedChange={() => {
                      setPicked((p) => ({ ...p, [i]: o }));
                      props.onAnswer(q.q, o);
                    }}
                  >
                    {o}
                  </ToggleButton>
                ))}
              </HStack>
            </div>
          ))}
          <Text type="supporting" color="secondary">
            답변하지 않고 대화를 이어가셔도 됩니다. 고른 답은 다음 갱신 때 도담이에게 반영됩니다.
          </Text>
        </div>
      )}
    </div>
  );
}

/** 회의 도식 위에 비차단으로 띄우는 결론 정리 진행/대기 바 */
export function ConclusionInlineDock(props: {
  loading: boolean;
  autoResolving?: boolean;
  error?: string;
  data?: ConclusionResponse;
  onOpenPopup: () => void;
  onAutoResolve: () => void;
  onRetry: () => void;
  onSave?: () => void;
  onClose: () => void;
}) {
  if (props.loading) {
    return (
      <div className="dock-bar is-accent" role="status">
        <Dodami mood="thinking" size={38} decorative={false} />
        <div className="dock-body">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">
              {props.autoResolving ? '대화에서 최종 결론 추리는 중...' : '결론 정리 중...'}
            </Text>
            <Token size="sm" color="green" label="대화 계속 가능" />
          </HStack>
          <Text type="supporting" color="secondary">
            {props.autoResolving
              ? '답변하지 않은 항목을 대화 맥락에서 추려 최종 결론을 만들고 있습니다. 완성되면 팝업으로 보여드릴게요.'
              : '대화를 계속 진행하셔도 됩니다. 결정이 필요한 항목이 나오면 팝업으로 알려드릴게요.'}
          </Text>
        </div>
      </div>
    );
  }

  if (props.error) {
    return (
      <Banner
        status="error"
        title="결론을 정리하지 못했습니다"
        description={props.error}
        collapsible={false}
        endContent={
          <HStack gap={1}>
            <Button size="sm" label="다시 시도" onClick={props.onRetry} />
            <Button size="sm" variant="ghost" label="닫기" onClick={props.onClose} />
          </HStack>
        }
      />
    );
  }

  const d = props.data;
  if (!d) return null;

  if (d.done) {
    return (
      <div className="dock-bar is-success">
        <Dodami mood="happy" size={32} />
        <div className="dock-body">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">회의 결론이 준비되었습니다</Text>
            <Token size="sm" color="green" label={`결정 ${d.summary.decisions.length}건`} />
          </HStack>
          <Text type="supporting" color="secondary" maxLines={1}>
            {d.summary.goalMet || d.summary.title}
          </Text>
        </div>
        <HStack gap={1}>
          <Button size="sm" variant="primary" label="결론 팝업 보기" onClick={props.onOpenPopup} />
          {props.onSave && <Button size="sm" variant="secondary" label="저장" onClick={props.onSave} />}
          <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="닫기" onClick={props.onClose} />
        </HStack>
      </div>
    );
  }

  return (
    <div className="dock-bar is-warning">
      <Dodami mood="listening" size={32} />
      <div className="dock-body">
        <HStack gap={2} vAlign="center">
          <Text weight="semibold">결론 정리 · 결정할 질문 {d.questions.length}개</Text>
          <Token size="sm" color="orange" label="대기 중" />
        </HStack>
        <Text type="supporting" color="secondary">
          대화를 이어가시다가 직접 고르거나, 답변 없이 대화에서 최종 결론을 자동으로 추려볼 수 있습니다.
        </Text>
      </div>
      <HStack gap={1} wrap="wrap">
        <Button size="sm" variant="primary" label="결정 팝업 열기" onClick={props.onOpenPopup} />
        <Button size="sm" variant="secondary" label="대화에서 자동 추리기" onClick={props.onAutoResolve} />
        <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="닫기" onClick={props.onClose} />
      </HStack>
    </div>
  );
}

export function SuggestRow(props: { suggests: MockupSuggest[]; onMake: (topic: string) => void }) {
  if (!props.suggests.length) return null;
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <HStack gap={1} vAlign="center">
        <Icon icon={SparklesIcon} size="sm" color="accent" />
        <Text type="supporting" weight="semibold">
          도담이 제안
        </Text>
      </HStack>
      {props.suggests.map((s) => (
        <Button
          key={s.topic}
          size="sm"
          variant="secondary"
          icon={<Icon icon={PaintBrushIcon} />}
          label={`${s.topic} 목업 만들기`}
          tooltip={s.reason}
          onClick={() => props.onMake(s.topic)}
        />
      ))}
    </HStack>
  );
}
