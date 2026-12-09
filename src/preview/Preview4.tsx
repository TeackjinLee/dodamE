// 시안 4 미리보기: 저장된 애견 쇼핑몰 회의 데이터로 회의 화면 틀과 부품만 띄워 본다 (/preview4.html).
// 서버·AI 는 부르지 않는다. 틀은 Meeting.tsx 와 같은 Astryx AppShell → Layout → LayoutPanel.
import { AppShell, Button, Icon, SegmentedControl, SegmentedControlItem, Text, TextInput, Toolbar } from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel, VStack } from '@astryxdesign/core/Layout';
import { BoltIcon, PauseIcon, SparklesIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import type { MockupSuggest, Segment } from '../../shared/types';
import type { MeetingFlowNode } from '../components/MeetingNode';
import { KanbanBoard } from '../components/v4/KanbanBoard';
import { GoalBar, MeetingTopNav } from '../components/v4/MeetingHeader';
import { MockupSheet } from '../components/v4/MockupSheet';
import { PanelResizer, usePanelRatio } from '../components/v4/PanelResizer';
import { DirectionStrip, SuggestRow } from '../components/v4/SuggestPanel';
import { TranscriptList } from '../components/v4/TranscriptList';
import graph from './sample-graph.json';
import mockupHtml from './sample-mockup.html?raw';
import transcript from './sample-transcript.json';

const nodes: MeetingFlowNode[] = (graph.nodes as any[]).map((n) => ({
  id: n.id,
  type: 'meeting',
  position: { x: 0, y: 0 },
  data: { kind: n.kind, label: n.label, detail: n.detail, parent: n.parent },
}));

const suggests: MockupSuggest[] = [
  { topic: '우리 아이 등록 화면', reason: '아이 프로필 등록 흐름이 여러 번 나왔습니다' },
  { topic: '상품 상세 화면', reason: '정기배송 주기 선택 위치를 정해야 합니다' },
];

export function Preview4() {
  const [sheet, setSheet] = useState(true);
  const [idx, setIdx] = useState(1);
  const [cmd, setCmd] = useState('');
  const [view, setView] = useState('cards');
  const panel = usePanelRatio('dodami-preview-ratio');
  const mockups = [
    { topic: '상품 목록', html: mockupHtml },
    { topic: '상품 목록 (수정)', html: mockupHtml },
  ];
  return (
    <AppShell variant="section" topNav={<MeetingTopNav busy={false} autoUpdate nextAutoIn={12} onCheck={() => {}} onConclude={() => {}} onSave={() => {}} onExit={() => {}} />}>
      <Layout
        header={
          <LayoutHeader hasDivider padding={4}>
            <GoalBar goal="애견 쇼핑몰 1차 오픈 범위·화면·일정 확정" participants={['한보람', '이도윤']} elapsed="06:40" score={90} statusLabel="목표로 가는 중" statusTone="success" autoUpdate onToggleAuto={() => {}} />
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <Layout
              header={
                <LayoutHeader padding={4} paddingBlockEnd={0}>
                  <DirectionStrip tone="warning" label="방향성 점검" message="" question="1차 오픈에 꼭 필요한 화면부터 확정할까요?" onOpen={() => {}} />
                </LayoutHeader>
              }
              content={
                <LayoutContent padding={0} isScrollable={false}>
                  <div className="m5-split">
                    <section className="m5-region m5-board">
                      <Toolbar
                        label="회의 도식 도구"
                        startContent={
                          <HStack gap={2} vAlign="center">
                            <Heading level={3}>회의 도식</Heading>
                            <Text type="supporting" color="secondary">{nodes.length}개</Text>
                          </HStack>
                        }
                        endContent={
                          <SegmentedControl value={view} onChange={setView} label="도식 보기 방식" size="sm">
                            <SegmentedControlItem value="cards" label="카드" />
                            <SegmentedControlItem value="graph" label="그래프" />
                          </SegmentedControl>
                        }
                      />
                      <div className="m5-board-body">
                        <KanbanBoard nodes={nodes} onEdit={(id) => alert(id)} busy={false} />
                      </div>
                    </section>
                    <section className="m5-region m5-trans">
                      <Toolbar
                        label="실시간 자막"
                        dividers={['top']}
                        startContent={
                          <HStack gap={2} vAlign="center">
                            <Heading level={3}>실시간 자막</Heading>
                            <Text type="supporting" color="secondary">{transcript.length}개 발언</Text>
                          </HStack>
                        }
                      />
                      <TranscriptList transcript={transcript as Segment[]} interim={null} participants={['한보람', '이도윤']} wakeIds={new Set([10, 32])} lastSentId={30} emptyText="" />
                    </section>
                  </div>
                </LayoutContent>
              }
              footer={
                <LayoutFooter hasDivider padding={3}>
                  <VStack gap={2}>
                    <SuggestRow suggests={suggests} onMake={() => setSheet(true)} />
                    <HStack gap={2} vAlign="center">
                      <Button icon={<Icon icon={PauseIcon} />} label="AI 대화 중" />
                      <div className="m5-cmd">
                        <TextInput label="도담이에게 지시" isLabelHidden startIcon={<Icon icon={SparklesIcon} />} value={cmd} onChange={setCmd} placeholder="도담이에게 지시 (비우면 지금 바로 반영)" width="100%" />
                      </div>
                      <Button variant="primary" icon={<Icon icon={BoltIcon} />} label="도담이 호출" />
                      {!sheet && <Button label="목업 펼치기" onClick={() => setSheet(true)} />}
                    </HStack>
                  </VStack>
                </LayoutFooter>
              }
            />
          </LayoutContent>
        }
        end={
          sheet ? (
            <LayoutPanel width={panel.width} hasDivider padding={0} isScrollable={false} label="목업">
              <PanelResizer ratio={panel.ratio} onRatio={panel.setRatio} onReset={panel.reset} />
              <MockupSheet mockups={mockups} index={idx} onIndex={setIdx} gen={null} onRevise={() => {}} onClose={() => setSheet(false)} />
            </LayoutPanel>
          ) : undefined
        }
      />
    </AppShell>
  );
}
