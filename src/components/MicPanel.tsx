// 마이크 권한 상태, 요청 버튼, 입력 레벨 테스트, 문제별 안내 (Astryx 부품)
import { Banner, Button, Card, List, ProgressBar, StatusDot, Text } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { useEffect, useRef, useState } from 'react';
import { MIC_HELP, queryMicPermission, requestMic, startLevelMeter, watchMicPermission, type MicCheck, type MicPermission } from '../lib/mic';

const PERM_LABEL: Record<MicPermission, string> = {
  granted: '허용됨',
  denied: '거부됨',
  prompt: '아직 묻지 않음',
  unknown: '확인 전',
};

const PERM_DOT: Record<MicPermission, 'success' | 'error' | 'warning' | 'neutral'> = {
  granted: 'success',
  denied: 'error',
  prompt: 'warning',
  unknown: 'neutral',
};

export function MicPanel({ onReady }: { onReady: (ready: boolean) => void }) {
  const [perm, setPerm] = useState<MicPermission>('unknown');
  const [check, setCheck] = useState<MicCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const stopMeter = useRef<(() => void) | null>(null);

  const runCheck = async () => {
    setChecking(true);
    stopMeter.current?.();
    stopMeter.current = null;
    const r = await requestMic(true);
    setCheck(r);
    setChecking(false);
    onReady(r.ok);
    setPerm(await queryMicPermission());
    if (r.ok && r.stream) {
      setPeak(0);
      stopMeter.current = startLevelMeter(r.stream, (l) => {
        setLevel(l);
        setPeak((p) => Math.max(p, l));
      });
    }
  };

  useEffect(() => {
    let alive = true;
    queryMicPermission().then((p) => {
      if (!alive) return;
      setPerm(p);
      // 이미 허용되어 있으면 권한 창 없이 바로 테스트를 시작한다.
      if (p === 'granted') void runCheck();
    });
    // 사이트 설정에서 권한을 바꾸면 바로 다시 확인한다.
    const unwatch = watchMicPermission((p) => {
      setPerm(p);
      if (p === 'granted') void runCheck();
      else if (p === 'denied') {
        stopMeter.current?.();
        stopMeter.current = null;
        setCheck({ ok: false, problem: 'denied' });
        onReady(false);
      }
    });
    return () => {
      alive = false;
      unwatch();
      stopMeter.current?.();
    };
  }, []);

  const help = check && !check.ok && check.problem ? MIC_HELP[check.problem] : null;

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <StatusDot variant={PERM_DOT[perm]} label={`마이크 권한 ${PERM_LABEL[perm]}`} />
          <Text weight="semibold">마이크 권한: {PERM_LABEL[perm]}</Text>
          {check?.ok && (
            <Text type="supporting" color="secondary" maxLines={1}>
              {check.deviceLabel || '기본 마이크'}
            </Text>
          )}
          <span className="spacer" />
          <Button
            size="sm"
            label={checking ? '확인 중…' : check ? '다시 확인' : perm === 'granted' ? '마이크 테스트' : '마이크 권한 요청'}
            isLoading={checking}
            onClick={() => void runCheck()}
          />
        </HStack>

        {check?.ok && (
          <VStack gap={1}>
            <ProgressBar label="마이크 입력 크기" isLabelHidden value={Math.round(level * 100)} variant={peak > 0.15 ? 'success' : 'accent'} />
            <Text type="supporting" color="secondary">
              {peak > 0.15 ? '소리가 잘 들어옵니다' : '말해 보세요. 막대가 움직이면 정상입니다.'}
            </Text>
          </VStack>
        )}

        {!check && perm !== 'granted' && (
          <Text type="supporting" color="secondary">
            회의 시작 전에 권한을 허용해 두세요. 버튼을 누르면 브라우저가 마이크 사용을 묻습니다.
          </Text>
        )}

        {help && (
          <Banner status="error" title={help.title} collapsible={false} description={check?.detail ? `오류: ${check.detail}` : undefined}>
            <List density="compact" listStyle="decimal">
              {help.steps.map((s) => (
                <ListItem key={s} label={s} />
              ))}
            </List>
          </Banner>
        )}
      </VStack>
    </Card>
  );
}
