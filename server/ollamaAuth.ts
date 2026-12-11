// 로컬 LLM (Ollama) 실행 상태 확인, 백그라운드 기동(ollama serve), 설치된 채팅 모델 조회 및 모델 다운로드 관리.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { OllamaModelInfo, OllamaStatus } from '../shared/types';

export const OLLAMA_URL = (process.env.DODAMI_OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');

// 임베딩 전용 모델은 채팅/도식 생성 목록에서 제외한다.
const EMBED_MODEL_RE = /(?:^|\/)(?:bge-|nomic-embed|mxbai-embed|snowflake-arctic-embed|embeddinggemma|all-minilm|paraphrase-multilingual)/i;

export function resolveOllamaBinary(): string | null {
  const candidates: string[] = [];
  if (process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
  }
  candidates.push(join(homedir(), 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'));
  candidates.push('/usr/local/bin/ollama');
  candidates.push('/opt/homebrew/bin/ollama');
  candidates.push('/usr/bin/ollama');
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

let pullingState: OllamaStatus['pulling'] = null;
let lastPullError: string | undefined;

async function fetchTags(timeoutMs = 2000): Promise<OllamaModelInfo[] | null> {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const data = (await r.json()) as {
      models?: {
        name?: string;
        size?: number;
        details?: { family?: string; families?: string[]; parameter_size?: string; quantization_level?: string };
      }[];
    };
    const out: OllamaModelInfo[] = [];
    for (const m of data.models ?? []) {
      const name = String(m.name ?? '').trim();
      if (!name || EMBED_MODEL_RE.test(name)) continue;
      const families = m.details?.families ?? (m.details?.family ? [m.details.family] : []);
      if (families.length && families.every((f) => /bert|nomic-bert/i.test(f))) continue;
      out.push({
        name,
        sizeGb: Math.round(((Number(m.size) || 0) / 1073741824) * 10) / 10,
        parameterSize: m.details?.parameter_size || undefined,
        quantization: m.details?.quantization_level || undefined,
      });
    }
    return out;
  } catch {
    return null;
  }
}

export async function getOllamaStatus(): Promise<OllamaStatus> {
  const bin = resolveOllamaBinary();
  const models = await fetchTags();
  return {
    installed: !!bin || models !== null,
    running: models !== null,
    url: OLLAMA_URL,
    models: models ?? [],
    pulling: pullingState,
    error: lastPullError,
  };
}

export async function ensureOllamaRunning(): Promise<OllamaStatus> {
  const current = await fetchTags(1500);
  if (current !== null) return getOllamaStatus();

  const cmd = resolveOllamaBinary() ?? 'ollama';
  try {
    const proc = spawn(cmd, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    proc.on('error', (err) => {
      console.error('[ollama] 실행 오류:', err.message);
    });
    proc.unref();
    console.log(`[ollama] 서버 기동 요청 (${cmd} serve)`);
  } catch (e: any) {
    return {
      installed: !!resolveOllamaBinary(),
      running: false,
      url: OLLAMA_URL,
      models: [],
      pulling: pullingState,
      error: `Ollama 를 실행하지 못했습니다: ${e?.message ?? String(e)}`,
    };
  }

  // 최대 6초 동안 서버가 뜰 때까지 기다린다.
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const ready = await fetchTags(1200);
    if (ready !== null) {
      return {
        installed: true,
        running: true,
        url: OLLAMA_URL,
        models: ready,
        pulling: pullingState,
      };
    }
  }
  return {
    installed: !!resolveOllamaBinary(),
    running: false,
    url: OLLAMA_URL,
    models: [],
    pulling: pullingState,
    error: 'Ollama 서버가 아직 응답하지 않습니다. 잠시 후 [새로고침]을 눌러 주세요.',
  };
}

/** 웹 화면에서 추천 모델(예: qwen3:4b, exaone3.5:7.8b)을 백그라운드로 내려받는다. */
export async function startOllamaPull(model: string): Promise<OllamaStatus> {
  const target = model.trim();
  if (!target) return getOllamaStatus();
  if (pullingState) return getOllamaStatus();

  const ensured = await ensureOllamaRunning();
  if (!ensured.running) return ensured;

  lastPullError = undefined;
  pullingState = { model: target, status: '다운로드 준비 중…' };

  void (async () => {
    try {
      const r = await fetch(`${OLLAMA_URL}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: target, stream: true }),
      });
      if (!r.ok || !r.body) {
        const txt = await r.text().catch(() => '');
        throw new Error(txt || `모델 다운로드 실패 (${r.status})`);
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          try {
            const ev = JSON.parse(line);
            if (ev.error) throw new Error(String(ev.error));
            pullingState = {
              model: target,
              status: String(ev.status ?? '다운로드 중…'),
              completed: typeof ev.completed === 'number' ? ev.completed : pullingState?.completed,
              total: typeof ev.total === 'number' ? ev.total : pullingState?.total,
            };
          } catch (e: any) {
            if (e instanceof Error && !/JSON/i.test(e.message)) throw e;
          }
        }
      }
      console.log(`[ollama] 모델 다운로드 완료: ${target}`);
    } catch (e: any) {
      lastPullError = `${target} 다운로드 실패: ${e?.message ?? String(e)}`;
      console.error('[ollama]', lastPullError);
    } finally {
      pullingState = null;
    }
  })();

  return getOllamaStatus();
}
