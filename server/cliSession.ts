// Claude CLI, Antigravity CLI(agy), Gemini CLI, 로컬 LLM(Ollama) 을 같은 인터페이스로 다루는 공통 세션 팩토리.

import type { CliProvider } from '../shared/types';
import { AgySession } from './agySession';
import { ClaudeSession, type SessionOptions } from './claudeSession';
import { GeminiSession } from './geminiSession';
import { OllamaSession } from './ollamaSession';

export interface CliSession {
  readonly busy: boolean;
  ask(text: string, onText?: (delta: string) => void): Promise<string>;
  reset(): void;
  close(): void;
}

export function createCliSession(provider: CliProvider, opts: SessionOptions): CliSession {
  if (provider === 'agy') return new AgySession(opts);
  if (provider === 'gemini') return new GeminiSession(opts);
  if (provider === 'ollama') return new OllamaSession(opts);
  return new ClaudeSession(opts);
}

export { AiError, classifyError, extractJsonObject, type SessionOptions } from './claudeSession';
