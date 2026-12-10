// 초대 링크(?join=방번호)로 들어온 참여자가 이름을 적고 회의방에 들어가는 화면.
import { Banner, Button, Card, Text, TextInput } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading } from '@astryxdesign/core/Text';
import { useEffect, useState } from 'react';
import type { RoomInfo } from '../../shared/types';
import { fetchRoom } from '../lib/room';
import { Dodami } from './v4/Dodami';

export function JoinScreen(props: { roomId: string; name: string; onName: (name: string) => void; onJoin: (room: RoomInfo, name: string) => void }) {
  const [room, setRoom] = useState<RoomInfo>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchRoom(props.roomId).then(setRoom, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [props.roomId]);

  const join = async () => {
    const name = props.name.trim();
    if (!name) return setError('이름을 적어 주세요. 채팅에 이 이름으로 표시됩니다.');
    setBusy(true);
    setError('');
    try {
      props.onJoin(await fetchRoom(props.roomId), name); // 들어가는 순간의 최신 상태로
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="start">
      <Card padding={8} maxWidth={560} width="100%">
        <VStack gap={5}>
          <HStack gap={3} vAlign="center">
            <Dodami mood="body" size={56} />
            <VStack gap={1}>
              <Heading level={1}>회의 참여</Heading>
              <Text color="secondary">같은 도식·목업 화면을 보며 채팅으로 함께 만듭니다.</Text>
            </VStack>
          </HStack>
          {room && (
            <Card variant="muted" padding={4}>
              <VStack gap={1}>
                <Text type="label">회의 목표</Text>
                <Text weight="semibold">{room.meeting.goal || '(목표 미입력)'}</Text>
                <Text type="supporting" color="secondary">
                  진행자 {room.hostName} · 지금 {room.people.length}명 접속
                </Text>
              </VStack>
            </Card>
          )}
          <TextInput label="내 이름" value={props.name} onChange={props.onName} onEnter={() => void join()} placeholder="예: 민수" width="100%" />
          {error && <Banner status="error" title="들어가지 못했습니다" description={error} collapsible={false} />}
          <HStack hAlign="end">
            <Button variant="primary" size="lg" label="들어가기" isLoading={busy} isDisabled={!room} onClick={() => void join()} />
          </HStack>
        </VStack>
      </Card>
    </div>
  );
}
