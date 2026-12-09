// 시안 4: 실시간 자막. Astryx 규칙대로 발언은 카드가 아니라 List 행으로 보여 준다.
import { Avatar, List, Text, Token } from '@astryxdesign/core';
import { ListItem } from '@astryxdesign/core/List';
import { HStack } from '@astryxdesign/core/Layout';
import { useEffect, useMemo, useRef } from 'react';
import type { Segment } from '../../../shared/types';
import { speakerColor } from './kinds';

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function TranscriptList(props: {
  transcript: Segment[];
  interim: { text: string; speaker?: string } | null;
  fallbackSpeaker?: string;
  participants: string[];
  wakeIds: Set<number>;
  lastSentId: number;
  highlightIds?: number[];
  focusSegId?: number;
  focusTick?: number;
  emptyText: string;
}) {
  const { transcript, interim, participants, highlightIds, focusSegId, focusTick } = props;
  const ref = useRef<HTMLDivElement>(null);
  const highlightSet = useMemo(() => new Set(highlightIds ?? []), [highlightIds]);

  // 근거 자막이 선택되어 있지 않을 때만 새 자막에 맞춰 맨 아래로 스크롤한다.
  useEffect(() => {
    if (highlightSet.size > 0) return;
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [transcript.length, interim?.text, highlightSet.size]);

  // 카드에서 > 버튼을 눌렀을 때 해당 근거 자막으로 부드럽게 스크롤한다.
  useEffect(() => {
    if (!focusSegId || !ref.current) return;
    const target = ref.current.querySelector<HTMLElement>(`[data-seg-id="${focusSegId}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusSegId, focusTick]);

  const row = (
    key: string | number,
    sp: string | undefined,
    ts: string,
    text: string,
    opts: { segId?: number; wake?: boolean; unsent?: boolean; interim?: boolean; evidence?: boolean; focused?: boolean },
  ) => (
    <div
      key={opts.focused ? `${key}-f-${focusTick ?? 0}` : key}
      data-seg-id={opts.segId}
      className={`tl-row ${opts.evidence ? 'is-evidence' : ''} ${opts.focused ? 'is-evidence-focus' : ''}`}
    >
      <ListItem
        align="start"
        startContent={
          <span className={`tl-avatar c-${speakerColor(sp, participants)}`}>
            <Avatar name={sp ?? '?'} size="sm" tooltip={false} />
          </span>
        }
        label={
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">{sp ?? '발언'}</Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {ts}
            </Text>
            {opts.evidence && <Token size="sm" color="blue" label="근거 자막" />}
          </HStack>
        }
        description={
          <Text display="block" color={opts.interim ? 'secondary' : 'primary'}>
            {text}
          </Text>
        }
        endContent={
          opts.wake ? (
            <Token size="sm" color="green" label="도담이 호출" />
          ) : opts.unsent ? (
            <Text type="supporting" color="secondary">
              반영 전
            </Text>
          ) : undefined
        }
      />
    </div>
  );

  return (
    <div className="tl" ref={ref}>
      {!transcript.length && !interim ? (
        <Text type="supporting" color="secondary" display="block" justify="center">
          {props.emptyText}
        </Text>
      ) : (
        <List density="compact" edge="flush">
          {transcript.map((s) =>
            row(s.id, s.speaker, fmt(s.ts), s.text, {
              segId: s.id,
              wake: props.wakeIds.has(s.id),
              unsent: s.id > props.lastSentId,
              evidence: highlightSet.has(s.id),
              focused: focusSegId === s.id,
            }),
          )}
          {interim && row('interim', interim.speaker ?? props.fallbackSpeaker, '…', interim.text, { interim: true })}
        </List>
      )}
    </div>
  );
}
