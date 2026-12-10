// WhisperLiveKit(로컬 Whisper + 화자 분리) 서버 상태와 켜기·끄기 (시작 화면, 마이크 → 화자 구분 선택 시)
import { Banner, Button, Card, Spinner, StatusDot, Text } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { useEffect, useState } from 'react';
import type { WlkStatus } from '../../shared/types';

const LABEL: Record<WlkStatus['state'], string> = {
  ready: '준비됨',
  starting: '켜는 중',
  stopped: '꺼짐',
  missing: '설치 안 됨',
  error: '오류',
};

const DOT: Record<WlkStatus['state'], 'success' | 'warning' | 'neutral' | 'error'> = {
  ready: 'success',
  starting: 'warning',
  stopped: 'neutral',
  missing: 'error',
  error: 'error',
};

export function WhisperPanel({ onReady }: { onReady: (ready: boolean) => void }) {
  const [st, setSt] = useState<WlkStatus>();
  const [busy, setBusy] = useState(false);

  const load = async (path = '/api/wlk/status', method = 'GET') => {
    try {
      const r: WlkStatus = await fetch(path, { method }).then((x) => x.json());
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
    await load(`/api/wlk/${what}`, 'POST');
    setBusy(false);
  };

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          {st ? <StatusDot variant={DOT[st.state]} label={LABEL[st.state]} isPulsing={st.state === 'starting'} /> : <Spinner size="sm" />}
          <Text weight="semibold">화자 구분 음성 인식: {st ? LABEL[st.state] : '확인 중'}</Text>
          {st && (
            <Text type="supporting" color="secondary">
              Whisper {st.model} · 이 PC에서 처리
            </Text>
          )}
          <span className="spacer" />
          {st && (st.state === 'stopped' || st.state === 'error') && <Button size="sm" variant="primary" label="켜기" isLoading={busy} onClick={() => void act('start')} />}
          {st && (st.state === 'ready' || st.state === 'starting') && <Button size="sm" label="끄기" isLoading={busy} onClick={() => void act('stop')} />}
        </HStack>

        <Text type="supporting" color="secondary">
          {st?.state === 'ready'
            ? '마이크 하나로 녹음해도 목소리별로 "화자 1·2·3·4"를 나눕니다. 회의 화면에서 화자 번호에 참석자 이름을 연결하세요.'
            : st?.state === 'starting'
              ? (st.message ?? '모델을 불러오는 중입니다.')
              : '켜면 GPU 메모리를 씁니다. 회의가 끝나면 끄셔도 됩니다. 녹음은 밖으로 보내지 않습니다.'}
        </Text>

        {st?.state === 'missing' && (
          <Banner status="error" title="WhisperLiveKit 이 설치되어 있지 않습니다" collapsible={false} description={`README 의 "화자 구분 음성 인식" 설치 명령을 실행하세요. (${st.home})`} />
        )}
        {st?.state === 'error' && <Banner status="error" title={st.message ?? '음성 인식 서버 오류'} collapsible={false} description={st.log} />}
        {!st && <Banner status="warning" title="도담이 서버에 연결하지 못했습니다" collapsible={false} />}
      </VStack>
    </Card>
  );
}
