// 웹 화면 자체에서 Claude CLI 또는 Gemini CLI 로그인 상태 확인·로그아웃·계정 전환·API 키 연결을 처리하는 패널.
import { Banner, Button, Card, Icon, Spinner, StatusDot, Text, TextInput, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, KeyIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import type { CliAuthStatus, CliProvider } from '../../shared/types';
import { postJson } from '../lib/api';

export function AiAuthBox(props: {
  provider?: CliProvider;
  /** 로그인 과정이 방금 완료되었을 때 호출 */
  onLoginComplete?: (status: CliAuthStatus) => void;
  /** 상태가 갱신될 때마다 호출 */
  onStatus?: (status: CliAuthStatus) => void;
}) {
  const provider: CliProvider = props.provider ?? 'claude';
  const isAgy = provider === 'agy';
  const isGemini = provider === 'gemini';
  const brand = isAgy ? 'Gemini (agy)' : isGemini ? 'Gemini' : 'Claude';
  const base = isAgy ? '/api/agy' : isGemini ? '/api/gemini' : '/api/claude';

  const [status, setStatus] = useState<CliAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'login' | 'logout' | 'code' | 'apikey' | 'project' | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [cloudProject, setCloudProject] = useState('');
  const [showProject, setShowProject] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const wasPendingRef = useRef(false);

  const applyStatus = (next: CliAuthStatus) => {
    setStatus(next);
    if (next.cloudProject && !cloudProject) setCloudProject(next.cloudProject);
    props.onStatus?.(next);
    if (next.loginState === 'pending') {
      wasPendingRef.current = true;
    } else if (wasPendingRef.current && next.loggedIn) {
      wasPendingRef.current = false;
      props.onLoginComplete?.(next);
    }
  };

  const refresh = async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const r = await fetch(`${base}/status`);
      if (!r.ok) throw new Error(`상태 확인 실패 (${r.status})`);
      const data = (await r.json()) as CliAuthStatus;
      applyStatus(data);
    } catch (e: any) {
      if (!quiet) setError(e?.message ?? String(e));
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    setStatus(null);
    setError('');
    setCode('');
    setApiKey('');
    setShowApiKey(false);
    setShowProject(false);
    wasPendingRef.current = false;
    void refresh();
  }, [provider]);

  // 로그인 진행 중이면 1.5초마다 상태를 확인해 로그인 완료를 자동 감지한다.
  useEffect(() => {
    if (status?.loginState !== 'pending') return;
    const t = window.setInterval(() => void refresh(true), 1500);
    return () => clearInterval(t);
  }, [status?.loginState, provider]);

  const startLogin = async (switchAccount: boolean, manualCode = false) => {
    setBusy('login');
    setError('');
    setCopied(false);
    try {
      const payload = isAgy
        ? {}
        : isGemini
          ? { switchAccount, manualCode }
          : { email: email.trim() || undefined, switchAccount };
      const next = await postJson<CliAuthStatus>(`${base}/login`, payload);
      wasPendingRef.current = true;
      applyStatus(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const doLogout = async () => {
    setBusy('logout');
    setError('');
    try {
      const next = await postJson<CliAuthStatus>(`${base}/logout`, {});
      wasPendingRef.current = false;
      applyStatus(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const submitCode = async () => {
    if (!code.trim()) return;
    setBusy('code');
    setError('');
    try {
      await postJson(`${base}/login-code`, { code: code.trim() });
      setCode('');
      await refresh(true);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const submitApiKey = async () => {
    if (!apiKey.trim()) return;
    setBusy('apikey');
    setError('');
    try {
      const next = await postJson<CliAuthStatus>('/api/gemini/api-key', { apiKey: apiKey.trim() });
      setApiKey('');
      setShowApiKey(false);
      wasPendingRef.current = false;
      applyStatus(next);
      if (next.loggedIn) props.onLoginComplete?.(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const submitCloudProject = async () => {
    setBusy('project');
    setError('');
    try {
      const next = await postJson<CliAuthStatus>('/api/gemini/cloud-project', { cloudProject: cloudProject.trim() });
      setShowProject(false);
      applyStatus(next);
      if (next.loggedIn) props.onLoginComplete?.(next);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const copyUrl = async () => {
    if (!status?.loginUrl) return;
    try {
      await navigator.clipboard.writeText(status.loginUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const pending = status?.loginState === 'pending';

  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Icon icon={UserCircleIcon} color={status?.loggedIn ? 'green' : 'secondary'} />
          <StatusDot
            variant={pending ? 'accent' : status?.loggedIn ? 'success' : 'warning'}
            label={`${brand} 로그인 상태`}
            isPulsing={pending}
          />
          <Text weight="semibold">
            {loading && !status
              ? `${brand} 계정 확인 중…`
              : pending
                ? `브라우저에서 ${isGemini ? 'Google(Gemini)' : 'Claude'} 로그인 대기 중…`
                : status?.loggedIn
                  ? `${brand} 로그인됨${status.email ? ` · ${status.email}` : ''}`
                  : `${brand} 로그인이 필요합니다`}
          </Text>
          {status?.loggedIn && status.subscriptionType && <Token size="sm" color="green" label={status.subscriptionType} />}
          {status?.loggedIn && status.quotaSummary?.map((q) => <Token key={q} size="sm" color="blue" label={q} />)}
          {status?.loggedIn && status.orgName && <Token size="sm" color="gray" label={status.orgName} />}
          <span className="spacer" />
          <Button
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowPathIcon} />}
            label="새로고침"
            isDisabled={loading || !!busy}
            onClick={() => void refresh()}
          />
        </HStack>

        {isAgy ? (
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Button
                variant={status?.loggedIn ? 'secondary' : 'primary'}
                label={
                  busy === 'login'
                    ? '터미널 여는 중…'
                    : status?.loggedIn
                      ? '계정 전환 · agy 터미널 열기'
                      : 'Google 로그인 터미널 열기'
                }
                isLoading={busy === 'login'}
                onClick={() => void startLogin(!!status?.loggedIn, false)}
              />
            </HStack>
            <Text type="supporting" color="secondary">
              API 키나 유료 GCP 라이선스 없이 현재 PC의 Antigravity Google 로그인으로 Gemini 4 모델을 바로 사용합니다. 다른 Google 계정으로 바꾸려면 터미널에서 <code>/logout</code> 후 다시 로그인하고 <b>새로고침</b>을 눌러 주세요.
            </Text>
          </VStack>
        ) : isGemini ? (
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Button
                variant={status?.authMethod === 'api-key' ? 'secondary' : 'primary'}
                icon={<Icon icon={KeyIcon} />}
                label={showApiKey ? 'API 키 닫기' : status?.authMethod === 'api-key' ? 'API 키 변경' : 'API 키로 연결 (추천)'}
                isDisabled={!!busy}
                onClick={() => {
                  setShowApiKey((v) => !v);
                  setShowProject(false);
                }}
              />
              <Button
                variant="secondary"
                label={
                  busy === 'login'
                    ? 'Google 로그인 여는 중…'
                    : pending
                      ? '로그인 다시 열기'
                      : status?.loggedIn && status.authMethod === 'oauth-personal'
                        ? '다른 Google 계정'
                        : 'Google 계정 로그인'
                }
                isLoading={busy === 'login'}
                onClick={() => void startLogin(!!status?.loggedIn, false)}
              />
              <Button
                size="sm"
                variant="ghost"
                label={showProject ? 'GCP ID 닫기' : status?.cloudProject ? `GCP: ${status.cloudProject}` : 'GCP 프로젝트 ID'}
                tooltip="Google Cloud / 기업 계정 OAuth 사용 시 GOOGLE_CLOUD_PROJECT ID를 설정합니다"
                isDisabled={!!busy}
                onClick={() => {
                  setShowProject((v) => !v);
                  setShowApiKey(false);
                }}
              />
              <Button
                size="sm"
                variant="ghost"
                label="코드 입력 방식"
                tooltip="브라우저 자동 리다이렉트가 막힐 때 인증 코드를 직접 붙여 넣어 로그인합니다"
                isDisabled={!!busy}
                onClick={() => void startLogin(!!status?.loggedIn, true)}
              />
              {status?.loggedIn && (
                <Button
                  size="sm"
                  variant="ghost"
                  label={busy === 'logout' ? '로그아웃 중…' : '로그아웃'}
                  isDisabled={!!busy}
                  onClick={() => void doLogout()}
                />
              )}
            </HStack>

            {status?.authMethod === 'oauth-personal' && !status.cloudProject && !showApiKey && !showProject && (
              <Text type="supporting" color="secondary">
                개인 Gmail OAuth는 Google Code Assist 정책으로 제한될 수 있습니다. 오류 시 <b>API 키로 연결</b>(무료 AI Studio 키) 또는 <b>GCP 프로젝트 ID</b>를 입력해 주세요.
              </Text>
            )}

            {showApiKey && (
              <VStack gap={2}>
                <HStack gap={2} vAlign="end" wrap="wrap">
                  <div className="grow">
                    <TextInput
                      label="Gemini API 키"
                      isLabelHidden
                      value={apiKey}
                      onChange={setApiKey}
                      onEnter={() => void submitApiKey()}
                      placeholder="Google AI Studio API 키 입력 (AIza…)"
                      width="100%"
                      isDisabled={!!busy}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    label="API 키 저장"
                    isLoading={busy === 'apikey'}
                    isDisabled={!apiKey.trim()}
                    onClick={() => void submitApiKey()}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={ArrowTopRightOnSquareIcon} />}
                    label="키 발급받기"
                    onClick={() => window.open('https://aistudio.google.com/apikey', '_blank', 'noopener,noreferrer')}
                  />
                </HStack>
              </VStack>
            )}

            {showProject && (
              <HStack gap={2} vAlign="end" wrap="wrap">
                <div className="grow">
                  <TextInput
                    label="Google Cloud 프로젝트 ID"
                    isLabelHidden
                    value={cloudProject}
                    onChange={setCloudProject}
                    onEnter={() => void submitCloudProject()}
                    placeholder="GOOGLE_CLOUD_PROJECT ID 입력 (예: my-gcp-project-123)"
                    width="100%"
                    isDisabled={!!busy}
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  label="프로젝트 ID 저장"
                  isLoading={busy === 'project'}
                  onClick={() => void submitCloudProject()}
                />
              </HStack>
            )}
          </VStack>
        ) : (
          <HStack gap={2} vAlign="end" wrap="wrap">
            <div className="grow">
              <TextInput
                label="로그인할 Claude 이메일"
                isOptional
                value={email}
                onChange={setEmail}
                onEnter={() => void startLogin(!!status?.loggedIn)}
                placeholder="다른 계정 이메일 입력 (비워도 브라우저에서 선택 가능)"
                width="100%"
                isDisabled={!!busy}
              />
            </div>
            <Button
              variant={status?.loggedIn ? 'secondary' : 'primary'}
              label={
                busy === 'login'
                  ? '로그인 여는 중…'
                  : pending
                    ? '로그인 다시 열기'
                    : status?.loggedIn
                      ? '다른 계정으로 로그인'
                      : 'Claude 로그인'
              }
              isLoading={busy === 'login'}
              onClick={() => void startLogin(!!status?.loggedIn)}
            />
            {status?.loggedIn && (
              <Button
                variant="ghost"
                label={busy === 'logout' ? '로그아웃 중…' : '로그아웃'}
                isDisabled={!!busy}
                onClick={() => void doLogout()}
              />
            )}
          </HStack>
        )}

        {pending && (
          <Banner
            status="info"
            title={`브라우저에서 ${isGemini ? 'Google(Gemini)' : 'Claude'} 계정에 로그인해 주세요`}
            description="로그인을 마치면 이 화면에서 자동으로 감지됩니다. 브라우저 창이 자동으로 뜨지 않았다면 아래 버튼으로 로그인 페이지를 직접 열 수 있습니다."
            collapsible={false}
          >
            <VStack gap={2}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Spinner size="sm" label="로그인 확인 중" />
                <Text type="supporting" color="secondary">
                  로그인 완료를 기다리는 중…
                </Text>
                {status?.loginUrl && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<Icon icon={ArrowTopRightOnSquareIcon} />}
                      label="로그인 페이지 열기"
                      onClick={() => window.open(status.loginUrl, '_blank', 'noopener,noreferrer')}
                    />
                    <Button size="sm" variant="ghost" label={copied ? '복사됨' : '링크 복사'} onClick={() => void copyUrl()} />
                  </>
                )}
              </HStack>
              {status?.needsCode && (
                <HStack gap={2} vAlign="center">
                  <div className="grow">
                    <TextInput
                      label="인증 코드"
                      isLabelHidden
                      value={code}
                      onChange={setCode}
                      onEnter={() => void submitCode()}
                      placeholder="브라우저에 표시된 인증 코드를 붙여 넣으세요"
                      width="100%"
                    />
                  </div>
                  <Button size="sm" variant="primary" label="코드 제출" isLoading={busy === 'code'} onClick={() => void submitCode()} />
                </HStack>
              )}
            </VStack>
          </Banner>
        )}

        {!pending && status?.loginState === 'success' && status.loggedIn && (
          <Banner
            status="success"
            title={`로그인 완료${status.email ? `: ${status.email}` : ''}`}
            description={`새 ${brand} 계정이 연결되었습니다.`}
            collapsible={false}
          />
        )}

        {(error || status?.loginError) && (
          <Banner
            status="error"
            title={`${brand} 로그인 오류`}
            description={error || status?.loginError}
            collapsible={false}
          />
        )}
      </VStack>
    </Card>
  );
}

/** 기존 import 호환용 별칭 */
export const ClaudeAuthBox = AiAuthBox;
