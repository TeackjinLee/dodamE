// 시안 4: 오른쪽 목업 패널. Astryx Layout(머리줄 / 미리보기 / 고칠 점 입력) 안에 버전 탭, 기기 전환, 전체 화면.
import { Button, EmptyState, Icon, IconButton, SegmentedControl, SegmentedControlItem, Tab, TabList, Text, TextInput } from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader, VStack } from '@astryxdesign/core/Layout';
import { ArrowsPointingInIcon, ArrowsPointingOutIcon, PencilIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';
import { Dodami } from './Dodami';
import { MockupDemo } from './MockupDemo';

export interface MockupGenState {
  topic: string;
  chars: number;
  revise: boolean;
}

export function MockupSheet(props: {
  mockups: { topic: string; html: string }[];
  index: number;
  onIndex: (i: number) => void;
  gen: MockupGenState | null;
  onRevise: (instruction: string) => void;
  onClose: () => void;
}) {
  const { mockups, index, gen } = props;
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [full, setFull] = useState(false);
  const [instr, setInstr] = useState('');
  const [showDemo, setShowDemo] = useState(false);
  const current = mockups[index];

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const submit = () => {
    const t = instr.trim();
    if (!t || gen) return;
    props.onRevise(t);
    setInstr('');
  };

  return (
    <div className={`ms ${full ? 'ms-full' : ''}`}>
      <Layout
        height="fill"
        header={
          <LayoutHeader hasDivider padding={3}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Heading level={3}>목업</Heading>
              {mockups.length > 0 && (
                <TabList value={String(index)} onChange={(v) => {
                  setShowDemo(false);
                  props.onIndex(Number(v));
                }} size="sm">
                  {mockups.map((m, i) => (
                    <Tab key={i} value={String(i)} label={`버전 ${i + 1}`} />
                  ))}
                </TabList>
              )}
              <span className="spacer" />
              <Button size="sm" label={showDemo ? '시연 닫기' : '디자인 시연'} onClick={() => setShowDemo(!showDemo)} />
              <SegmentedControl value={device} onChange={(v) => setDevice(v as 'desktop' | 'mobile')} label="미리보기 기기" size="sm">
                <SegmentedControlItem value="desktop" label="데스크톱" />
                <SegmentedControlItem value="mobile" label="휴대폰" />
              </SegmentedControl>
              <IconButton
                label={full ? '작게 보기' : '전체 화면'}
                tooltip={full ? '작게 보기 (Esc)' : '전체 화면'}
                icon={<Icon icon={full ? ArrowsPointingInIcon : ArrowsPointingOutIcon} />}
                variant="ghost"
                size="sm"
                onClick={() => setFull(!full)}
              />
              {!full && <IconButton label="목업 닫기" tooltip="목업 닫기" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={props.onClose} />}
            </HStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <div className={`ms-stage ${device}`}>
              {gen && !showDemo && (
                <VStack gap={2} hAlign="center" vAlign="center" className="ms-gen">
                  <Dodami mood="thinking" size={112} />
                  <div role="status">
                    <Text weight="semibold">
                      {gen.revise ? '목업 고치는 중' : '목업 만드는 중'}: {gen.topic}
                    </Text>
                  </div>
                  <Text type="supporting" color="secondary">
                    {gen.chars.toLocaleString()}자 작성
                  </Text>
                </VStack>
              )}
              {showDemo && <MockupDemo />}
              {!showDemo && !gen && current && (
                <div className="ms-frame">
                  {current.topic && (
                    <Text type="supporting" color="secondary" display="block" maxLines={1}>
                      {current.topic}
                    </Text>
                  )}
                  <iframe title="목업" sandbox="allow-scripts" srcDoc={current.html} />
                </div>
              )}
              {!showDemo && !gen && !current && (
                <EmptyState
                  icon={<Dodami mood="body" size={120} />}
                  title="아직 목업이 없습니다"
                  description={'"도담아, ○○ 화면 목업 만들어줘"라고 말하거나 아래 제안을 누르세요.'}
                />
              )}
            </div>
          </LayoutContent>
        }
        footer={
          current && !showDemo ? (
            <LayoutFooter hasDivider padding={3}>
              <HStack gap={2} vAlign="center">
                <TextInput
                  label="고칠 점"
                  isLabelHidden
                  startIcon={<Icon icon={PencilIcon} />}
                  value={instr}
                  onChange={setInstr}
                  onEnter={submit}
                  placeholder="고칠 점을 입력하세요 (예: 정기배송 버튼을 더 크게)"
                  isDisabled={!!gen}
                  width="100%"
                />
                <Button label="수정" variant="primary" onClick={submit} isDisabled={!!gen || !instr.trim()} />
              </HStack>
            </LayoutFooter>
          ) : undefined
        }
      />
    </div>
  );
}
