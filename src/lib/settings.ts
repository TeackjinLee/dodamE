import type { AiMode, MockupEngine } from '../../shared/types';
import { DEFAULT_WAKE_NAMES } from './wake';

export interface Settings {
  aiMode: AiMode;
  liveModel: string;
  heavyModel: string;
  agyLiveModel: string;
  agyHeavyModel: string;
  geminiLiveModel: string;
  geminiHeavyModel: string;
  ollamaLiveModel: string;
  ollamaHeavyModel: string;
  mockupEngine: MockupEngine;
  autoUpdate: boolean;
  intervalSec: number;
  wakeNames: string[];
  followView: boolean;
  /** 참고 프로젝트 폴더 (비우면 프로젝트 없이 회의) */
  projectPath: string;
  recentProjects: string[];
  /**
   * 마이크 인식 엔진
   *  - browser  브라우저(Chrome) 음성 인식. 화자 구분 없음.
   *  - whisper  WhisperLiveKit (기존 방식, 그대로 유지)
   *  - local    도담이 로컬 음성 처리 서버 (stt/server.py, 모델 교체·전문 용어 힌트·수정 이벤트)
   */
  micEngine: 'browser' | 'whisper' | 'local';
  /** local 엔진이 쓸 Whisper 모델 */
  sttModel: string;
  /** local 엔진의 화자 구분 방식 (auto | nemotron | sortformer | pyannote | off) */
  sttDiarization: string;
  /** 채팅 회의에서 내 이름 (진행자·참여자 공통) */
  myName: string;
}

const KEY = 'dodami-settings-v1';

export const DEFAULT_SETTINGS: Settings = {
  aiMode: 'claude',
  liveModel: 'sonnet',
  heavyModel: 'opus',
  agyLiveModel: 'gemini-4-carbon-low',
  agyHeavyModel: 'gemini-4-neon-medium',
  geminiLiveModel: 'gemini-3.5-flash',
  geminiHeavyModel: 'auto',
  ollamaLiveModel: 'qwen3:8b',
  ollamaHeavyModel: 'qwen3:8b',
  mockupEngine: 'forms',
  autoUpdate: true,
  intervalSec: 30,
  wakeNames: DEFAULT_WAKE_NAMES,
  followView: true,
  projectPath: '',
  recentProjects: [],
  micEngine: 'browser',
  sttModel: 'large-v3-turbo',
  sttDiarization: 'auto',
  myName: '',
};

/** 현재 선택된 AI 엔진(Claude / agy / Gemini / Ollama)에 맞는 진행 중·결론/목업 모델을 돌려준다. */
export function activeModels(s: Settings): { live: string; heavy: string } {
  if (s.aiMode === 'agy') {
    return { live: s.agyLiveModel || DEFAULT_SETTINGS.agyLiveModel, heavy: s.agyHeavyModel || DEFAULT_SETTINGS.agyHeavyModel };
  }
  if (s.aiMode === 'gemini') {
    return { live: s.geminiLiveModel || DEFAULT_SETTINGS.geminiLiveModel, heavy: s.geminiHeavyModel || DEFAULT_SETTINGS.geminiHeavyModel };
  }
  if (s.aiMode === 'ollama') {
    return { live: s.ollamaLiveModel || DEFAULT_SETTINGS.ollamaLiveModel, heavy: s.ollamaHeavyModel || DEFAULT_SETTINGS.ollamaHeavyModel };
  }
  return { live: s.liveModel || DEFAULT_SETTINGS.liveModel, heavy: s.heavyModel || DEFAULT_SETTINGS.heavyModel };
}

export function loadSettings(): Settings {
  try {
    const s: Settings = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    if (!['claude', 'agy', 'gemini', 'ollama', 'mock'].includes(s.aiMode)) s.aiMode = DEFAULT_SETTINGS.aiMode;
    // 신규 API 키에서 차단된 gemini-2.5-pro 가 저장돼 있으면 auto 로 전환한다.
    if (s.geminiHeavyModel === 'gemini-2.5-pro') s.geminiHeavyModel = 'auto';
    // 없어진 목업 엔진(예전 'blocks')이 저장돼 있으면 기본값으로 돌린다.
    if (!['forms', 'astryx', 'tailwind'].includes(s.mockupEngine)) s.mockupEngine = DEFAULT_SETTINGS.mockupEngine;
    if (!['browser', 'whisper', 'local'].includes(s.micEngine)) s.micEngine = DEFAULT_SETTINGS.micEngine;
    return s;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}
