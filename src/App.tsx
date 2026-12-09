import { useState } from 'react';
import type { MeetingInfo, ProjectRef, SessionSnapshot, StartRequest, StartResponse } from '../shared/types';
import { Meeting } from './components/Meeting';
import { StartScreen, type InputSource } from './components/StartScreen';
import { postJson } from './lib/api';
import { loadSettings, saveSettings, type Settings } from './lib/settings';

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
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

  if (!session) return <StartScreen settings={settings} onSettings={updateSettings} onStart={start} />;
  return <Meeting key={session.key} meeting={session.meeting} input={session.input} project={session.project} resume={session.resume} settings={settings} onSettings={updateSettings} onExit={() => setSession(null)} />;
}
