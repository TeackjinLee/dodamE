import type { AiMode, MockupEngine } from '../../shared/types';
import { DEFAULT_WAKE_NAMES } from './wake';

export interface Settings {
  aiMode: AiMode;
  liveModel: string;
  heavyModel: string;
  mockupEngine: MockupEngine;
  autoUpdate: boolean;
  intervalSec: number;
  wakeNames: string[];
  followView: boolean;
  /** 참고 프로젝트 폴더 (비우면 프로젝트 없이 회의) */
  projectPath: string;
  recentProjects: string[];
}

const KEY = 'dodami-settings-v1';

export const DEFAULT_SETTINGS: Settings = {
  aiMode: 'claude',
  liveModel: 'sonnet',
  heavyModel: 'opus',
  mockupEngine: 'blocks',
  autoUpdate: true,
  intervalSec: 30,
  wakeNames: DEFAULT_WAKE_NAMES,
  followView: true,
  projectPath: '',
  recentProjects: [],
};

export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
