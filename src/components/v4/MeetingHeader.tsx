// 시안 4 상단: Astryx TopNav(브랜드 + 동작 버튼)와 회의 목표 줄(LayoutHeader 안에 들어감)
import { Button, Icon, ProgressBar, StatusDot, Switch, Text, Token, TopNav } from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Dodami } from './Dodami';
import type { ParticipantProfile } from '../../../shared/types';
import { participantLabel } from '../../../shared/types';
import {
  ArrowDownTrayIcon,
  ArrowRightStartOnRectangleIcon,
  ClockIcon,
  CodeBracketIcon,
  ComputerDesktopIcon,
  FolderIcon,
  FlagIcon,
  ShieldCheckIcon,
  UserCircleIcon,
} from '@heroicons/react/24/outline';

export function MeetingTopNav(props: {
  busy: boolean;
  checking?: boolean;
  autoUpdate: boolean;
  nextAutoIn: number | null;
  pausedLabel?: string;
  aiLabel?: string;
  onAccount?: () => void;
  onCheck: () => void;
  onConclude: () => void;
  onSave: () => void;
  onExit: () => void;
}) {
  return (
    <TopNav
      label="도담이 회의"
      heading={
        <HStack gap={2} vAlign="center">
          {/* 도담이 캐릭터: 점검 중이면 조사하는 GIF, 생각 중이면 생각하는 얼굴, 평소엔 듣는 얼굴 */}
          <Dodami mood={props.checking ? 'investigating' : props.busy ? 'thinking' : 'listening'} size={36} className="brand-mark" />
          <Heading level={3} accessibilityLevel={1}>
            도담이
          </Heading>
          {props.aiLabel && (
            <Token
              size="sm"
              color={props.aiLabel.startsWith('Gemini') ? 'blue' : props.aiLabel.startsWith('로컬') ? 'teal' : 'gray'}
              label={props.aiLabel}
            />
          )}
        </HStack>
      }
      endContent={
        <HStack gap={2} vAlign="center" wrap="wrap">
          <HStack gap={1} vAlign="center" className="ai-state">
            <StatusDot
              variant={props.checking || props.busy ? 'accent' : props.pausedLabel ? 'warning' : props.autoUpdate ? 'success' : 'neutral'}
              label="도담이 상태"
              isPulsing={props.checking || props.busy}
            />
            <Text type="supporting" color="secondary">
              {props.checking
                ? '점검 중...'
                : props.busy
                  ? '도담이 생각 중'
                  : props.pausedLabel
                    ? props.pausedLabel
                    : props.autoUpdate
                      ? `다음 자동 반영 ${props.nextAutoIn ?? 0}초 후`
                      : '자동 반영 꺼짐'}
            </Text>
          </HStack>
          {props.onAccount && (
            <Button
              label={props.aiLabel?.startsWith('로컬') ? '로컬 LLM' : '계정'}
              tooltip={props.aiLabel ? `${props.aiLabel} 설정·계정 관리` : '계정 관리'}
              size="sm"
              variant="ghost"
              icon={<Icon icon={UserCircleIcon} />}
              onClick={props.onAccount}
            />
          )}
          <Button label="점검" size="sm" icon={<Icon icon={ShieldCheckIcon} />} onClick={props.onCheck} />
          <Button label="결론" size="sm" icon={<Icon icon={FlagIcon} />} onClick={props.onConclude} />
          <Button label="저장" size="sm" icon={<Icon icon={ArrowDownTrayIcon} />} onClick={props.onSave} />
          <Button label="나가기" size="sm" variant="ghost" icon={<Icon icon={ArrowRightStartOnRectangleIcon} />} onClick={props.onExit} />
        </HStack>
      }
    />
  );
}

export function GoalBar(props: {
  project?: { name: string; path: string; branch?: string; uiScreens?: string[] };
  goal: string;
  participants: string[];
  /** 참석자의 소속·직급. 있으면 머리말에 "이름(소속 직급)" 으로 보여 준다. */
  participantProfiles?: ParticipantProfile[];
  elapsed: string;
  score: number;
  statusLabel: string;
  statusTone: 'success' | 'warning' | 'error';
  checking?: boolean;
  autoUpdate: boolean;
  onToggleAuto: (v: boolean) => void;
}) {
  const pct = Math.round(Math.max(0, Math.min(100, props.score))); // 0~100
  return (
    <HStack gap={4} vAlign="center" wrap="wrap" className="goalbar">
      <VStack gap={1} className="goalbar-title">
        <HStack gap={2} vAlign="center">
          <Text type="supporting" color="secondary" weight="medium" className="nowrap">
            회의 목표
          </Text>
          <Heading level={2} maxLines={1}>
            {props.goal || '(목표 미입력)'}
          </Heading>
        </HStack>
        {(props.project || props.participants.length > 0) && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            {props.project && <Token size="sm" color="gray" icon={<Icon icon={FolderIcon} size="xsm" />} label={props.project.name} description={props.project.path} />}
            {props.project?.branch && (
              <Token size="sm" color="green" icon={<Icon icon={CodeBracketIcon} size="xsm" />} label={props.project.branch} description="이 회의의 git 브랜치" />
            )}
            {props.project?.uiScreens && props.project.uiScreens.length > 0 && (
              <Token
                size="sm"
                color="teal"
                icon={<Icon icon={ComputerDesktopIcon} size="xsm" />}
                label={`현재 화면 ${props.project.uiScreens.length}개 분석됨`}
                description={props.project.uiScreens.join('\n')}
              />
            )}
            {props.participants.length > 0 && (
              <Text type="supporting" color="secondary" className="goalbar-people">
                {props.participantProfiles?.length ? props.participantProfiles.map(participantLabel).join(' · ') : props.participants.join(' · ')}
              </Text>
            )}
          </HStack>
        )}
      </VStack>
      <HStack gap={4} vAlign="center">
        <HStack gap={1} vAlign="center">
          <Icon icon={ClockIcon} size="sm" color="secondary" />
          <Text hasTabularNumbers>{props.elapsed}</Text>
        </HStack>
        <HStack gap={2} vAlign="center" className="goalbar-progress">
          {props.checking ? (
            <>
              <Dodami mood="investigating" size={28} />
              <Text weight="medium">점검 중...</Text>
              <ProgressBar label="방향성 점검 중" isLabelHidden value={pct} variant="accent" />
            </>
          ) : (
            <>
              <StatusDot variant={props.statusTone} label={props.statusLabel} />
              <Text weight="medium">
                {props.statusLabel} · <Text hasTabularNumbers weight="semibold">{pct}%</Text>
              </Text>
              <ProgressBar label="목표 진척도" isLabelHidden value={pct} variant={props.statusTone} />
            </>
          )}
        </HStack>
        <Switch label="자동 반영" value={props.autoUpdate} onChange={props.onToggleAuto} size="sm" labelPosition="start" />
      </HStack>
    </HStack>
  );
}
