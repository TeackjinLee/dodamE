// 시작 화면의 "참고 프로젝트" 칸: 폴더 고르기 → 프로젝트 요약 → 이전 회의 이어서 하기
import { Banner, Button, Card, Dialog, EmptyState, Icon, List, Spinner, Text, TextInput, ToggleButton, Token } from '@astryxdesign/core';
import { DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { ArrowPathIcon, ArrowUturnLeftIcon, CodeBracketIcon, ComputerDesktopIcon, FolderIcon, FolderOpenIcon } from '@heroicons/react/24/outline';
import { useEffect, useState } from 'react';
import type { DirListing, ProjectInfo, ProjectMeeting, SessionSnapshot, UiAnalysis } from '../../shared/types';
import { postJson } from '../lib/api';

function fmtDate(ms: number) {
  return new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** 서버 폴더 목록으로 고르는 창 (브라우저는 실제 경로를 알려 주지 않아서) */
function FolderDialog(props: { start?: string; onPick: (path: string) => void; onClose: () => void }) {
  const [list, setList] = useState<DirListing>();
  const [error, setError] = useState('');
  const go = async (path?: string) => {
    setError('');
    try {
      const r = await fetch(`/api/fs/dirs${path ? `?path=${encodeURIComponent(path)}` : ''}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.message ?? '폴더를 열지 못했습니다');
      setList(data);
    } catch (e: any) {
      setError(e.message);
    }
  };
  useEffect(() => {
    void go(props.start || undefined);
  }, []);

  return (
    <Dialog isOpen onOpenChange={(o) => !o && props.onClose()} width={640} maxHeight="80dvh">
      <Layout
        height="fill"
        padding={4}
        header={<DialogHeader title="프로젝트 폴더 고르기" subtitle={list?.path ?? '불러오는 중…'} onOpenChange={(o) => !o && props.onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              <HStack gap={1} wrap="wrap">
                {list?.parent && <Button size="sm" variant="secondary" icon={<Icon icon={ArrowUturnLeftIcon} />} label="위로" onClick={() => void go(list.parent)} />}
                {list?.roots.map((r) => <Button key={r.path} size="sm" variant="ghost" label={r.name} onClick={() => void go(r.path)} />)}
              </HStack>
              {error && <Banner status="error" title={error} collapsible={false} />}
              {list && !list.dirs.length && <EmptyState isCompact title="하위 폴더가 없습니다" description="이 폴더를 그대로 고를 수 있습니다." />}
              {list && list.dirs.length > 0 && (
                <List hasDividers density="compact" edge="flush">
                  {list.dirs.map((d) => (
                    <ListItem
                      key={d.path}
                      startContent={<Icon icon={d.isProject ? CodeBracketIcon : FolderIcon} color={d.isProject ? 'green' : 'secondary'} />}
                      label={d.name}
                      endContent={d.isProject ? <Token size="sm" color="green" label="프로젝트" /> : undefined}
                      onClick={() => void go(d.path)}
                    />
                  ))}
                </List>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack gap={2} vAlign="center" hAlign="end">
              <Button label="취소" onClick={props.onClose} />
              <Button variant="primary" label="이 폴더 선택" isDisabled={!list} onClick={() => list && props.onPick(list.path)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

export function ProjectPicker(props: {
  path: string;
  recent: string[];
  goal: string;
  agenda: string;
  selectedUiFiles: string[];
  onUiFiles: (paths: string[]) => void;
  onPath: (path: string) => void;
  /** 확인된 프로젝트 (없으면 undefined) */
  onInfo: (info: ProjectInfo | undefined) => void;
  resume?: SessionSnapshot;
  onResume: (s: SessionSnapshot | undefined) => void;
}) {
  const [draft, setDraft] = useState(props.path);
  const [info, setInfo] = useState<ProjectInfo>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [opening, setOpening] = useState<string>();
  const [uiAnalysis, setUiAnalysis] = useState<UiAnalysis>();
  const [analyzingUi, setAnalyzingUi] = useState(false);

  const runUiAnalyze = async (projectPath: string, goalText: string, agendaText: string) => {
    setAnalyzingUi(true);
    try {
      const agendaLines = agendaText.split('\n').map((s) => s.trim()).filter(Boolean);
      const res = await postJson<UiAnalysis>('/api/project/analyze-ui', {
        path: projectPath,
        goal: goalText.trim(),
        agenda: agendaLines,
      });
      setUiAnalysis(res);
      props.onUiFiles(res.screens.map((s) => s.path));
    } catch {
      setUiAnalysis(undefined);
    } finally {
      setAnalyzingUi(false);
    }
  };

  // 프로젝트가 선택되어 있고 목표/안건이 바뀌면 관련 현재 화면을 자동으로 재분석한다.
  useEffect(() => {
    if (!info?.path) {
      setUiAnalysis(undefined);
      props.onUiFiles([]);
      return;
    }
    const t = window.setTimeout(() => void runUiAnalyze(info.path, props.goal, props.agenda), 350);
    return () => clearTimeout(t);
  }, [info?.path, props.goal, props.agenda]);

  const toggleUiFile = (filePath: string) => {
    const has = props.selectedUiFiles.includes(filePath);
    const next = has ? props.selectedUiFiles.filter((p) => p !== filePath) : [...props.selectedUiFiles, filePath];
    props.onUiFiles(next);
  };

  const inspect = async (path: string) => {
    const p = path.trim();
    setDraft(p);
    setError('');
    props.onResume(undefined);
    if (!p) {
      setInfo(undefined);
      props.onInfo(undefined);
      props.onPath('');
      return;
    }
    setLoading(true);
    try {
      const r = await postJson<ProjectInfo>('/api/project/inspect', { path: p });
      setInfo(r);
      props.onInfo(r);
      props.onPath(r.path);
      setDraft(r.path);
    } catch (e: any) {
      setInfo(undefined);
      props.onInfo(undefined);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // 지난번에 쓴 프로젝트가 있으면 바로 읽어 둔다.
  useEffect(() => {
    if (props.path) void inspect(props.path);
  }, []);

  const resume = async (m: ProjectMeeting) => {
    if (!info) return;
    setOpening(m.dir);
    try {
      props.onResume(await postJson<SessionSnapshot>('/api/project/session', { path: info.path, dir: m.dir }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setOpening(undefined);
    }
  };

  const clear = () => {
    setInfo(undefined);
    setDraft('');
    setError('');
    props.onInfo(undefined);
    props.onResume(undefined);
    props.onPath('');
  };

  const branchPreview = `feature/dodam-${today()}-${(props.goal || 'meeting').replace(/[\s~^:?*[\]\\@{}'"`,.!#$%&()+=;<>|/]+/g, '-').slice(0, 30)}`;

  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="end" wrap="wrap">
        <div className="grow">
          <TextInput
            label="참고 프로젝트 폴더"
            isOptional
            description="도담이가 이 프로젝트의 README·구조·이전 회의를 참고하고, 기록을 프로젝트 안 .dodami 폴더에 남깁니다"
            startIcon={<Icon icon={FolderIcon} />}
            value={draft}
            onChange={setDraft}
            onEnter={() => void inspect(draft)}
            placeholder="예: C:\Users\me\workspace\my-app"
            width="100%"
            hasClear
            isLoading={loading}
          />
        </div>
        <Button icon={<Icon icon={FolderOpenIcon} />} label="찾아보기" onClick={() => setBrowse(true)} />
        <Button label="확인" variant="secondary" isDisabled={!draft.trim() || loading} onClick={() => void inspect(draft)} />
      </HStack>

      {!info && props.recent.length > 0 && (
        <HStack gap={1} vAlign="center" wrap="wrap">
          <Text type="supporting" color="secondary">
            최근:
          </Text>
          {props.recent.map((r) => (
            <Token key={r} size="sm" label={r.split(/[\\/]/).filter(Boolean).pop() ?? r} description={r} onClick={() => void inspect(r)} />
          ))}
        </HStack>
      )}

      {error && <Banner status="error" title="프로젝트를 열지 못했습니다" description={error} collapsible={false} />}

      {info && (
        <Card variant="muted" padding={4}>
          <VStack gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Icon icon={CodeBracketIcon} color="green" />
              <Text weight="semibold">{info.name}</Text>
              {info.stack.map((s) => (
                <Token key={s} size="sm" color="blue" label={s} />
              ))}
              <Text type="supporting" color="secondary">
                파일 {info.files.toLocaleString()}개{info.files >= 5000 ? '+' : ''}
              </Text>
              <span className="spacer" />
              <Button size="sm" variant="ghost" label="해제" onClick={clear} />
            </HStack>
            {info.description && (
              <Text type="supporting" color="secondary" display="block">
                {info.description}
              </Text>
            )}

            {info.isGit ? (
              <Text type="supporting" display="block">
                지금 브랜치 <Token size="sm" label={info.branch ?? '(분리된 HEAD)'} />
                {props.resume?.branch ? (
                  <>
                    {' '}→ 이어서 하는 회의의 <Token size="sm" color="green" label={props.resume.branch} /> 로 옮깁니다.
                  </>
                ) : (
                  <>
                    {' '}에서 새 브랜치 <Token size="sm" color="green" label={branchPreview} /> 를 만들어 진행합니다.
                  </>
                )}
                {info.dirty > 0 && ` 커밋 안 한 변경 ${info.dirty}개는 그대로 따라갑니다.`} 커밋은 하지 않습니다.
              </Text>
            ) : (
              <Text type="supporting" color="secondary" display="block">
                git 저장소가 아니라 브랜치는 만들지 않습니다.
              </Text>
            )}

            {props.resume && (
              <Banner
                status="info"
                title={`이어서 하기: ${props.resume.meeting.goal || '(목표 없음)'}`}
                description={`${fmtDate(props.resume.savedAt)} 저장 · 발언 ${props.resume.transcript.length}개 · 도식 ${props.resume.nodes.length}개 · 목업 ${props.resume.mockups.length}개`}
                collapsible={false}
                endContent={<Button size="sm" label="새 회의로" onClick={() => props.onResume(undefined)} />}
              />
            )}

            {/* 현재 화면(UI/UX) 사전 분석 결과 */}
            <Card padding={3}>
              <VStack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Icon icon={ComputerDesktopIcon} color="teal" />
                  <Text weight="semibold">현재 화면(UI/UX) 사전 분석</Text>
                  {analyzingUi && <Spinner size="sm" label="현재 화면 분석 중" />}
                  {!analyzingUi && uiAnalysis && (
                    <Text type="supporting" color="secondary">
                      전체 화면 파일 {uiAnalysis.totalUiFiles.toLocaleString()}개 중 관련 화면 {uiAnalysis.screens.length}개 추출
                    </Text>
                  )}
                  {uiAnalysis?.uiStack.map((st) => (
                    <Token key={st} size="sm" color="teal" label={st} />
                  ))}
                  <span className="spacer" />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={ArrowPathIcon} />}
                    label="다시 분석"
                    isDisabled={analyzingUi}
                    onClick={() => info && void runUiAnalyze(info.path, props.goal, props.agenda)}
                  />
                </HStack>

                {!analyzingUi && uiAnalysis && uiAnalysis.screens.length > 0 && (
                  <>
                    <Text type="supporting" color="secondary">
                      선택한 기존 화면의 레이아웃·입력 변수·버튼·API·스타일 토큰을 도담이와 목업 생성기에 먼저 전달합니다.
                    </Text>
                    <List hasDividers density="compact" edge="flush">
                      {uiAnalysis.screens.map((s) => {
                        const included = props.selectedUiFiles.includes(s.path);
                        const meta = [
                          s.headings.length ? `화면 요소: ${s.headings.slice(0, 4).join(', ')}` : '',
                          s.controls.length ? `입력·버튼: ${s.controls.slice(0, 4).join(', ')}` : '',
                          s.apis.length ? `API: ${s.apis.slice(0, 2).join(', ')}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <ListItem
                            key={s.path}
                            label={s.path}
                            description={meta || '기존 화면 구조·마크업 발췌 포함'}
                            endContent={
                              <ToggleButton
                                size="sm"
                                label={included ? '분석 포함' : '제외'}
                                isPressed={included}
                                onPressedChange={() => toggleUiFile(s.path)}
                              >
                                {included ? '포함됨' : '제외'}
                              </ToggleButton>
                            }
                          />
                        );
                      })}
                    </List>
                    {uiAnalysis.styleTokens.length > 0 && (
                      <Text type="supporting" color="secondary" maxLines={2}>
                        추출된 스타일 토큰: {uiAnalysis.styleTokens.slice(0, 6).join(' · ')}
                      </Text>
                    )}
                  </>
                )}

                {!analyzingUi && uiAnalysis && uiAnalysis.screens.length === 0 && (
                  <Text type="supporting" color="secondary">
                    목표·안건과 일치하는 UI 화면 파일을 찾지 못했습니다. 회의 목표나 안건에 화면·기능 키워드를 적으면 관련 화면 코드를 자동으로 읽어 옵니다.
                  </Text>
                )}
              </VStack>
            </Card>

            {info.meetings.length > 0 && !props.resume && (
              <VStack gap={1}>
                <Text type="label">이전 회의</Text>
                <List hasDividers density="compact" edge="flush">
                  {info.meetings.slice(0, 6).map((m) => (
                    <ListItem
                      key={m.dir}
                      label={m.goal || '(목표 없음)'}
                      description={`${fmtDate(m.savedAt)} · 발언 ${m.segments}개 · 도식 ${m.nodes}개${m.hasConclusion ? ' · 결론 있음' : ''}${m.branch ? ` · ${m.branch}` : ''}`}
                      endContent={<Button size="sm" label="이어서 하기" isLoading={opening === m.dir} onClick={() => void resume(m)} />}
                    />
                  ))}
                </List>
              </VStack>
            )}
          </VStack>
        </Card>
      )}

      {browse && (
        <FolderDialog
          start={draft || props.recent[0]}
          onClose={() => setBrowse(false)}
          onPick={(p) => {
            setBrowse(false);
            void inspect(p);
          }}
        />
      )}
    </VStack>
  );
}
