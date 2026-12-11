// 회의방: 여러 사람이 같은 회의 화면을 보며 채팅으로 함께 만든다.
// 진행자 화면(브라우저)이 AI 호출과 회의 상태를 맡고, 서버는 채팅과 화면 상태를 다른 참여자에게 전달만 한다.
//   - 참여자: GET  /api/room/:id/events (SSE) 로 화면 상태·채팅을 받고, POST /api/room/:id/chat 으로 말한다.
//   - 진행자: 같은 SSE 로 채팅을 받아 발언으로 넣고, POST /api/room/:id/live 로 바뀐 화면 상태를 올린다.

import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import type { MeetingInfo, RoomChat, RoomEvent, RoomInfo, RoomLive } from '../shared/types';

interface Client {
  res: Response;
  name: string;
  host: boolean;
}

interface Room {
  id: string;
  hostKey: string;
  hostName: string;
  meeting: MeetingInfo;
  clients: Set<Client>;
  chat: RoomChat[];
  live: RoomLive;
  chatSeq: number;
}

const rooms = new Map<string, Room>();
const MAX_CHAT = 500;
const token = (bytes: number) => randomBytes(bytes).toString('base64url');

export class RoomError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function getRoom(id: string) {
  const room = rooms.get(id);
  if (!room) throw new RoomError('회의방이 없습니다. 진행자에게 새 링크를 받아 주세요.', 404);
  return room;
}

const cleanName = (name: unknown) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);

function send(c: Client, ev: RoomEvent) {
  if (c.res.writableEnded || c.res.destroyed) return;
  try {
    c.res.write(`data: ${JSON.stringify(ev)}\n\n`);
  } catch {}
}

function broadcast(room: Room, ev: RoomEvent, filter?: (c: Client) => boolean) {
  for (const c of room.clients) if (!filter || filter(c)) send(c, ev);
}

function people(room: Room) {
  const names = [...room.clients].map((c) => (c.host ? `${c.name} (진행자)` : c.name));
  return [...new Set(names)];
}

function info(room: Room): RoomInfo {
  return { roomId: room.id, meeting: room.meeting, hostName: room.hostName, people: people(room), live: room.live, chat: room.chat.slice(-100) };
}

/** 회의를 시작한 진행자가 방을 연다. 서버는 회의를 하나만 돌리므로 이전 방은 닫는다. */
export function openRoom(meeting: MeetingInfo, hostName: string) {
  for (const old of rooms.values()) {
    broadcast(old, { t: 'closed' });
    for (const c of old.clients) c.res.end();
  }
  rooms.clear();
  const room: Room = { id: token(9), hostKey: token(18), hostName: cleanName(hostName) || '진행자', meeting, clients: new Set(), chat: [], live: {}, chatSeq: 0 };
  rooms.set(room.id, room);
  console.log(`[room] 열림 ${room.id} (진행자 ${room.hostName})`);
  return room;
}

export function roomInfo(id: string) {
  return info(getRoom(id));
}

/** SSE 연결. key 가 진행자 키와 같으면 진행자로 본다. */
export function joinRoom(id: string, name: unknown, key: unknown, res: Response) {
  const room = getRoom(id);
  const host = typeof key === 'string' && key === room.hostKey;
  const client: Client = { res, name: host ? room.hostName : cleanName(name) || '손님', host };
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  room.clients.add(client);
  send(client, { t: 'hello', room: info(room) });
  broadcast(room, { t: 'people', people: people(room) });
  const ping = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(ping);
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(ping);
    }
  }, 25_000);
  const cleanup = () => {
    clearInterval(ping);
    if (room.clients.delete(client)) {
      broadcast(room, { t: 'people', people: people(room) });
    }
  };
  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function postChat(id: string, name: unknown, text: unknown) {
  const room = getRoom(id);
  const body = String(text ?? '').trim().slice(0, 1000);
  if (!body) throw new RoomError('빈 메시지입니다.');
  const msg: RoomChat = { id: ++room.chatSeq, name: cleanName(name) || '손님', text: body, ts: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > MAX_CHAT) room.chat.splice(0, room.chat.length - MAX_CHAT);
  broadcast(room, { t: 'chat', msg });
  return msg;
}

/** 진행자가 바뀐 화면 상태(일부)를 올리면 합쳐 두고 참여자에게 보낸다. */
export function postLive(id: string, key: unknown, live: RoomLive) {
  const room = getRoom(id);
  if (key !== room.hostKey) throw new RoomError('진행자만 화면 상태를 올릴 수 있습니다.', 403);
  room.live = { ...room.live, ...live };
  broadcast(room, { t: 'live', live }, (c) => !c.host);
}

export function closeAllRooms() {
  for (const room of rooms.values()) for (const c of room.clients) c.res.end();
  rooms.clear();
}
