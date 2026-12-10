// 도담이 로컬 음성 처리 서버(stt/server.py) 상태·모델 고르기 (시작 화면, 마이크 → 로컬 음성 처리 선택 시)
import { Banner, Button, Card, Selector, Spinner, StatusDot, Text } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { useEffect, useState } from 'react';
import type { SttStatus } from '../../shared/types';

const LABEL: Record<SttStatus['state'], string> = {
  ready: '준비됨',
  loading: '모델 불러오는 중',
  stopped: '꺼짐',
  missing: '설치 안 됨',
  error: '오류',
};

const DOT: Record<SttStatus['state'], 'success' | 'warning' | 'neutral' | 'error'> = {
  ready: 'success',
  loading: 'warning',
  stopped: 'neutral',
  missing: 'error',
  error: 'error',
};

const DIARIZATION = [
  { value: 'auto', label: '자동 (Nemotron → Sortformer → Pyannote)' },
  { value: 'nemotron', label: 'NVIDIA Nemotron-3-Diarization' },
  { value: 'sortformer', label: 'NVIDIA Streaming Sortformer 4spk v2' },
  { value: 'pyannote', label: 'Pyannote Community-1 (HF 토큰 필요)' },
  { value: 'off', label: '화자 구분 없이 자막만' },
];

export function SttPanel({
  model,
  diarization,
  onPick,
  onReady,
}: {
  model: string;
  diarization: string;
  onPick: (next: { sttModel?: string; sttDiarization?: string }) => void;
  onReady: (ready: boolean) => void;
}) {
  const [st, setSt] = useState<SttStatus>();
  const [busy, setBusy] = useState(false);

  const load = async (path = '/api/stt/status', body?: unknown) => {
    try {
      const r: SttStatus = await fetch(path, {
        method: body ? 'POST' : 'GET',
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      }).then((x) => x.json());
      setSt(r);
      onReady(r.state === 'ready');
    } catch {
      setSt(undefined);
      onReady(false);
    }
  };

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 2500);
    return () => clearInterval(t);
  }, []);

  const act = async (what: 'start' | 'stop') => {
    setBusy(true);
    await load(`/api/stt/${what}`, what === 'start' ? { model, diarization } : {});
    setBusy(false);
  };

  const options = (st?.models ?? [{ name: model, label: model }]).filter((m) => !m.benchOnly).map((m) => ({ value: m.name, label: m.label }));
  const running = st?.state === 'ready' || st?.state === 'loading';
  const modelChanged = st?.state === 'ready' && st.model !== model;

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {st ? <StatusDot variant={DOT[st.state]} label={LABEL[st.state]} isPulsing={st.state === 'loading'} /> : <Spinner size="sm" />}
          <Text weight="semibold">로컬 음성 처리 서버: {st ? LABEL[st.state] : '확인 중'}</Text>
          {st?.state === 'ready' && (
            <Text type="supporting" color="secondary">
              {st.modelLabel ?? st.model} · {st.device === 'cuda' ? 'GPU' : 'CPU'} {st.computeType} · {st.diarizationLabel ?? st.diarization}
              {st.gpu ? ` · GPU 메모리 ${st.gpu.usedMiB}/${st.gpu.totalMiB}MiB` : ''}
            </Text>
          )}
          <span className="spacer" />
          {st && !running && <Button size="sm" variant="primary" label="켜기" isLoading={busy} onClick={() => void act('start')} />}
          {modelChanged && <Button size="sm" variant="primary" label="모델 바꿔 다시 켜기" isLoading={busy} onClick={() => void act('start')} />}
          {st && running && <Button size="sm" label="끄기" isLoading={busy} onClick={() => void act('stop')} />}
        </HStack>

        <HStack gap={2} wrap="wrap">
          <Selector label="Whisper 모델" width={300} value={model} onChange={(v) => onPick({ sttModel: v ?? 'large-v3-turbo' })} options={options} />
          <Selector label="화자 구분" width={320} value={diarization} onChange={(v) => onPick({ sttDiarization: v ?? 'auto' })} options={DIARIZATION} />
        </HStack>

        <Text type="supporting" color="secondary">
          {st?.state === 'ready'
            ? '마이크 하나로 녹음해도 목소리별로 화자를 나눕니다. 회의 목표·안건·참석자 이름을 전문 용어 힌트로 넣어 인식률을 올립니다. 녹음은 이 PC 밖으로 나가지 않습니다.'
            : st?.state === 'loading'
              ? (st.message ?? '모델을 불러오는 중입니다.')
              : '켜면 GPU 메모리를 씁니다(8GB GPU 는 INT8 로 돕니다). 회의가 끝나면 끄셔도 됩니다.'}
        </Text>

        {st?.state === 'missing' && (
          <Banner status="error" title="파이썬 환경이 없습니다" collapsible={false} description={`${st.message ?? ''} (README "로컬 음성 처리 서버" 참고)`} />
        )}
        {st?.state === 'error' && <Banner status="error" title={st.message ?? '음성 처리 서버 오류'} collapsible={false} description={st.log} />}
        {st?.state === 'ready' && !!st.warnings?.length && (
          <Banner status="warning" title="쓸 수 없는 모델이 있어 대신 다른 것을 씁니다" collapsible description={st.warnings.join('\n')} />
        )}
        {!st && <Banner status="warning" title="도담이 서버에 연결하지 못했습니다" collapsible={false} />}
      </VStack>
    </Card>
  );
}
