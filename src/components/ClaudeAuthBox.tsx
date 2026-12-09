// 웹 화면 자체에서 Claude CLI 로그인 상태 확인·로그아웃·다른 계정 로그인을 처리하는 패널.
import { Banner, Button, Card, Icon, Spinner, StatusDot, Text, TextInput, Token } from '@astryxdesign/core';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ArrowPathIcon, ArrowTopRightOnSquareIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import type { ClaudeAuthStatus } from '../../shared/types';
import { postJson } from '../lib/api';

export function ClaudeAuthBox(props: {
  /** 로그인 과정이 방금 완료되었을 때 호출 */
  onLoginComplete?: (status: ClaudeAuthStatus) => void;
  /** 상태가 갱신될 때마다 호출 */
  onStatus?: (status: ClaudeAuthStatus) => void;
}) {
  const [status, setStatus] = useState<ClaudeAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'login' | 'logout' | 'code' | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const wasPendingRef = useRef(false);

  const applyStatus = (next: ClaudeAuthStatus) => {
    setStatus(next);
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
      const r = await fetch('/api/claude/status');
      if (!r.ok) throw new Error(`상태 확인 실패 (${r.status})`);
      const data = (await r.json()) as ClaudeAuthStatus;
      applyStatus(data);
    } catch (e: any) {
      if (!quiet) setError(e?.message ?? String(e));
    } finally {
      if (!quiet) setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  // 로그인 진행 중이면 1.5초마다 상태를 확인해 로그인 완료를 자동 감지한다.
  useEffect(() => {
    if (status?.loginState !== 'pending') return;
    const t = window.setInterval(() => void refresh(true), 1500);
    return () => clearInterval(t);
  }, [status?.loginState]);

  const startLogin = async (switchAccount: boolean) => {
    setBusy('login');
    setError('');
    setCopied(false);
    try {
      const next = await postJson<ClaudeAuthStatus>('/api/claude/login', {
        email: email.trim() || undefined,
        switchAccount,
      });
      wasPendingRef.current = true;
      applyStatus(next);
      // CLI가 브라우저를 띄우지 않았을 경우에도 새 탭에서 바로 열 수 있게 URL을 함께 노출한다.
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
      const next = await postJson<ClaudeAuthStatus>('/api/claude/logout', {});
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
      await postJson('/api/claude/login-code', { code: code.trim() });
      setCode('');
      await refresh(true);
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
            label="Claude 로그인 상태"
            isPulsing={pending}
          />
          <Text weight="semibold">
            {loading && !status
              ? 'Claude 계정 확인 중…'
              : pending
                ? '브라우저에서 Claude 로그인 대기 중…'
                : status?.loggedIn
                  ? `Claude 로그인됨${status.email ? ` · ${status.email}` : ''}`
                  : 'Claude 로그인이 필요합니다'}
          </Text>
          {status?.loggedIn && status.subscriptionType && <Token size="sm" color="green" label={status.subscriptionType} />}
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

        {pending && (
          <Banner
            status="info"
            title="브라우저에서 Claude 계정에 로그인해 주세요"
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
            description="새 Claude 계정이 연결되었습니다."
            collapsible={false}
          />
        )}

        {(error || status?.loginError) && (
          <Banner
            status="error"
            title="Claude 로그인 오류"
            description={error || status?.loginError}
            collapsible={false}
          />
        )}
      </VStack>
    </Card>
  );
}
