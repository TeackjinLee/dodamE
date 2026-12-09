// 인터랙티브 '결과' 도식 프로토타입 (/result-demo.html).
// 서로 다른 회의 주제(AI추천서비스 고도화 · 이탈리아 여행)를 완전히 같은 범용 ResultBoard 블록 렌더러로
// 실시간 갱신하는 모습을 시연한다. 데모 발언 데이터(src/lib/italyDemo.ts)와 UI가 분리되어 있다.

import {
  AppShell,
  Button,
  Icon,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  TextInput,
  Token,
  Toolbar,
  TopNav,
  useToast,
} from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader } from '@astryxdesign/core/Layout';
import {
  ArrowPathIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ForwardIcon,
  PauseIcon,
  PencilSquareIcon,
  PlayIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import type { Segment } from '../../shared/types';
import { DEMO_TOPICS, type DemoTopic } from '../lib/italyDemo';
import type { ResultSheet } from '../lib/resultState';
import { Dodami } from '../components/v4/Dodami';
import { ResultBoard, type ResultEvidenceTarget } from '../components/v4/ResultBoard';
import { TranscriptList } from '../components/v4/TranscriptList';

export function ResultDemo() {
  const [topicId, setTopicId] = useState<string>(DEMO_TOPICS[0].id);
  const topic: DemoTopic = DEMO_TOPICS.find((t) => t.id === topicId) ?? DEMO_TOPICS[0];

  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [revIdx, setRevIdx] = useState(0);
  const [transcript, setTranscript] = useState<Segment[]>([]);
  const [result, setResult] = useState<ResultSheet>(() => topic.createSkeleton());
  const [evidence, setEvidence] = useState<{ itemId: string; label: string; segIds: number[]; idx: number; tick: number } | null>(null);
  const [customText, setCustomText] = useState('');
  const nextIdRef = useRef(100);
  const axToast = useToast();
  const notify = (body: string) => axToast({ body, isAutoHide: true, autoHideDuration: 3500 });

  const applySegment = (seg: Segment, currentTopic: DemoTopic = topic) => {
    setTranscript((prev) => [...prev, seg]);
    setResult((prev) => currentTopic.applyUtterance(prev, seg, Date.now()));
  };

  const resetFor = (target: DemoTopic) => {
    setPlaying(false);
    setStepIdx(0);
    setRevIdx(0);
    setTranscript([]);
    setResult(target.createSkeleton());
    setEvidence(null);
    setCustomText('');
  };

  const selectTopic = (id: string) => {
    const next = DEMO_TOPICS.find((t) => t.id === id);
    if (!next || next.id === topicId) return;
    setTopicId(next.id);
    resetFor(next);
  };

  const nextStep = () => {
    if (stepIdx >= topic.steps.length) {
      setPlaying(false);
      return;
    }
    const step = topic.steps[stepIdx];
    applySegment(step.segment);
    setStepIdx((i) => i + 1);
  };

  const runRevisionSample = () => {
    if (!topic.revisions.length) return;
    const rev = topic.revisions[revIdx % topic.revisions.length];
    const seg: Segment = { ...rev.segment, id: nextIdRef.current++, ts: Date.now() % 600_000 };
    applySegment(seg);
    setRevIdx((i) => i + 1);
    notify(`수정 발언 반영: "${seg.text}"`);
  };

  const submitCustom = () => {
    const t = customText.trim();
    if (!t) return;
    const seg: Segment = {
      id: nextIdRef.current++,
      ts: (transcript.at(-1)?.ts ?? 0) + 15_000,
      speaker: topic.participants[0] ?? '서연',
      text: t,
    };
    applySegment(seg);
    setCustomText('');
  };

  // 자동 재생: 2.2초마다 다음 발언을 흘려보내 도식이 채워지는 과정을 보여 준다.
  useEffect(() => {
    if (!playing) return;
    if (stepIdx >= topic.steps.length) {
      setPlaying(false);
      return;
    }
    const delay = stepIdx === 0 ? 500 : 2200;
    const t = window.setTimeout(() => nextStep(), delay);
    return () => clearTimeout(t);
  }, [playing, stepIdx, topicId]);

  const onSelectEvidence = (target: ResultEvidenceTarget) => {
    setEvidence((prev) => ({
      itemId: target.itemId,
      label: target.label,
      segIds: target.segIds,
      idx: target.segIds.length - 1,
      tick: (prev?.tick ?? 0) + 1,
    }));
  };

  const stepEvidence = (delta: -1 | 1) => {
    setEvidence((prev) => {
      if (!prev || prev.segIds.length <= 1) return prev;
      return { ...prev, idx: (prev.idx + delta + prev.segIds.length) % prev.segIds.length, tick: prev.tick + 1 };
    });
  };

  const doneDemo = stepIdx >= topic.steps.length;
  const activeRev = topic.revisions.length ? topic.revisions[revIdx % topic.revisions.length] : undefined;
  const lastCaption =
    stepIdx > 0
      ? topic.steps[Math.min(stepIdx, topic.steps.length) - 1].caption
      : '회의가 시작되어 주제에 맞는 빈 도식 뼈대가 준비되었습니다. [회의 재생] 또는 [다음 발언]을 눌러 보세요.';

  return (
    <AppShell
      variant="section"
      topNav={
        <TopNav
          label="도담이 범용 결과 도식 프로토타입"
          heading={
            <HStack gap={2} vAlign="center">
              <Dodami mood={playing ? 'thinking' : doneDemo ? 'happy' : 'listening'} size={34} />
              <Heading level={3} accessibilityLevel={1}>
                도담이
              </Heading>
              <Token size="sm" color="green" label="범용 결과 도식 시연" />
            </HStack>
          }
          endContent={
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text type="supporting" color="secondary" hasTabularNumbers>
                발언 {stepIdx}/{topic.steps.length}
              </Text>
              {playing ? (
                <Button size="sm" icon={<Icon icon={PauseIcon} />} label="일시정지" onClick={() => setPlaying(false)} />
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Icon icon={PlayIcon} />}
                  label={doneDemo ? '다시 재생' : '회의 재생'}
                  onClick={() => {
                    if (doneDemo) {
                      resetFor(topic);
                      window.setTimeout(() => setPlaying(true), 60);
                    } else {
                      setPlaying(true);
                    }
                  }}
                />
              )}
              <Button size="sm" icon={<Icon icon={ForwardIcon} />} label="다음 발언" isDisabled={doneDemo || playing} onClick={nextStep} />
              {activeRev && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Icon icon={PencilSquareIcon} />}
                  label={activeRev.label}
                  isDisabled={stepIdx < 2 || playing}
                  onClick={runRevisionSample}
                />
              )}
              <Button size="sm" variant="ghost" icon={<Icon icon={ArrowPathIcon} />} label="처음부터" onClick={() => resetFor(topic)} />
              <Button size="sm" variant="ghost" label="실제 도담이 열기" onClick={() => (window.location.href = '/')} />
            </HStack>
          }
        />
      }
    >
      <Layout
        header={
          <LayoutHeader hasDivider padding={3}>
            <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
              <HStack gap={2} vAlign="center" wrap="wrap">
                <SegmentedControl value={topic.id} onChange={selectTopic} label="시연 주제 선택" size="sm">
                  {DEMO_TOPICS.map((t) => (
                    <SegmentedControlItem key={t.id} value={t.id} label={t.label} />
                  ))}
                </SegmentedControl>
                <Text type="supporting" color="secondary">
                  {topic.participants.join(' · ')}
                </Text>
              </HStack>
              <Text type="supporting" color="secondary">
                {lastCaption}
              </Text>
            </HStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <div className="m5-split">
              <section className="m5-region m5-board rb-demo-board" aria-label="실시간 결과 도식">
                <div className="m5-board-body">
                  <ResultBoard
                    sheet={result}
                    activeItemId={evidence?.itemId}
                    onSelectEvidence={onSelectEvidence}
                    onExported={(name) => notify(`결과 이미지를 저장했습니다: ${name}`)}
                  />
                </div>
              </section>

              <section className="m5-region m5-trans rb-demo-trans" aria-label="실시간 자막">
                <Toolbar
                  label="실시간 자막"
                  dividers={['top']}
                  startContent={
                    <HStack gap={2} vAlign="center">
                      <Heading level={3}>실시간 자막</Heading>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {transcript.length}개 발언
                      </Text>
                    </HStack>
                  }
                  endContent={
                    evidence ? (
                      <HStack gap={1} vAlign="center" className="tl-ev-bar">
                        <Token size="sm" color="blue" label={`근거: ${evidence.label}`} />
                        {evidence.segIds.length > 1 && (
                          <>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              {evidence.idx + 1}/{evidence.segIds.length}
                            </Text>
                            <Button size="sm" variant="ghost" icon={<Icon icon={ChevronLeftIcon} />} label="이전" onClick={() => stepEvidence(-1)} />
                            <Button size="sm" variant="ghost" icon={<Icon icon={ChevronRightIcon} />} label="다음" onClick={() => stepEvidence(1)} />
                          </>
                        )}
                        <Button size="sm" variant="ghost" icon={<Icon icon={XMarkIcon} />} label="해제" onClick={() => setEvidence(null)} />
                      </HStack>
                    ) : (
                      <Text type="supporting" color="secondary">
                        위 결과 도식의 항목을 클릭하면 근거 자막이 강조됩니다
                      </Text>
                    )
                  }
                />
                <TranscriptList
                  transcript={transcript}
                  interim={null}
                  participants={topic.participants}
                  wakeIds={new Set()}
                  lastSentId={transcript.at(-1)?.id ?? 0}
                  highlightIds={evidence?.segIds}
                  focusSegId={evidence ? evidence.segIds[evidence.idx] : undefined}
                  focusTick={evidence?.tick}
                  emptyText={`상단의 [회의 재생] 또는 [다음 발언]을 눌러 "${topic.title}" 시연을 시작해 보세요.`}
                />
              </section>
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider padding={3}>
            <HStack gap={2} vAlign="center">
              <div className="m5-cmd">
                <TextInput
                  label="직접 발언 입력"
                  isLabelHidden
                  value={customText}
                  onChange={setCustomText}
                  onEnter={submitCustom}
                  placeholder={
                    activeRev
                      ? `직접 발언 입력 테스트 (예: "${activeRev.segment.text}")`
                      : '직접 발언 입력 테스트'
                  }
                  width="100%"
                />
              </div>
              <Button variant="secondary" label="발언 반영" isDisabled={!customText.trim()} onClick={submitCustom} />
            </HStack>
          </LayoutFooter>
        }
      />
    </AppShell>
  );
}
