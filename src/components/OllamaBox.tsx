// 로컬 LLM (Ollama) 서버 실행 상태 확인·자동 기동·설치된 모델 목록·원클릭 모델 다운로드 패널.
import { Banner, Button, Card, Icon, ProgressBar, Spinner, StatusDot, Text, TextInput, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ArrowDownTrayIcon, ArrowPathIcon, CpuChipIcon, PlayIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';
import type { OllamaModelInfo, OllamaStatus } from '../../shared/types';
import { postJson } from '../lib/api';

const RECOMMENDED_MODELS: { name: string; label: string }[] = [
  { name: 'qwen3:4b', label: 'qwen3:4b 받기 (로컬 STT 동시 실행 · 2.6GB)' },
  { name: 'qwen3:8b', label: 'qwen3:8b 받기 (한국어·JSON 주력 · 5.2GB)' },
  { name: 'exaone3.5:7.8b', label: 'exaone3.5:7.8b 받기 (한국어 특화 · 4.8GB)' },
  { name: 'gemma3:latest', label: 'gemma3 받기 (경량 다국어 · 3.3GB)' },
];

export function OllamaBox(props: {
  onStatus?: (status: OllamaStatus) => void;
  onModels?: (models: OllamaModelInfo[]) => void;
}) {
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'start' | 'pull' | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [customModel, setCustomModel] = useState('');
  const [error, setError] = useState('');
  const [autoStarted, setAutoStarted] = useState(false);

  const applyStatus = (next: OllamaStatus) => {
    setStatus(next);
    setError('');
    props.onStatus?.(next);
    if (next.running) props.onModels?.(next.models);
  };

  const startServer = async () => {
    setBusy('start');
    setError('');
    try {
      const next = await postJson<OllamaStatus>('/api/ollama/start', {});
      applyStatus(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const refresh = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const r = await fetch('/api/ollama/status');
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(
          data?.message ||
            (r.status >= 500
              ? `도담이 백엔드 서버(127.0.0.1:8787)에 연결할 수 없습니다 (${r.status}). 터미널에서 npm run dev 서버가 켜져 있는지 확인해 주세요.`
              : `Ollama 상태 확인 실패 (${r.status})`),
        );
      }
      const data = (await r.json()) as OllamaStatus;
      applyStatus(data);
      // Ollama 가 설치돼 있는데 꺼져 있으면 첫 진입 시 자동으로 켠다.
      if (data.installed && !data.running && !autoStarted) {
        setAutoStarted(true);
        void startServer();
      }
    } catch (e: any) {
      if (!quiet) setError(e?.message ?? String(e));
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  // 모델 다운로드 중이면 1.5초마다 진행률을 갱신한다.
  useEffect(() => {
    if (!status?.pulling) return;
    const t = window.setInterval(() => void refresh(true), 1500);
    return () => clearInterval(t);
  }, [!!status?.pulling]);

  const pullModel = async (modelName: string) => {
    const target = modelName.trim();
    if (!target) return;
    setBusy('pull');
    setError('');
    try {
      const next = await postJson<OllamaStatus>('/api/ollama/pull', { model: target });
      setCustomModel('');
      setShowCustom(false);
      applyStatus(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const pulling = status?.pulling;
  const pullPct =
    pulling && pulling.total && pulling.total > 0
      ? Math.min(100, Math.round(((pulling.completed ?? 0) / pulling.total) * 100))
      : undefined;

  const installedNames = new Set((status?.models ?? []).map((m) => m.name.toLowerCase()));
  const missingRecommended = RECOMMENDED_MODELS.filter((rec) => {
    const stem = rec.name.split(':')[0].toLowerCase();
    if (installedNames.has(rec.name.toLowerCase())) return false;
    if (rec.name.endsWith(':latest') && Array.from(installedNames).some((n) => n.startsWith(stem + ':'))) return false;
    return true;
  });

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Icon icon={CpuChipIcon} color={status?.running ? 'green' : 'secondary'} />
          <StatusDot
            variant={pulling || busy === 'start' ? 'accent' : status?.running ? 'success' : !status && error ? 'error' : 'warning'}
            label="Ollama 로컬 서버 상태"
            isPulsing={!!pulling || busy === 'start'}
          />
          <Text weight="semibold">
            {loading && !status
              ? 'Ollama 로컬 서버 확인 중…'
              : busy === 'start' && !status?.running
                ? 'Ollama 로컬 서버 자동 기동 중…'
                : !status
                  ? '도담이 백엔드 서버에 연결되지 않았습니다'
                  : status.running
                    ? `Ollama 실행 중 · 설치 모델 ${status.models.length}개`
                    : status.installed
                      ? 'Ollama 서버가 꺼져 있습니다'
                      : 'Ollama 가 설치되어 있지 않습니다 (ollama.com 설치 필요)'}
          </Text>
          {status?.running && <Token size="sm" color="green" label="완전 로컬 · API 비용 0원" />}
          <span className="spacer" />
          {status && !status.running && status.installed && (
            <Button
              size="sm"
              variant="primary"
              icon={<Icon icon={PlayIcon} />}
              label={busy === 'start' ? 'Ollama 켜는 중…' : 'Ollama 켜기'}
              isLoading={busy === 'start'}
              onClick={() => void startServer()}
            />
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowPathIcon} />}
            label="새로고침"
            isDisabled={loading || !!busy}
            onClick={() => void refresh()}
          />
        </HStack>

        {status?.running && status.models.length > 0 && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              설치된 채팅 모델:
            </Text>
            {status.models.map((m) => (
              <Token
                key={m.name}
                size="sm"
                color="teal"
                label={`${m.name}${m.sizeGb ? ` · ${m.sizeGb}GB` : ''}`}
              />
            ))}
          </HStack>
        )}

        {status?.running && status.models.length === 0 && !pulling && (
          <Banner
            status="warning"
            title="설치된 채팅 모델이 없습니다"
            description="아래 추천 모델 버튼을 눌러 qwen3:8b 또는 qwen3:4b 모델을 내려받아 주세요."
            collapsible={false}
          />
        )}

        {status && !pulling && (missingRecommended.length > 0 || status.installed) && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            {missingRecommended.map((rec) => (
              <Button
                key={rec.name}
                size="sm"
                variant="secondary"
                icon={<Icon icon={ArrowDownTrayIcon} />}
                label={rec.label}
                isDisabled={!!busy}
                onClick={() => void pullModel(rec.name)}
              />
            ))}
            <Button
              size="sm"
              variant="ghost"
              label={showCustom ? '모델 입력 닫기' : '다른 모델 다운로드'}
              isDisabled={!!busy}
              onClick={() => setShowCustom((v) => !v)}
            />
          </HStack>
        )}

        {showCustom && !pulling && (
          <HStack gap={2} vAlign="end" wrap="wrap">
            <div className="grow">
              <TextInput
                label="Ollama 모델 이름"
                isLabelHidden
                value={customModel}
                onChange={setCustomModel}
                onEnter={() => void pullModel(customModel)}
                placeholder="내려받을 Ollama 태그 입력 (예: qwen2.5-coder:7b, llama3.1:8b)"
                width="100%"
                isDisabled={!!busy}
              />
            </div>
            <Button
              size="sm"
              variant="primary"
              label="다운로드 시작"
              isLoading={busy === 'pull'}
              isDisabled={!customModel.trim()}
              onClick={() => void pullModel(customModel)}
            />
          </HStack>
        )}

        {pulling && (
          <Banner
            status="info"
            title={`${pulling.model} 모델 다운로드 중…`}
            description={`${pulling.status}${pullPct != null ? ` (${pullPct}%)` : ''}`}
            collapsible={false}
          >
            <VStack gap={2}>
              {pullPct != null ? (
                <ProgressBar label="모델 다운로드 진행률" isLabelHidden value={pullPct} variant="accent" />
              ) : (
                <HStack gap={2} vAlign="center">
                  <Spinner size="sm" label="모델 다운로드 중" />
                  <Text type="supporting" color="secondary">
                    매니페스트 및 레이어를 확인하고 있습니다…
                  </Text>
                </HStack>
              )}
            </VStack>
          </Banner>
        )}

        <Text type="supporting" color="secondary">
          인터넷·클라우드 API 없이 내 PC GPU(<code>{status?.url ?? 'http://127.0.0.1:11434'}</code>)에서 도식·점검·결론·목업을 실행합니다. 8GB VRAM 기준 단독 실행은 <b>qwen3:8b</b>, 로컬 음성 인식(STT)과 동시에 켤 때는 <b>qwen3:4b</b> 또는 <b>gemma3</b> + <b>Astryx 양식</b> 목업을 추천합니다.
        </Text>

        {(error || status?.error) && (
          <Banner
            status="error"
            title="Ollama 오류"
            description={error || status?.error}
            collapsible={false}
          />
        )}
      </VStack>
    </Card>
  );
}
