import { useState } from 'react';
import type { MeetingInfo, ProjectRef, RoomInfo, SessionSnapshot, StartRequest, StartResponse } from '../shared/types';
import { JoinScreen } from './components/JoinScreen';
import { joinIdFromUrl } from './lib/room';
import { Meeting } from './components/Meeting';
import { StartScreen, type InputSource } from './components/StartScreen';
import { postJson } from './lib/api';
import { loadSettings, saveSettings, type Settings } from './lib/settings';

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [joinId] = useState(joinIdFromUrl);
  const [session, setSession] = useState<{ meeting: MeetingInfo; input: InputSource; key: number; project?: ProjectRef; resume?: SessionSnapshot } | null>(null);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const start = async (meeting: MeetingInfo, input: InputSource, project?: { path: string; resume?: SessionSnapshot; uiFiles?: string[] }) => {
    const req: StartRequest = {
      ...meeting,
      aiMode: settings.aiMode,
      models: { live: settings.liveModel, heavy: settings.heavyModel },
      mockupEngine: settings.mockupEngine,
      project: project ? { path: project.path, resumeBranch: project.resume?.branch, uiFiles: project.uiFiles } : undefined,
    };
    const r = await postJson<StartResponse>('/api/meeting/start', req);
    setSession({ meeting, input, key: Date.now(), project: r.project, resume: project?.resume });
  };

  // 초대 링크로 들어온 참여자: 이름을 받고 진행자의 회의방 화면을 함께 본다.
  const joinRoom = (room: RoomInfo, name: string) => {
    updateSettings({ ...settings, myName: name });
    setSession({ meeting: room.meeting, input: { kind: 'guest', roomId: room.roomId, name, room }, key: Date.now(), resume: liveToSnapshot(room) });
  };
  if (!session && joinId) return <JoinScreen roomId={joinId} name={settings.myName} onName={(n) => updateSettings({ ...settings, myName: n })} onJoin={joinRoom} />;

  if (!session) return <StartScreen settings={settings} onSettings={updateSettings} onStart={start} />;
  return <Meeting key={session.key} meeting={session.meeting} input={session.input} project={session.project} resume={session.resume} settings={settings} onSettings={updateSettings} onExit={() => setSession(null)} />;
}

/** 참여자가 들어갈 때 진행자 화면의 현재 상태로 회의 화면을 채운다 (이후 변경은 회의방으로 계속 받는다). */
function liveToSnapshot(room: RoomInfo): SessionSnapshot {
  const live = room.live;
  return {
    version: 1,
    meeting: room.meeting,
    startedAt: Date.now(),
    savedAt: Date.now(),
    transcript: live.transcript ?? [],
    nodes: live.nodes ?? [],
    edges: live.edges ?? [],
    mockups: live.mockups ?? [],
    decisionsLog: [],
    conclusion: live.conclusion,
    direction: live.direction ?? undefined,
    suggests: live.suggests ?? [],
  };
}
