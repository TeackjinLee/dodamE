// 시작 화면. Astryx 폼 부품(TextInput·TextArea·SegmentedControl·Selector·Button)으로만 만든다.
import { Banner, Button, Card, Divider, SegmentedControl, SegmentedControlItem, Selector, Spinner, Switch, Text, TextArea, TextInput, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Text';
import { useRef, useState } from 'react';
import type { AiMode, EnrolledVoice, MeetingInfo, OllamaModelInfo, ParticipantProfile, ProjectInfo, RoomInfo, SessionSnapshot, SimPresetInfo } from '../../shared/types';
import { SAMPLE_MEETING } from '../lib/sample';
import type { Settings } from '../lib/settings';
import { MIC_HELP, requestMic, speechSupported } from '../lib/mic';
import { MicPanel } from './MicPanel';
import { WhisperPanel } from './WhisperPanel';
import { MicTestPanel } from './MicTestPanel';
import { SttPanel } from './SttPanel';
import { AiAuthBox } from './ClaudeAuthBox';
import { OllamaBox } from './OllamaBox';
import { ProjectPicker } from './ProjectPicker';
import { Dodami } from './v4/Dodami';

/** 모델 고르기 목록. 각 CLI 가 받는 모델 이름 그대로 쓴다. */
const CLAUDE_MODEL_OPTIONS = [
  { value: 'haiku', label: 'haiku (가장 빠름)' },
  { value: 'sonnet', label: 'sonnet (균형)' },
  { value: 'opus', label: 'opus (가장 똑똑함)' },
];

const AGY_MODEL_OPTIONS = [
  { value: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (가장 빠름)' },
  { value: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (균형)' },
  { value: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (경량)' },
  { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (균형)' },
  { value: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (고성능)' },
  { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon (최고 성능)' },
];

const GEMINI_MODEL_OPTIONS = [
  { value: 'auto', label: 'auto (자동 선택 · 추천)' },
  { value: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (가장 빠름)' },
  { value: 'gemini-3.5-flash', label: 'gemini-3.5-flash (균형)' },
  { value: 'gemini-3.8-flash', label: 'gemini-3.8-flash (최신 Flash)' },
];

const DEFAULT_OLLAMA_OPTIONS = [
  { value: 'qwen3:8b', label: 'qwen3:8b (한국어·JSON 주력)' },
  { value: 'gemma3:latest', label: 'gemma3:latest (경량 다국어)' },
  { value: 'qwen3:4b', label: 'qwen3:4b (로컬 STT 동시 실행 추천)' },
  { value: 'exaone3.5:7.8b', label: 'exaone3.5:7.8b (한국어 특화)' },
];

export type InputSource =
  /** 타이핑 채팅. 초대 링크로 들어온 사람들과 같은 화면을 보며 함께 채팅한다 */
  | { kind: 'chat'; name: string }
  /** 진행자의 회의방에 초대 링크로 들어온 참여자 (AI 호출은 진행자 화면이 한다) */
  | { kind: 'guest'; roomId: string; name: string; room: RoomInfo }
  | {
      kind: 'mic';
      engine?: 'browser' | 'whisper' | 'local';
      /** 회의 전 마이크 테스트에서 등록해 둔 목소리. 'local' 엔진에서만 쓴다. */
      enrolled?: EnrolledVoice[];
    }
  | {
      kind: 'audio';
      audioId: string;
      name: string;
      durationSec: number;
      speed: number;
      audible: boolean;
      enrolled?: EnrolledVoice[];
    }
  | { kind: 'replay'; script: string; speed: number }
  | { kind: 'sim'; preset: string; turns: number; model: string };

type SourceKind = Exclude<InputSource['kind'], 'guest'>;

export function StartScreen(props: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onStart: (meeting: MeetingInfo, input: InputSource, project?: { path: string; resume?: SessionSnapshot; uiFiles?: string[] }) => Promise<void>;
}) {
  const { settings, onSettings } = props;
  const [goal, setGoal] = useState('');
  const [agenda, setAgenda] = useState('');
  const [people, setPeople] = useState<ParticipantProfile[]>([{ name: '', org: '', title: '' }]);
  const [source, setSource] = useState<SourceKind>('chat');
  const [simPresets, setSimPresets] = useState<SimPresetInfo[]>([]);
  const [simPresetId, setSimPresetId] = useState('italy');
  const [simTurns, setSimTurns] = useState(12);
  const [simModel, setSimModel] = useState(() =>
    settings.aiMode === 'agy'
      ? 'gemini-4-carbon-low'
      : settings.aiMode === 'gemini'
        ? 'gemini-3.5-flash'
        : settings.aiMode === 'ollama'
          ? settings.ollamaLiveModel || 'qwen3:8b'
          : 'sonnet',
  );
  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [micReady, setMicReady] = useState(false);
  /** 회의 전 마이크 테스트에서 등록한 목소리 */
  const [enrolled, setEnrolled] = useState<EnrolledVoice[]>([]);
  const [wlkReady, setWlkReady] = useState(false);
  const [sttReady, setSttReady] = useState(false);
  const engine = settings.micEngine;
  const [script, setScript] = useState(SAMPLE_MEETING.script);
  const [speed, setSpeed] = useState(2);
  const [audioFile, setAudioFile] = useState<{ id: string; name: string; durationSec: number; bytes: number } | null>(null);
  const [audioSpeed, setAudioSpeed] = useState(1);
  const [audioAudible, setAudioAudible] = useState(true);
  const [audioUploading, setAudioUploading] = useState(false);
  const [audioError, setAudioError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [project, setProject] = useState<ProjectInfo>();
  const [selectedUiFiles, setSelectedUiFiles] = useState<string[]>([]);
  const [resume, setResume] = useState<SessionSnapshot>();

  /** 이름을 적은 줄만 참석자로 센다. 빈 줄은 아직 안 채운 칸이다. */
  const filledPeople = people.filter((p) => p.name.trim());
  const participantNames = filledPeople.map((p) => p.name.trim());
  /** 소속·직급까지 다듬어 서버로 보낼 형태로 만든다. */
  const peoplePayload = () =>
    filledPeople.map((p) => ({ name: p.name.trim(), org: p.org?.trim() || undefined, title: p.title?.trim() || undefined }));
  const editPerson = (i: number, patch: Partial<ParticipantProfile>) => setPeople(people.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const addPerson = () => setPeople([...people, { name: '', org: '', title: '' }]);
  const removePerson = (i: number) => {
    const rest = people.filter((_, n) => n !== i);
    setPeople(rest.length ? rest : [{ name: '', org: '', title: '' }]);
  };
  /** 예전 회의나 프리셋처럼 이름만 있는 목록을 참석자 칸에 채운다. */
  const setPeopleFrom = (names: string[], profiles?: ParticipantProfile[]) => {
    const rows: ParticipantProfile[] = profiles?.length ? profiles : names.map((name) => ({ name }));
    setPeople(rows.length ? rows.map((p) => ({ name: p.name, org: p.org ?? '', title: p.title ?? '' })) : [{ name: '', org: '', title: '' }]);
  };

  // 이어서 할 회의를 고르면 목표·안건·참석자를 그 회의 것으로 채운다.
  const chooseResume = (s: SessionSnapshot | undefined) => {
    setResume(s);
    if (!s) return;
    setGoal(s.meeting.goal);
    setAgenda(s.meeting.agenda.join('\n'));
    setPeopleFrom(s.meeting.participants, s.meeting.participantProfiles);
  };

  const setProjectPath = (path: string) => {
    const recent = path ? [path, ...settings.recentProjects.filter((r) => r !== path)].slice(0, 5) : settings.recentProjects;
    onSettings({ ...settings, projectPath: path, recentProjects: recent });
  };

  const fillSample = () => {
    setGoal(SAMPLE_MEETING.goal);
    setAgenda(SAMPLE_MEETING.agenda.join('\n'));
    setPeopleFrom([], SAMPLE_MEETING.participants);
    setSource('replay');
    setScript(SAMPLE_MEETING.script);
  };

  const applySimPreset = (p: SimPresetInfo) => {
    setSimPresetId(p.id);
    setSimTurns(p.defaultTurns);
    setGoal(p.goal);
    setAgenda(p.agenda.join('\n'));
    setPeopleFrom([], p.personas.map((x) => ({ name: x.name, title: x.role })));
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
  const customNames = participantNames;

  const chooseSource = (v: string) => {
    if (v === 'sim') void chooseSim();
    else {
      if (v === 'audio' && !settings.autoUpdate) onSettings({ ...settings, autoUpdate: true });
      setSource(v as SourceKind);
    }
  };

  const fmtAudioDuration = (sec: number) => {
    const s = Math.max(0, Math.round(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}분 ${String(r).padStart(2, '0')}초`;
  };

  const uploadAudio = async (file: File) => {
    setAudioUploading(true);
    setAudioError('');
    setError('');
    try {
      const r = await fetch('/api/stt/decode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Filename': encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.message || `음성 변환 실패 (${r.status})`);
      setAudioFile(data);
      if (!goal.trim()) {
        const stem = String(data.name || file.name).replace(/\.[^.]+$/, '');
        setGoal(`${stem} 회의 정리`);
      }
    } catch (e: any) {
      setAudioError(e?.message ?? String(e));
    } finally {
      setAudioUploading(false);
    }
  };

  const start = async () => {
    setBusy(true);
    setError('');
    if (source === 'mic' && engine === 'local' && !sttReady) {
      setError('로컬 음성 처리 서버가 준비되지 않았습니다. [켜기]를 눌러 "준비됨"이 된 뒤에 시작하세요.');
      setBusy(false);
      return;
    }
    if (source === 'audio') {
      if (!sttReady) {
        setError('로컬 음성 처리 서버가 준비되지 않았습니다. 위에서 [켜기]를 눌러 "준비됨"이 된 뒤에 시작하세요.');
        setBusy(false);
        return;
      }
      if (!audioFile) {
        setError('먼저 음성 파일(.m4a, .wav, .mp3, .zip 등)을 선택해 주세요.');
        setBusy(false);
        return;
      }
    }
    if (source === 'mic' && engine === 'whisper' && !wlkReady) {
      setError('화자 구분 음성 인식 서버가 아직 준비되지 않았습니다. [켜기]를 누르고 "준비됨"이 될 때까지 기다려 주세요.');
      setBusy(false);
      return;
    }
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
          participants: participantNames,
          participantProfiles: peoplePayload(),
        },
        source === 'chat'
          ? { kind: 'chat', name: settings.myName.trim() || '진행자' }
          : source === 'mic'
            ? { kind: 'mic', engine, enrolled: engine === 'local' && enrolled.length ? enrolled : undefined }
            : source === 'audio'
              ? {
                  kind: 'audio',
                  audioId: audioFile!.id,
                  name: audioFile!.name,
                  durationSec: audioFile!.durationSec,
                  speed: audioSpeed,
                  audible: audioAudible,
                  enrolled: enrolled.length ? enrolled : undefined,
                }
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

  const isAgy = settings.aiMode === 'agy';
  const isGemini = settings.aiMode === 'gemini';
  const isOllama = settings.aiMode === 'ollama';
  const isRealAi = settings.aiMode === 'claude' || isAgy || isGemini || isOllama;

  const ollamaModelOptions = (() => {
    if (!ollamaModels.length) return DEFAULT_OLLAMA_OPTIONS;
    const opts = ollamaModels.map((m) => ({
      value: m.name,
      label: `${m.name}${m.sizeGb ? ` (${m.sizeGb}GB · 설치됨)` : ' (설치됨)'}`,
    }));
    for (const cur of [settings.ollamaLiveModel, settings.ollamaHeavyModel]) {
      if (cur && !opts.some((o) => o.value === cur)) {
        opts.push({ value: cur, label: `${cur} (미설치)` });
      }
    }
    return opts;
  })();

  const handleOllamaModels = (models: OllamaModelInfo[]) => {
    setOllamaModels(models);
    if (!models.length) return;
    const names = new Set(models.map((m) => m.name));
    const preferred = models.find((m) => m.name.startsWith('qwen3'))?.name ?? models[0].name;
    const nextLive = names.has(settings.ollamaLiveModel) ? settings.ollamaLiveModel : preferred;
    const nextHeavy = names.has(settings.ollamaHeavyModel) ? settings.ollamaHeavyModel : preferred;
    if (nextLive !== settings.ollamaLiveModel || nextHeavy !== settings.ollamaHeavyModel) {
      onSettings({ ...settings, ollamaLiveModel: nextLive, ollamaHeavyModel: nextHeavy });
    }
    if (settings.aiMode === 'ollama' && !names.has(simModel)) {
      setSimModel(preferred);
    }
  };

  const modelOptions = isAgy ? AGY_MODEL_OPTIONS : isGemini ? GEMINI_MODEL_OPTIONS : isOllama ? ollamaModelOptions : CLAUDE_MODEL_OPTIONS;
  const engineLabel = isAgy ? 'Antigravity(agy)' : isGemini ? 'Gemini CLI' : isOllama ? '로컬 LLM(Ollama)' : 'Claude CLI';

  const setMode = (aiMode: AiMode) => {
    onSettings({ ...settings, aiMode });
    if (aiMode === 'agy' && !AGY_MODEL_OPTIONS.some((o) => o.value === simModel)) {
      setSimModel('gemini-4-carbon-low');
    } else if (aiMode === 'gemini' && !GEMINI_MODEL_OPTIONS.some((o) => o.value === simModel)) {
      setSimModel('gemini-3.5-flash');
    } else if (aiMode === 'ollama' && !ollamaModelOptions.some((o) => o.value === simModel)) {
      setSimModel(ollamaModelOptions[0]?.value ?? 'qwen3:8b');
    } else if (aiMode === 'claude' && !CLAUDE_MODEL_OPTIONS.some((o) => o.value === simModel)) {
      setSimModel('sonnet');
    }
  };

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
            <TextArea label="안건" isOptional description="한 줄에 하나" rows={3} value={agenda} onChange={setAgenda} placeholder={'가입 단계 줄이기\n소셜 로그인 범위'} width="100%" />
            <VStack gap={2}>
              <VStack gap={0}>
                <Text type="label">참석자 · Optional</Text>
                <Text type="supporting" color="secondary">
                  이름만 적어도 됩니다 · 화자 버튼이 생기고, 소속·직급을 적으면 AI 가 그 입장까지 고려합니다
                </Text>
              </VStack>
              {people.map((person, i) => (
                <HStack key={i} gap={2} vAlign="center" wrap="wrap">
                  <TextInput label="이름" isLabelHidden placeholder="이름 (예: 지은)" value={person.name} onChange={(v) => editPerson(i, { name: v })} width={160} />
                  <TextInput label="소속" isLabelHidden placeholder="소속 (예: 디자인팀)" value={person.org ?? ''} onChange={(v) => editPerson(i, { org: v })} width={200} />
                  <TextInput label="직급" isLabelHidden placeholder="직급 (예: 팀장)" value={person.title ?? ''} onChange={(v) => editPerson(i, { title: v })} width={160} />
                  <Button size="sm" variant="ghost" label="삭제" onClick={() => removePerson(i)} />
                </HStack>
              ))}
              <HStack>
                <Button size="sm" variant="ghost" label="+ 참석자 추가" onClick={addPerson} />
              </HStack>
            </VStack>
          </VStack>

          <Divider />

          <VStack gap={3}>
            <Text type="label">입력 방식</Text>
            <SegmentedControl value={source} onChange={chooseSource} label="입력 방식" layout="fill">
              <SegmentedControlItem value="chat" label="채팅 (타이핑)" />
              <SegmentedControlItem value="mic" label={speechSupported() ? '마이크' : '마이크 (Chrome/Edge 필요)'} />
              <SegmentedControlItem value="audio" label="음성 파일 (로컬 STT)" />
              <SegmentedControlItem value="replay" label="대본 재생" />
              <SegmentedControlItem value="sim" label="AI 가상 회의" />
            </SegmentedControl>

            {source === 'chat' && (
              <VStack gap={2}>
                <TextInput
                  label="내 이름"
                  description="채팅에 이 이름으로 표시됩니다"
                  value={settings.myName}
                  onChange={(v) => onSettings({ ...settings, myName: v })}
                  placeholder="예: 지은"
                  width={240}
                />
                <Text type="supporting" color="secondary">
                  회의를 시작하면 초대 링크가 생깁니다. 링크로 들어온 사람들도 같은 도식·목업 화면을 보며 채팅으로 함께 만들 수 있습니다.
                </Text>
              </VStack>
            )}

            {source === 'mic' && (
              <VStack gap={3}>
                <SegmentedControl value={engine} onChange={(v) => onSettings({ ...settings, micEngine: v as Settings['micEngine'] })} label="인식 엔진" layout="fill">
                  <SegmentedControlItem value="browser" label="브라우저 인식 (화자 직접 선택)" />
                  <SegmentedControlItem value="whisper" label="WhisperLiveKit · 화자 구분" />
                  <SegmentedControlItem value="local" label="로컬 음성 처리 · 모델 선택" />
                </SegmentedControl>
                {engine === 'whisper' && <WhisperPanel onReady={setWlkReady} />}
                {engine === 'local' && (
                  <SttPanel
                    model={settings.sttModel}
                    diarization={settings.sttDiarization}
                    onPick={(next) => onSettings({ ...settings, ...next })}
                    onReady={setSttReady}
                  />
                )}
                <MicPanel onReady={setMicReady} />
                <MicTestPanel participants={participantNames} canSplit={engine === 'local' && sttReady} onEnrolled={setEnrolled} />
              </VStack>
            )}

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
                      {isRealAi
                        ? `각 에이전트가 독립된 ${engineLabel} 세션을 하나씩 쓰고, 중간에 "도담아, 목업 만들어줘", "방향 잘 가고 있어?", "결론 정리해줘"를 직접 부릅니다.`
                        : '모의 AI 에서는 미리 써 둔 대화가 흘러갑니다. 실제 에이전트 대화는 AI 를 Claude 또는 Gemini 로 바꾸세요.'}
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
                    <Selector
                      label="에이전트 모델"
                      value={simModel}
                      onChange={(v) => v && setSimModel(v)}
                      options={modelOptions}
                      isDisabled={!isRealAi}
                      disabledMessage="실제 AI 엔진(Claude · Gemini · 로컬 LLM) 모드에서만 바꿀 수 있습니다"
                      width={230}
                    />
                  </HStack>
                </VStack>
              </Card>
            )}

            {source === 'audio' && (
              <VStack gap={3}>
                <SttPanel
                  model={settings.sttModel}
                  diarization={settings.sttDiarization}
                  onPick={(next) => onSettings({ ...settings, ...next })}
                  onReady={setSttReady}
                />
                <Card variant="muted" padding={4}>
                  <VStack gap={3}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="audio/*,.m4a,.wav,.mp3,.ogg,.flac,.aac,.webm,.mp4,.zip"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void uploadAudio(f);
                      }}
                    />
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">음성 파일 업로드 (실시간 스트리밍 재현)</Text>
                      {audioFile && <Token size="sm" color="green" label={`준비됨 · ${fmtAudioDuration(audioFile.durationSec)}`} />}
                      <span className="spacer" />
                      <Button
                        size="sm"
                        variant={audioFile ? 'secondary' : 'primary'}
                        label={audioUploading ? '16kHz 변환 중…' : audioFile ? '다른 파일 선택' : '음성 파일 선택'}
                        isLoading={audioUploading}
                        onClick={() => fileInputRef.current?.click()}
                      />
                    </HStack>

                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => !audioUploading && fileInputRef.current?.click()}
                      onKeyDown={(e) => {
                        if (!audioUploading && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f && !audioUploading) void uploadAudio(f);
                      }}
                      style={{
                        border: '1.5px dashed var(--color-border)',
                        borderRadius: 'var(--radius-container)',
                        padding: '14px 16px',
                        cursor: audioUploading ? 'wait' : 'pointer',
                        background: 'var(--color-background-card, #ffffff)',
                      }}
                    >
                      {audioUploading ? (
                        <HStack gap={2} vAlign="center">
                          <Spinner size="sm" label="음성 변환 중" />
                          <Text type="supporting" color="secondary">
                            ffmpeg 으로 16kHz 모노 PCM 으로 변환하고 있습니다…
                          </Text>
                        </HStack>
                      ) : audioFile ? (
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text weight="medium">{audioFile.name}</Text>
                          <Text type="supporting" color="secondary">
                            {fmtAudioDuration(audioFile.durationSec)} · {(audioFile.bytes / 1024 / 1024).toFixed(1)} MB PCM
                          </Text>
                        </HStack>
                      ) : (
                        <Text type="supporting" color="secondary">
                          여기에 음성 파일(.m4a · .wav · .mp3 · .ogg · .zip 등)을 끌어 놓거나 클릭해서 고르세요. 실제 사람이 말하는 것처럼 로컬 음성 처리 서버로 스트리밍해 임시 자막·확정 자막·자동 화자 구분을 그대로 재현합니다.
                        </Text>
                      )}
                    </div>

                    <HStack gap={4} vAlign="end" wrap="wrap">
                      <Selector
                        label="스트리밍 속도"
                        value={String(audioSpeed)}
                        onChange={(v) => v && setAudioSpeed(Number(v))}
                        options={[
                          { value: '1', label: '1배속 (실제 말하는 속도)' },
                          { value: '2', label: '2배속' },
                          { value: '4', label: '4배속 (빠른 인식)' },
                          { value: '8', label: '8배속 (최대 속도)' },
                        ]}
                        width={210}
                      />
                      <VStack gap={1}>
                        <Switch
                          label="스피커로 소리 함께 듣기"
                          value={audioAudible && audioSpeed <= 2}
                          isDisabled={audioSpeed > 2}
                          onChange={setAudioAudible}
                          size="sm"
                        />
                        {audioSpeed > 2 && (
                          <Text type="supporting" color="secondary">
                            소리 재생은 2배속 이하에서만 지원합니다
                          </Text>
                        )}
                      </VStack>
                    </HStack>

                    {audioError && <Banner status="error" title="음성 파일을 읽지 못했습니다" description={audioError} collapsible={false} />}
                  </VStack>
                </Card>
              </VStack>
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
              <SegmentedControlItem value="claude" label="Claude CLI" />
              <SegmentedControlItem value="agy" label="Gemini (agy · 로그인)" />
              <SegmentedControlItem value="gemini" label="Gemini CLI (API 키)" />
              <SegmentedControlItem value="ollama" label="로컬 LLM (Ollama)" />
              <SegmentedControlItem value="mock" label="모의 AI" />
            </SegmentedControl>
            {isRealAi && (
              <VStack gap={3}>
                {isOllama ? (
                  <OllamaBox onModels={handleOllamaModels} />
                ) : (
                  <AiAuthBox provider={settings.aiMode as 'claude' | 'agy' | 'gemini'} />
                )}
                <HStack gap={3} wrap="wrap" vAlign="end">
                  <Selector
                    label="진행 중 도식 모델"
                    value={isAgy ? settings.agyLiveModel : isGemini ? settings.geminiLiveModel : isOllama ? settings.ollamaLiveModel : settings.liveModel}
                    onChange={(v) =>
                      v &&
                      onSettings(
                        isAgy
                          ? { ...settings, agyLiveModel: v }
                          : isGemini
                            ? { ...settings, geminiLiveModel: v }
                            : isOllama
                              ? { ...settings, ollamaLiveModel: v }
                              : { ...settings, liveModel: v },
                      )
                    }
                    options={modelOptions}
                    width={isAgy || isGemini || isOllama ? 240 : 180}
                  />
                  <Selector
                    label="결론·목업 모델"
                    value={isAgy ? settings.agyHeavyModel : isGemini ? settings.geminiHeavyModel : isOllama ? settings.ollamaHeavyModel : settings.heavyModel}
                    onChange={(v) =>
                      v &&
                      onSettings(
                        isAgy
                          ? { ...settings, agyHeavyModel: v }
                          : isGemini
                            ? { ...settings, geminiHeavyModel: v }
                            : isOllama
                              ? { ...settings, ollamaHeavyModel: v }
                              : { ...settings, heavyModel: v },
                      )
                    }
                    options={modelOptions}
                    width={isAgy || isGemini || isOllama ? 240 : 180}
                  />
                  <VStack gap={1}>
                    <Text type="label">목업 스타일</Text>
                    <SegmentedControl value={settings.mockupEngine} onChange={(v) => onSettings({ ...settings, mockupEngine: v as Settings['mockupEngine'] })} label="목업 스타일">
                      <SegmentedControlItem value="forms" label="Astryx 양식" />
                      <SegmentedControlItem value="astryx" label="Astryx 자유형" />
                      <SegmentedControlItem value="tailwind" label="Tailwind 자유형" />
                    </SegmentedControl>
                  </VStack>
                </HStack>
                {isOllama && settings.mockupEngine !== 'forms' && (
                  <Text type="supporting" color="secondary">
                    로컬 4B~8B 모델에서는 자유형 코드 생성보다 <b>Astryx 양식</b> 목업이 훨씬 빠르고 안정적으로 그려집니다.
                  </Text>
                )}
              </VStack>
            )}
          </VStack>

          {error && <Banner status="error" title="시작하지 못했습니다" description={error} collapsible={false} />}

          <HStack gap={2} vAlign="center" hAlign="between">
            <HStack gap={2} wrap="wrap">
              <Button variant="ghost" label="샘플 회의로 채우기" onClick={fillSample} />
            </HStack>
            <Button variant="primary" size="lg" label={busy ? '준비 중…' : resume ? '이어서 회의 시작' : '회의 시작'} isLoading={busy} onClick={() => void start()} />
          </HStack>
          <Text type="supporting" color="secondary">
            회의 중 "도담아, …"라고 부르면 바로 반영합니다. 예: "도담아, 이 안건 바로 반영해줘", "도담아, 목업 만들어줘", "도담아, 결론 정리해줘"
          </Text>
        </VStack>
      </Card>
    </div>
  );
}
