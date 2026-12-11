// 회의 화면의 창들. Astryx Dialog + Layout(머리줄 / 본문 / 버튼 줄) 구조로 통일한다.
import {
  Banner,
  Button,
  Card,
  Dialog,
  List,
  ProgressBar,
  SelectableCard,
  SelectableCardGroup,
  StatusDot,
  Table,
  Text,
  TextInput,
  ToggleButton,
  Token,
} from '@astryxdesign/core';
import { DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { Heading } from '@astryxdesign/core/Text';
import { useEffect, useState, type ReactNode } from 'react';
import {
  DIRECTION_LABEL,
  KIND_LABEL,
  NODE_KINDS,
  type CheckResult,
  type ConclusionAnswer,
  type ConclusionResponse,
  type ConclusionSummary,
  type DirectionStatus,
  type NodeKind,
} from '../../shared/types';
import { Dodami, type DodamiMood } from './v4/Dodami';
import { KIND_COLOR_NAME } from './v4/kinds';
import { AiAuthBox } from './ClaudeAuthBox';
import { OllamaBox } from './OllamaBox';
import { postJson } from '../lib/api';
import type { CliAuthStatus, CliProvider, OllamaStatus } from '../../shared/types';

const TONE: Record<DirectionStatus, 'success' | 'warning' | 'error'> = {
  on_track: 'success',
  drifting: 'warning',
  looping: 'warning',
  stalled: 'error',
};

export function Modal(props: { title: ReactNode; subtitle?: ReactNode; mood?: DodamiMood; onClose: () => void; wide?: boolean; children: ReactNode; footer?: ReactNode; purpose?: 'info' | 'form' }) {
  return (
    <Dialog isOpen onOpenChange={(o) => !o && props.onClose()} width={props.wide ? 760 : 520} maxHeight="86dvh" purpose={props.purpose ?? 'info'}>
      <Layout
        height="fill"
        padding={4}
        header={
          <DialogHeader
            title={props.title}
            subtitle={props.subtitle}
            startContent={props.mood ? <Dodami mood={props.mood} size={44} /> : undefined}
            onOpenChange={(o) => !o && props.onClose()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>{props.children}</VStack>
          </LayoutContent>
        }
        footer={
          props.footer ? (
            <LayoutFooter hasDivider>
              <HStack gap={2} vAlign="center">
                {props.footer}
              </HStack>
            </LayoutFooter>
          ) : undefined
        }
      />
    </Dialog>
  );
}

export function Gauge({ score, status }: { score: number; status: DirectionStatus }) {
  return (
    <VStack gap={1}>
      <HStack gap={2} vAlign="center">
        <StatusDot variant={TONE[status]} label={DIRECTION_LABEL[status]} />
        <Text weight="semibold">
          {DIRECTION_LABEL[status]} · {score}%
        </Text>
      </HStack>
      <ProgressBar label="목표 근접도" isLabelHidden value={score} variant={TONE[status]} />
    </VStack>
  );
}

export function LoadingStatus({ text, showMascot = false }: { text: string; showMascot?: boolean }) {
  return (
    <div role="status">
      <HStack gap={2} vAlign="center">
        {showMascot && <Dodami mood="thinking" size={32} />}
        <Text color="secondary">{text}</Text>
      </HStack>
    </div>
  );
}

function Spacer() {
  return <span style={{ flex: 1 }} />;
}

// ───────── 방향성 점검 ─────────
export function CheckModal(props: {
  loading: boolean;
  error?: string;
  result?: CheckResult;
  onAnswer: (q: string, answer: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Record<number, string>>({});
  const r = props.result;
  return (
    <Modal
      title={props.loading ? '점검 중...' : '방향성 점검'}
      mood={props.loading ? undefined : 'listening'}
      subtitle="도담이가 지금까지의 흐름이 회의 목표로 가고 있는지 되묻습니다"
      onClose={props.onClose}
      footer={
        <>
          <Text type="supporting" color="secondary">
            고른 답은 다음 갱신 때 도담이에게 전달됩니다
          </Text>
          <Spacer />
          <Button variant="primary" label="회의로 돌아가기" onClick={props.onClose} />
        </>
      }
    >
      {props.loading && (
        <VStack gap={3} hAlign="center" vAlign="center" padding={4}>
          <Dodami mood="investigating" size={144} decorative={false} />
          <Heading level={3}>점검 중...</Heading>
          <Text color="secondary">도담이가 지금까지의 회의 흐름을 조사하고 있습니다...</Text>
        </VStack>
      )}
      {props.error && <Banner status="error" title="점검하지 못했습니다" description={props.error} collapsible={false} />}
      {r && (
        <>
          <Gauge score={r.score} status={r.status} />
          <Text display="block">{r.summary}</Text>
          {r.questions.map((q, i) => (
            <Card key={i} variant="muted" padding={4}>
              <VStack gap={2}>
                <Heading level={4}>{q.q}</Heading>
                {q.why && (
                  <Text type="supporting" color="secondary" display="block">
                    {q.why}
                  </Text>
                )}
                <HStack gap={2} wrap="wrap">
                  {q.options.map((o) => (
                    <ToggleButton
                      key={o}
                      size="sm"
                      label={o}
                      isPressed={picked[i] === o}
                      onPressedChange={() => {
                        setPicked((p) => ({ ...p, [i]: o }));
                        props.onAnswer(q.q, o);
                      }}
                    >
                      {o}
                    </ToggleButton>
                  ))}
                </HStack>
              </VStack>
            </Card>
          ))}
        </>
      )}
    </Modal>
  );
}

// ───────── 결론 정리 (결정이 필요하거나 최종 결론이 완성됐을 때만 열리는 팝업) ─────────
const AUTO_RESOLVE_SEC = 15;

export function ConclusionModal(props: {
  data: ConclusionResponse;
  log: ConclusionAnswer[];
  autoResolved?: boolean;
  onSubmit: (answers: ConclusionAnswer[]) => void;
  onAutoResolve: () => void;
  onSave: (summary: ConclusionSummary) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [countdown, setCountdown] = useState(AUTO_RESOLVE_SEC);
  const [autoPaused, setAutoPaused] = useState(false);
  const d = props.data;

  useEffect(() => {
    setPicked({});
    setCustom({});
    setCountdown(AUTO_RESOLVE_SEC);
    setAutoPaused(false);
  }, [d]);

  // 질문이 떴는데 진행자가 일정 시간(15초) 답변하지 않으면 대화에서 최종 추려서 결론 팝업으로 보여준다.
  useEffect(() => {
    if (d.done || !d.questions.length || autoPaused) return;
    if (countdown <= 0) {
      props.onAutoResolve();
      return;
    }
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [d, countdown, autoPaused]);

  if (d.done) {
    return <SummaryView summary={d.summary} autoResolved={props.autoResolved} onSave={props.onSave} onClose={props.onClose} />;
  }

  const qs = d.questions;
  const answerFor = (id: string) =>
    picked[id] === '__custom' ? custom[id]?.trim() : qs.find((q) => q.id === id)?.options.find((o) => o.id === picked[id])?.label;
  const allAnswered = qs.length > 0 && qs.every((q) => answerFor(q.id));
  const acceptAll = () => {
    setAutoPaused(true);
    setPicked(Object.fromEntries(qs.map((q) => [q.id, q.recommended ?? q.options[0]?.id])));
  };

  return (
    <Modal
      wide
      purpose="form"
      title="결정이 필요한 항목"
      mood="listening"
      subtitle={`결론 정리 라운드 ${d.round} · 정할 것 ${qs.length}개`}
      onClose={props.onClose}
      footer={
        <>
          {props.log.length > 0 && (
            <Text type="supporting" color="secondary">
              지금까지 {props.log.length}개 결정
            </Text>
          )}
          <Button variant="ghost" label="계속 대화하기 (도식 위로 접기)" onClick={props.onClose} />
          <Spacer />
          <Button variant="secondary" label="대화에서 자동 추리기" onClick={props.onAutoResolve} />
          <Button label="모두 추천대로" onClick={acceptAll} isDisabled={!qs.length} />
          <Button
            variant="primary"
            label="이대로 정하고 다음"
            isDisabled={!allAnswered}
            onClick={() => props.onSubmit(qs.map((q) => ({ questionId: q.id, title: q.title, choice: answerFor(q.id)! })))}
          />
        </>
      }
    >
      {!autoPaused && (
        <Banner
          status="info"
          title={`답변하지 않으면 ${countdown}초 뒤 대화에서 자동 추려 결론을 정리합니다`}
          description="직접 고르시려면 아래 선택지를 누르거나 [계속 대화하기]로 도식 위에 접어 두고 회의를 이어가세요."
          collapsible={false}
          endContent={<Button size="sm" label="직접 고를게요" onClick={() => setAutoPaused(true)} />}
        />
      )}
      {d.intro && <Text display="block">{d.intro}</Text>}
      {qs.map((q) => (
        <VStack key={q.id} gap={2}>
          <HStack gap={2} vAlign="center">
            <Token size="sm" color="green" label={q.id} />
            <Heading level={4}>{q.title}</Heading>
          </HStack>
          {q.body && (
            <Text type="supporting" color="secondary" display="block">
              {q.body}
            </Text>
          )}
          <SelectableCardGroup
            label={q.title}
            isLabelHidden
            value={picked[q.id] && picked[q.id] !== '__custom' ? picked[q.id] : null}
            onChange={(v: string) => {
              setAutoPaused(true);
              setPicked((p) => ({ ...p, [q.id]: v }));
            }}
            orientation="vertical"
          >
            {q.options.map((o) => (
              <SelectableCard key={o.id} value={o.id} label={o.label} padding={3}>
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center">
                    <Text weight="semibold">{o.label}</Text>
                    {q.recommended === o.id && <Token size="sm" color="green" label="추천" />}
                  </HStack>
                  {o.desc && (
                    <Text type="supporting" color="secondary">
                      {o.desc}
                    </Text>
                  )}
                </VStack>
              </SelectableCard>
            ))}
          </SelectableCardGroup>
          <TextInput
            label="직접 입력"
            isLabelHidden
            placeholder="직접 입력"
            value={custom[q.id] ?? ''}
            onChange={(v) => {
              setAutoPaused(true);
              setCustom((c) => ({ ...c, [q.id]: v }));
              setPicked((p) => ({ ...p, [q.id]: '__custom' }));
            }}
            status={picked[q.id] === '__custom' && custom[q.id]?.trim() ? { type: 'success' } : undefined}
          />
          {q.recommendReason && (
            <Text type="supporting" color="secondary" display="block">
              추천 이유: {q.recommendReason}
            </Text>
          )}
        </VStack>
      ))}
    </Modal>
  );
}

function SummaryView({
  summary,
  autoResolved,
  onSave,
  onClose,
}: {
  summary: ConclusionSummary;
  autoResolved?: boolean;
  onSave: (s: ConclusionSummary) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      wide
      title="회의 결론"
      mood="happy"
      subtitle={summary.title}
      onClose={onClose}
      footer={
        <>
          <Spacer />
          <Button label="도식 위로 접기" onClick={onClose} />
          <Button variant="primary" label="결론과 회의 기록 저장" onClick={() => onSave(summary)} />
        </>
      }
    >
      {autoResolved && (
        <Banner
          status="info"
          title="대화 내용에서 최종 결론을 추려 정리했습니다"
          description="별도 답변 없이 지금까지의 회의 발언과 도식을 바탕으로 도담이가 추린 항목이 포함되어 있습니다."
          collapsible={false}
        />
      )}
      <Banner status="success" title="목표 달성" description={summary.goalMet} collapsible={false} />
      <VStack gap={2}>
        <Heading level={4}>결정</Heading>
        {summary.decisions.length ? (
          <List hasDividers density="compact" edge="flush">
            {summary.decisions.map((d, i) => (
              <ListItem
                key={i}
                label={
                  <Text>
                    <Text weight="semibold">{d.title}</Text> — {d.choice}
                  </Text>
                }
                description={d.reason}
              />
            ))}
          </List>
        ) : (
          <Text color="secondary">없음</Text>
        )}
      </VStack>
      <VStack gap={2}>
        <Heading level={4}>할 일</Heading>
        {summary.actions.length ? (
          <Table
            data={summary.actions.map((a, i) => ({ id: String(i), ...a }))}
            columns={[
              { key: 'task', header: '할 일' },
              { key: 'owner', header: '담당', width: { type: 'pixel', value: 120 } },
              { key: 'due', header: '기한', width: { type: 'pixel', value: 120 } },
            ]}
          />
        ) : (
          <Text color="secondary">없음</Text>
        )}
      </VStack>
      {summary.openIssues.length > 0 && (
        <VStack gap={2}>
          <Heading level={4}>남은 문제</Heading>
          <List density="compact" edge="flush" listStyle="disc">
            {summary.openIssues.map((o, i) => (
              <ListItem key={i} label={o} />
            ))}
          </List>
        </VStack>
      )}
    </Modal>
  );
}

// ───────── 노드 고치기 ─────────
export function NodeEditModal(props: {
  initial: { label: string; detail?: string; kind: NodeKind };
  onSave: (v: { label: string; detail?: string; kind: NodeKind }) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(props.initial.label);
  const [detail, setDetail] = useState(props.initial.detail ?? '');
  const [kind, setKind] = useState<NodeKind>(props.initial.kind);
  const save = () => label.trim() && props.onSave({ label: label.trim(), detail: detail.trim() || undefined, kind });
  return (
    <Modal
      purpose="form"
      title="카드 고치기"
      subtitle="고친 내용은 다음 갱신 때 도담이에게 전달되어 같은 실수를 되풀이하지 않습니다"
      onClose={props.onClose}
      footer={
        <>
          <Button variant="destructive" label="삭제" onClick={props.onDelete} />
          <Spacer />
          <Button label="취소" onClick={props.onClose} />
          <Button variant="primary" label="저장" onClick={save} isDisabled={!label.trim()} />
        </>
      }
    >
      <HStack gap={1} wrap="wrap">
        {NODE_KINDS.map((k) => (
          <Token key={k} color={kind === k ? KIND_COLOR_NAME[k] : 'default'} label={KIND_LABEL[k]} onClick={() => setKind(k)} />
        ))}
      </HStack>
      <TextInput label="내용" value={label} onChange={setLabel} onEnter={save} hasAutoFocus width="100%" />
      <TextInput label="설명" isOptional value={detail} onChange={setDetail} onEnter={save} width="100%" />
    </Modal>
  );
}

// ───────── AI(Claude / Gemini / 로컬 LLM) 계정·서버 관리 / 한도 초과 모달 ─────────
export function RateLimitModal(props: {
  provider?: CliProvider;
  kind: 'rate_limit' | 'auth' | 'switch';
  message?: string;
  onResumed: (email?: string) => void;
  onClose: () => void;
}) {
  const provider: CliProvider = props.provider ?? 'claude';
  const isOllama = provider === 'ollama';
  const brand =
    provider === 'agy' ? 'Gemini (agy)' : provider === 'gemini' ? 'Gemini' : isOllama ? '로컬 LLM (Ollama)' : 'Claude';
  const resetEndpoint =
    provider === 'agy'
      ? '/api/agy/reset'
      : provider === 'gemini'
        ? '/api/gemini/reset'
        : isOllama
          ? '/api/ollama/reset'
          : '/api/claude/reset';

  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<CliAuthStatus | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);
  const [err, setErr] = useState('');

  const confirmAndResume = async (override?: CliAuthStatus) => {
    setChecking(true);
    setErr('');
    try {
      if (isOllama) {
        await postJson('/api/ollama/start', {});
        const r = await postJson<{ ok: true } & OllamaStatus>('/api/ollama/reset', {});
        if (!r.running) {
          setErr('아직 Ollama 로컬 서버가 실행되지 않았습니다. 위에서 [Ollama 켜기]를 누른 뒤 다시 시도해 주세요.');
          return;
        }
        props.onResumed();
        return;
      }
      const r = await postJson<{ ok: true } & CliAuthStatus>(resetEndpoint, {});
      const loggedIn = override?.loggedIn ?? r.loggedIn;
      if (!loggedIn) {
        setErr(`아직 ${brand} 로그인이 확인되지 않았습니다. 위에서 로그인을 마친 뒤 다시 눌러 주세요.`);
        return;
      }
      props.onResumed(override?.email ?? r.email);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setChecking(false);
    }
  };

  const title = isOllama
    ? '로컬 LLM (Ollama) 상태 및 모델 관리'
    : props.kind === 'switch'
      ? `${brand} 계정 관리`
      : props.kind === 'auth'
        ? `${brand} 로그인이 필요합니다`
        : `${brand} 사용 한도에 걸렸습니다`;
  const subtitle = isOllama
    ? '내 PC에서 실행 중인 Ollama 서버 상태와 설치된 모델을 확인하고 세션을 새로고침할 수 있습니다.'
    : props.kind === 'switch'
      ? `이 화면에서 바로 ${brand} 계정을 확인하거나 다른 계정으로 로그인할 수 있습니다.`
      : '자동 갱신 간격을 늘리지 않고 잠시 멈췄습니다. 여기서 바로 다른 계정으로 로그인한 뒤 이어서 진행하세요.';

  return (
    <Modal
      wide
      title={title}
      subtitle={subtitle}
      mood="listening"
      onClose={props.onClose}
      footer={
        <>
          <Button label="닫기" onClick={props.onClose} />
          <Spacer />
          <Button
            variant="primary"
            label={
              checking
                ? '연결 확인 중…'
                : isOllama
                  ? '세션 새로고침 · 이어서 진행'
                  : props.kind === 'switch'
                    ? '이 계정으로 적용 · 재개'
                    : '로그인 완료 · 이어서 진행'
            }
            isLoading={checking}
            isDisabled={
              isOllama
                ? !!ollamaStatus?.pulling
                : status
                  ? !status.loggedIn || status.loginState === 'pending'
                  : false
            }
            onClick={() => void confirmAndResume()}
          />
        </>
      }
    >
      {props.message && (
        <Banner
          status="warning"
          title={isOllama ? '로컬 LLM 연결 확인 필요' : props.kind === 'auth' ? '인증이 필요합니다' : '현재 계정 사용 한도 초과'}
          description={props.message}
          collapsible={false}
        />
      )}
      {isOllama ? (
        <OllamaBox onStatus={setOllamaStatus} />
      ) : (
        <AiAuthBox
          provider={provider}
          onStatus={setStatus}
          onLoginComplete={(next) => {
            setStatus(next);
            setErr('');
          }}
        />
      )}
      {err && <Banner status="error" title="확인하지 못했습니다" description={err} collapsible={false} />}
    </Modal>
  );
}
