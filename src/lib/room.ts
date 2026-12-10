// 회의방 연결: 진행자와 참여자가 같이 쓴다 (서버 server/room.ts).
import type { MeetingInfo, RoomEvent, RoomInfo, RoomLive, RoomOpenResponse } from '../../shared/types';
import { postJson } from './api';

export function openRoom(meeting: MeetingInfo, hostName: string) {
  return postJson<RoomOpenResponse>('/api/room/open', { meeting, hostName, origin: window.location.origin });
}

export async function fetchRoom(roomId: string): Promise<RoomInfo> {
  const r = await fetch(`/api/room/${encodeURIComponent(roomId)}`);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body?.message ?? `회의방을 찾지 못했습니다 (${r.status})`);
  return body as RoomInfo;
}

export function sendChat(roomId: string, name: string, text: string) {
  return postJson(`/api/room/${encodeURIComponent(roomId)}/chat`, { name, text });
}

export function pushLive(roomId: string, key: string, live: RoomLive) {
  return postJson(`/api/room/${encodeURIComponent(roomId)}/live`, { key, live });
}

/** 회의방 이벤트를 받는다. 끊기면 브라우저가 알아서 다시 붙는다(EventSource). 돌려준 함수로 닫는다. */
export function listenRoom(roomId: string, who: { name?: string; key?: string }, onEvent: (ev: RoomEvent) => void, onState?: (connected: boolean) => void) {
  const q = new URLSearchParams();
  if (who.name) q.set('name', who.name);
  if (who.key) q.set('key', who.key);
  const es = new EventSource(`/api/room/${encodeURIComponent(roomId)}/events?${q}`);
  es.onopen = () => onState?.(true);
  es.onerror = () => onState?.(false);
  es.onmessage = (m) => {
    try {
      onEvent(JSON.parse(m.data) as RoomEvent);
    } catch {
      /* 깨진 메시지는 무시 */
    }
  };
  return () => es.close();
}

/** 주소창의 ?join=방번호 */
export function joinIdFromUrl() {
  return new URLSearchParams(window.location.search).get('join') ?? undefined;
}
