// 회의 전 마이크 테스트 · 화자 사전 등록 (시작 화면, 입력 방식 = 마이크).
//
// 쓰는 순서: [테스트 시작] → 참석자들이 한 명씩 한두 마디 → [중지] → 나뉜 목소리를 들어 보고
// 참석자 이름을 고른다 → 고르는 즉시 그 목소리의 성문을 서버에서 받아 둔다.
// 받아 둔 성문은 회의를 시작할 때 함께 보내져, 회의 중에 같은 목소리를 그 이름으로 찾는다.
import { Banner, Button, Card, ProgressBar, Selector, StatusDot, Text } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { useEffect, useRef, useState } from 'react';
import { MicTest, type EnrollResult, type TestVoice } from '../lib/micTest';
import type { EnrolledVoice } from '../../shared/types';

/** 목소리 한 줄의 상태: 고른 이름과 등록 결과 */
interface Row {
  name: string;
  result?: EnrollResult;
  busy?: boolean;
}

export function MicTestPanel(props: {
  /** 위에서 입력한 참석자 이름들. 이 중에서 고른다. */
  participants: string[];
  /** 로컬 음성 처리 서버로 화자를 나눌 수 있는가 (micEngine === 'local' 이고 서버가 준비됨) */
  canSplit: boolean;
  /** 등록이 바뀔 때마다 알려 준다. 회의 시작할 때 그대로 보낸다. */
  onEnrolled: (voices: EnrolledVoice[]) => void;
}) {
  const { participants, canSplit } = props;
  const [state, setState] = useState<'connecting' | 'running' | 'stopped'>('stopped');
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [voices, setVoices] = useState<TestVoice[]>([]);
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [message, setMessage] = useState('');
  const testRef = useRef<MicTest | undefined>(undefined);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // 화면을 떠나면 마이크를 반드시 닫는다.
  useEffect(() => () => testRef.current?.dispose(), []);

  // 고른 이름과 등록 결과를 모아 위로 올린다. 같은 사람에 두 목소리를 붙여도 그대로 둔다
  // (참석자 4명인데 5명으로 나뉘는 경우가 있어서, 두 번호를 한 사람에 묶을 수 있어야 한다).
  const publish = (next: Record<number, Row>) => {
    const out: EnrolledVoice[] = [];
    for (const row of Object.values(next)) {
      if (row.name && row.result?.embedding) out.push({ name: row.name, embedding: row.result.embedding });
    }
    props.onEnrolled(out);
  };

  const begin = async () => {
    setMessage('');
    setVoices([]);
    setRows({});
    props.onEnrolled([]);
    setPeak(0);
    const test = new MicTest(
      {
        onLevel: (v) => {
          setLevel(v);
          setPeak((p) => Math.max(p, v));
        },
        onVoices: setVoices,
        onState: (s, msg) => {
          setState(s);
          if (msg) setMessage(msg);
        },
      },
      canSplit,
    );
    testRef.current = test;
    await test.start();
  };

  const finish = () => {
    testRef.current?.stop();
    setState('stopped');
  };

  /** 이름을 고르면 바로 그 목소리의 성문을 받아 둔다. */
  const choose = async (speakerId: number, name: string) => {
    const next = { ...rowsRef.current, [speakerId]: { name, busy: !!name } };
    setRows(next);
    if (!name) {
      publish(next);
      return;
    }
    const result = await (testRef.current?.enroll(speakerId, name) ?? Promise.resolve(undefined));
    const done = { ...rowsRef.current, [speakerId]: { name, result, busy: false } };
    setRows(done);
    publish(done);
  };

  const running = state === 'running' || state === 'connecting';
  const registered = Object.values(rows).filter((r) => r.name && r.result?.embedding).length;

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold">마이크 테스트</Text>
          {running ? <StatusDot variant="success" label="듣는 중" isPulsing /> : <StatusDot variant="neutral" label="꺼짐" />}
          <span className="spacer" />
          {running ? (
            <Button size="sm" label="중지" onClick={finish} />
          ) : (
            <Button size="sm" variant="primary" label={voices.length || peak ? '다시 테스트' : '테스트 시작'} onClick={() => void begin()} />
          )}
        </HStack>

        <Text type="supporting" color="secondary">
          {canSplit
            ? '회의 전에 참석자들이 한 명씩 한두 마디 해 보세요. 목소리를 나눠 보여 드리면, 들어 보고 이름을 연결해 두시면 됩니다. 연결해 둔 목소리는 회의 중에 자동으로 그 이름으로 표시됩니다.'
            : '마이크가 잘 들어오는지 음량으로 확인합니다. 목소리를 나눠 이름에 연결하려면 위 음성 인식을 "로컬 음성 처리 서버"로 두고 서버를 켜 주세요.'}
        </Text>

        {/* 음량 막대: 말할 때 움직이면 마이크가 살아 있는 것이다. */}
        <VStack gap={1}>
          <ProgressBar value={Math.min(100, Math.round(level * 400))} label="음량" />
          <Text type="supporting" color="secondary">
            {running
              ? peak > 0.02
                ? `소리가 잘 들어옵니다 (최대 ${Math.round(peak * 100)}%)`
                : '아직 소리가 들어오지 않습니다. 마이크를 확인하고 말해 보세요.'
              : peak > 0.02
                ? `마지막 테스트 최대 음량 ${Math.round(peak * 100)}%`
                : '테스트를 시작하면 여기에 음량이 보입니다.'}
          </Text>
        </VStack>

        {message && <Banner status="warning" title={message} collapsible={false} />}

        {canSplit && voices.length > 0 && (
          <VStack gap={2}>
            <Text type="label">나뉜 목소리 {voices.length}개 · 등록됨 {registered}명</Text>
            {voices.map((voice) => {
              const row = rows[voice.speakerId];
              const sample = voice.lines[voice.lines.length - 1]?.text ?? '';
              return (
                <Card key={voice.speakerId} padding={3}>
                  <VStack gap={2}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">{voice.label}</Text>
                      <Text type="supporting" color="secondary">
                        {voice.lines.length}번 말함 · {voice.seconds.toFixed(1)}초
                      </Text>
                      <span className="spacer" />
                      <Button size="sm" variant="ghost" label="들어보기" onClick={() => void testRef.current?.play(voice.speakerId)} />
                      <Selector
                        label={`${voice.label} 은 누구인가요`}
                        isLabelHidden
                        size="sm"
                        width={170}
                        placeholder="참석자 고르기"
                        value={row?.name ?? null}
                        onChange={(name) => void choose(voice.speakerId, name ?? '')}
                        options={[{ value: '', label: '(연결 안 함)' }, ...participants.map((p) => ({ value: p, label: p }))]}
                      />
                    </HStack>
                    {sample && (
                      <Text type="supporting" color="secondary" maxLines={2}>
                        “{sample}”
                      </Text>
                    )}
                    {row?.busy && <Text type="supporting">목소리를 등록하는 중…</Text>}
                    {row?.result?.embedding && (
                      <Text type="supporting" color="accent">
                        ✓ {row.name} 으로 등록했습니다 ({row.result.samples}개 구간 · {row.result.seconds}초)
                      </Text>
                    )}
                    {row?.result && !row.result.embedding && (
                      <Banner status="warning" title={row.result.message ?? '등록하지 못했습니다.'} collapsible={false} />
                    )}
                  </VStack>
                </Card>
              );
            })}
            {participants.length === 0 && <Banner status="warning" title="위에 참석자를 먼저 적어 주세요" description="적어 둔 참석자 중에서 고를 수 있습니다." collapsible={false} />}
          </VStack>
        )}

        {canSplit && running && voices.length === 0 && (
          <Text type="supporting" color="secondary">
            아직 나뉜 목소리가 없습니다. 한 분씩 두세 마디 말해 보세요 (한 사람당 {1}초 이상).
          </Text>
        )}
      </VStack>
    </Card>
  );
}
