// 시작 화면. Astryx 폼 부품(TextInput·TextArea·SegmentedControl·Selector·Button)으로만 만든다.
import { Banner, Button, Card, Divider, SegmentedControl, SegmentedControlItem, Selector, Text, TextArea, TextInput, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Text';
import { useState } from 'react';
import type { AiMode, MeetingInfo, ProjectInfo, SessionSnapshot, SimPresetInfo } from '../../shared/types';
import { SAMPLE_MEETING } from '../lib/sample';
import type { Settings } from '../lib/settings';
import { MIC_HELP, requestMic, speechSupported } from '../lib/mic';
import { MicPanel } from './MicPanel';
import { ClaudeAuthBox } from './ClaudeAuthBox';
import { ProjectPicker } from './ProjectPicker';
import { Dodami } from './v4/Dodami';
import { Modal } from './Modals';
import { MockupDemo } from './v4/MockupDemo';

export type InputSource =
  | { kind: 'mic' }
  | { kind: 'replay'; script: string; speed: number }
  | { kind: 'sim'; preset: string; turns: number; model: string };

type SourceKind = InputSource['kind'];

export function StartScreen(props: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onStart: (meeting: MeetingInfo, input: InputSource, project?: { path: string; resume?: SessionSnapshot; uiFiles?: string[] }) => Promise<void>;
}) {
  const { settings, onSettings } = props;
  const [showMockupDemo, setShowMockupDemo] = useState(false);
  const [goal, setGoal] = useState('');
  const [agenda, setAgenda] = useState('');
  const [participants, setParticipants] = useState('');
  const [source, setSource] = useState<SourceKind>(speechSupported() ? 'mic' : 'replay');
  const [simPresets, setSimPresets] = useState<SimPresetInfo[]>([]);
  const [simPresetId, setSimPresetId] = useState('italy');
  const [simTurns, setSimTurns] = useState(12);
  const [simModel, setSimModel] = useState('sonnet');
  const [micReady, setMicReady] = useState(false);
  const [script, setScript] = useState(SAMPLE_MEETING.script);
  const [speed, setSpeed] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [project, setProject] = useState<ProjectInfo>();
  const [selectedUiFiles, setSelectedUiFiles] = useState<string[]>([]);
  const [resume, setResume] = useState<SessionSnapshot>();

  // 이어서 할 회의를 고르면 목표·안건·참석자를 그 회의 것으로 채운다.
  const chooseResume = (s: SessionSnapshot | undefined) => {
    setResume(s);
    if (!s) return;
    setGoal(s.meeting.goal);
    setAgenda(s.meeting.agenda.join('\n'));
    setParticipants(s.meeting.participants.join(', '));
  };

  const setProjectPath = (path: string) => {
    const recent = path ? [path, ...settings.recentProjects.filter((r) => r !== path)].slice(0, 5) : settings.recentProjects;
    onSettings({ ...settings, projectPath: path, recentProjects: recent });
  };

  const fillSample = () => {
    setGoal(SAMPLE_MEETING.goal);
    setAgenda(SAMPLE_MEETING.agenda.join('\n'));
    setParticipants(SAMPLE_MEETING.participants.join(', '));
    setSource('replay');
    setScript(SAMPLE_MEETING.script);
  };

  const applySimPreset = (p: SimPresetInfo) => {
    setSimPresetId(p.id);
    setSimTurns(p.defaultTurns);
    setGoal(p.goal);
    setAgenda(p.agenda.join('\n'));
    setParticipants(p.personas.map((x) => x.name).join(', '));
  };

  // AI 가상 회의를 고르면 프리셋 목록을 불러온다. 이미 목표나 프로젝트를 적어 둔 상태면 입력 내용을 유지하는 'custom'을 기본으로 둔다.
  const chooseSim = async () => {
    setSource('sim');
    // 도식이 대화를 따라 자라야 하므로 자동 갱신을 켠다.
    if (!settings.autoUpdate) onSettings({ ...settings, autoUpdate: true });
    try {
      const list = (await fetch('/api/sim/presets').then((r) => r.json())) as SimPresetInfo[];
      setSimPresets(list);
      if (goal.trim() || project) {
        setSimPresetId('custom');
        setSimTurns(12);
        return;
      }
      const picked = list.find((p) => p.id === simPresetId) ?? list[0];
      if (picked) applySimPreset(picked);
    } catch {
      setError('가상 회의 설정을 불러오지 못했습니다. 서버가 켜져 있는지 확인하세요.');
    }
  };

  const activeSimPreset = simPresetId === 'custom' ? undefined : (simPresets.find((p) => p.id === simPresetId) ?? simPresets[0]);
  const customNames = participants.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);

  const chooseSource = (v: string) => {
    if (v === 'sim') void chooseSim();
    else setSource(v as SourceKind);
  };

  const start = async () => {
    setBusy(true);
    setError('');
    if (source === 'mic' && !micReady) {
      const r = await requestMic();
      if (!r.ok) {
        setError(`마이크를 쓸 수 없어 시작하지 못했습니다: ${MIC_HELP[r.problem ?? 'other'].title}. 아래 안내를 확인하거나 녹취 재생으로 시험해 보세요.`);
        setBusy(false);
        return;
      }
    }
    try {
      await props.onStart(
        {
          goal: goal.trim(),
          agenda: agenda.split('\n').map((s) => s.trim()).filter(Boolean),
          participants: participants.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
        },
        source === 'mic'
          ? { kind: 'mic' }
          : source === 'sim'
            ? { kind: 'sim', preset: simPresetId, turns: simTurns, model: simModel }
            : { kind: 'replay', script, speed },
        project ? { path: project.path, resume, uiFiles: selectedUiFiles.length ? selectedUiFiles : undefined } : undefined,
      );
    } catch (e: any) {
      setError(e?.message ?? String(e));
      setBusy(false);
    }
  };

  const setMode = (aiMode: AiMode) => onSettings({ ...settings, aiMode });

  return (
    <div className="start">
      <Card padding={8} elevation="med" width="min(760px, 100%)">
        <VStack gap={6}>
          <HStack gap={4} vAlign="center">
            <Dodami mood={busy ? 'thinking' : 'body'} size={80} />
            <VStack gap={1}>
              <Heading level={1}>도담이</Heading>
              <Text color="secondary">회의를 듣고 도식으로 보여 주고, 방향을 되묻고, 결론을 고르게 돕습니다.</Text>
            </VStack>
          </HStack>

          <ProjectPicker
            path={settings.projectPath}
            recent={settings.recentProjects}
            goal={goal}
            agenda={agenda}
            selectedUiFiles={selectedUiFiles}
            onUiFiles={setSelectedUiFiles}
            onPath={setProjectPath}
            onInfo={setProject}
            resume={resume}
            onResume={chooseResume}
          />

          <Divider />

          <VStack gap={4}>
            <TextInput label="회의 목표" description="방향성 판단의 기준이 됩니다" value={goal} onChange={setGoal} placeholder="예: 3분기 마케팅 채널 2개 확정" hasAutoFocus width="100%" />
            <div className="start-two">
              <TextArea label="안건" isOptional description="한 줄에 하나" rows={3} value={agenda} onChange={setAgenda} placeholder={'가입 단계 줄이기\n소셜 로그인 범위'} width="100%" />
              <TextArea label="참석자" isOptional description="쉼표로 구분 · 화자 버튼이 생깁니다" rows={3} value={participants} onChange={setParticipants} placeholder="지은, 민수, 하린" width="100%" />
            </div>
          </VStack>

          <Divider />

          <VStack gap={3}>
            <Text type="label">음성 입력</Text>
            <SegmentedControl value={source} onChange={chooseSource} label="음성 입력" layout="fill">
              <SegmentedControlItem value="mic" label={speechSupported() ? '마이크' : '마이크 (Chrome/Edge 필요)'} />
              <SegmentedControlItem value="replay" label="녹취 재생 (테스트)" />
              <SegmentedControlItem value="sim" label="AI 가상 회의" />
            </SegmentedControl>

            {source === 'mic' && <MicPanel onReady={setMicReady} />}

            {source === 'sim' && (
              <Card variant="muted" padding={4}>
                <VStack gap={3}>
                  <Selector
                    label="가상 회의 시나리오"
                    value={simPresetId}
                    onChange={(v) => {
                      if (v === 'custom') {
                        setSimPresetId('custom');
                        setSimTurns(12);
                        return;
                      }
                      const found = simPresets.find((p) => p.id === v);
                      if (found) applySimPreset(found);
                    }}
                    options={[
                      { value: 'custom', label: '현재 입력한 목표·안건·참고 프로젝트로 진행 (사용자 지정)' },
                      ...simPresets.map((p) => ({ value: p.id, label: p.label })),
                    ]}
                    width="100%"
                  />
                  <VStack gap={2}>
                    {simPresetId === 'custom' ? (
                      <HStack gap={2} wrap="wrap" vAlign="center">
                        <Text weight="semibold">참여 에이전트 {(customNames.length >= 2 ? customNames : ['서연', '민재', '지훈']).length}명:</Text>
                        {(customNames.length >= 2 ? customNames : ['서연', '민재', '지훈']).map((name, i) => (
                          <Token
                            key={name}
                            size="sm"
                            color="blue"
                            label={`${name} (${['기획·UX', '프론트·UI', '백엔드·알고리즘', 'QA·운영'][i % 4]})`}
                          />
                        ))}
                        {project && <Token size="sm" color="green" label={`참고: ${project.name}`} />}
                      </HStack>
                    ) : (
                      activeSimPreset && (
                        <HStack gap={2} wrap="wrap" vAlign="center">
                          <Text weight="semibold">참여 에이전트 {activeSimPreset.personas.length}명:</Text>
                          {activeSimPreset.personas.map((p) => (
                            <Token key={p.name} size="sm" color="blue" label={`${p.name} (${p.role})`} />
                          ))}
                        </HStack>
                      )
                    )}
                    <Text type="supporting" color="secondary">
                      {simPresetId === 'custom'
                        ? `위에서 입력한 목표("${goal.trim() || '미입력'}")와 안건${project ? `, 참고 프로젝트(${project.name})` : ''}을 바탕으로 에이전트들이 실제 회의를 진행합니다.`
                        : activeSimPreset?.description ?? 'AI 에이전트들이 회의를 진행합니다.'}{' '}
                      {settings.aiMode === 'claude'
                        ? '각 에이전트가 독립된 Claude CLI 세션을 하나씩 쓰고, 중간에 "도담아, 목업 만들어줘", "방향 잘 가고 있어?", "결론 정리해줘"를 직접 부릅니다.'
                        : '모의 AI 에서는 미리 써 둔 대화가 흘러갑니다. 실제 에이전트 대화는 AI 를 Claude CLI 로 바꾸세요.'}
                    </Text>
                  </VStack>
                  <HStack gap={3} wrap="wrap">
                    <Selector
                      label="발언 수"
                      value={String(simTurns)}
                      onChange={(v) => v && setSimTurns(Number(v))}
                      options={[9, 12, 16, 18, 24].map((n) => ({ value: String(n), label: `${n}번` }))}
                      width={140}
                    />
                    <TextInput label="에이전트 모델" value={simModel} onChange={setSimModel} isDisabled={settings.aiMode !== 'claude'} disabledMessage="Claude CLI 모드에서만 바꿀 수 있습니다" width={180} />
                  </HStack>
                </VStack>
              </Card>
            )}

            {source === 'replay' && (
              <VStack gap={3}>
                <Selector
                  label="재생 속도"
                  value={String(speed)}
                  onChange={(v) => v && setSpeed(Number(v))}
                  options={[1, 2, 4, 8].map((s) => ({ value: String(s), label: `${s}배속` }))}
                  width={140}
                />
                <TextArea label="대본" description={'"이름: 말" 한 줄에 하나'} rows={6} value={script} onChange={setScript} width="100%" />
              </VStack>
            )}
          </VStack>

          <Divider />

          <VStack gap={3}>
            <Text type="label">AI</Text>
            <SegmentedControl value={settings.aiMode} onChange={(v) => setMode(v as AiMode)} label="AI 엔진" layout="fill">
              <SegmentedControlItem value="claude" label="Claude CLI (구독 로그인, 추가 요금 없음)" />
              <SegmentedControlItem value="mock" label="모의 AI (화면 시험용)" />
            </SegmentedControl>
            {settings.aiMode === 'claude' && (
              <VStack gap={3}>
                <ClaudeAuthBox />
                <HStack gap={3} wrap="wrap" vAlign="end">
                  <TextInput label="진행 중 도식 모델" value={settings.liveModel} onChange={(v) => onSettings({ ...settings, liveModel: v })} width={180} />
                  <TextInput label="결론·목업 모델" value={settings.heavyModel} onChange={(v) => onSettings({ ...settings, heavyModel: v })} width={180} />
                  <VStack gap={1}>
                    <Text type="label">목업 스타일</Text>
                    <SegmentedControl value={settings.mockupEngine} onChange={(v) => onSettings({ ...settings, mockupEngine: v as Settings['mockupEngine'] })} label="목업 스타일">
                      <SegmentedControlItem value="blocks" label="컴포넌트 조합" />
                      <SegmentedControlItem value="astryx" label="Astryx" />
                      <SegmentedControlItem value="tailwind" label="Tailwind 자유형" />
                    </SegmentedControl>
                  </VStack>
                </HStack>
              </VStack>
            )}
          </VStack>

          {error && <Banner status="error" title="시작하지 못했습니다" description={error} collapsible={false} />}

          <HStack gap={2} vAlign="center" hAlign="between">
            <HStack gap={2} wrap="wrap">
              <Button variant="ghost" label="샘플 회의로 채우기" onClick={fillSample} />
              <Button variant="ghost" label="목업 시연" onClick={() => setShowMockupDemo(true)} />
            </HStack>
            <Button variant="primary" size="lg" label={busy ? '준비 중…' : resume ? '이어서 회의 시작' : '회의 시작'} isLoading={busy} onClick={() => void start()} />
          </HStack>
          <Text type="supporting" color="secondary">
            회의 중 "도담아, …"라고 부르면 바로 반영합니다. 예: "도담아, 이 안건 바로 반영해줘", "도담아, 목업 만들어줘", "도담아, 결론 정리해줘"
          </Text>
        </VStack>
      </Card>
      {showMockupDemo && (
        <Modal title="목업 시연" wide onClose={() => setShowMockupDemo(false)}>
          <MockupDemo dialog />
        </Modal>
      )}
    </div>
  );
}
