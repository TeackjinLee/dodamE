// 회의 결과 한 장('결과' 보기): 주제 비종속(Topic-agnostic) 범용 블록 렌더러.
// 어떤 회의 주제든 공통 블록(flow · agendas · metrics · actions · open)을 조합해 그리며,
// 발언이 쌓일수록 같은 자리에 제안(점선) -> 확정(실선)이 채워지고 클릭 시 근거 자막으로 이동한다.

import { Button, Icon, Text, Token } from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ArrowDownTrayIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { toPng } from 'html-to-image';
import { Fragment, useRef, useState } from 'react';
import type {
  AgendaOutcomeItem,
  FlowStepItem,
  MetricResultItem,
  ResultBlock,
  ResultSheet,
  SlotStatus,
} from '../../lib/resultState';
import { Dodami } from './Dodami';

export interface ResultEvidenceTarget {
  itemId: string;
  label: string;
  segIds: number[];
}

const BAR_PALETTE = ['#16a34a', '#2563eb', '#d97706', '#0d9488', '#7c3aed'];

const KIND_BADGE: Record<
  AgendaOutcomeItem['highlights'][number]['kind'],
  { label: string; color: 'green' | 'blue' | 'orange' | 'pink' }
> = {
  decision: { label: '결정', color: 'green' },
  claim: { label: '제안', color: 'blue' },
  question: { label: '질문', color: 'orange' },
  action: { label: '할 일', color: 'pink' },
};

function blockBadge(
  block: ResultBlock,
  sheetStarted: boolean,
): { label: string; color: 'green' | 'orange' | 'gray' } {
  if (block.kind === 'actions') {
    if (block.status === 'confirmed') return { label: '담당 배정', color: 'green' };
    if (block.status === 'proposed') return { label: '제안', color: 'orange' };
    return { label: block.emptyLabel ?? '담당 미정', color: 'gray' };
  }
  if (block.kind === 'open') {
    return block.items.length > 0
      ? { label: `${block.items.length}건 논의 중`, color: 'orange' }
      : { label: '정리 완료', color: 'green' };
  }
  if (block.status === 'confirmed') return { label: '확정', color: 'green' };
  if (block.status === 'proposed') return { label: block.kind === 'flow' ? '제안' : '논의 중', color: 'orange' };
  if (block.kind === 'metrics' && sheetStarted) return { label: '논의 중', color: 'orange' };
  return { label: block.kind === 'agendas' ? '시작 대기' : '미정', color: 'gray' };
}

/** 흐름(flow) 단계 사이를 잇는 SVG 화살표 (제안=점선, 확정=초록 실선, 미정=연한 점선) */
function FlowConnector({ status }: { status: SlotStatus }) {
  const confirmed = status === 'confirmed';
  const proposed = status === 'proposed';
  const stroke = confirmed ? '#16a34a' : proposed ? '#d97706' : '#cbd5e1';
  return (
    <svg className="rb-arrow" viewBox="0 0 56 24" width="56" height="24" aria-hidden="true">
      <line
        x1="2"
        y1="12"
        x2="44"
        y2="12"
        stroke={stroke}
        strokeWidth={confirmed ? 2.5 : 2}
        strokeDasharray={confirmed ? undefined : '5 4'}
        strokeLinecap="round"
      />
      <path
        d="M39 6 L49 12 L39 18"
        fill="none"
        stroke={stroke}
        strokeWidth={confirmed ? 2.5 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 연속된 비-전폭 블록을 하단 반응형 그리드 묶음으로 그룹화한다. */
function groupBlocks(blocks: ResultBlock[]): Array<{ full: true; block: ResultBlock } | { full: false; blocks: ResultBlock[] }> {
  const out: Array<{ full: true; block: ResultBlock } | { full: false; blocks: ResultBlock[] }> = [];
  for (const b of blocks) {
    if (b.fullWidth) {
      out.push({ full: true, block: b });
    } else {
      const prev = out.at(-1);
      if (prev && !prev.full) prev.blocks.push(b);
      else out.push({ full: false, blocks: [b] });
    }
  }
  return out;
}

export function ResultBoard(props: {
  sheet: ResultSheet;
  activeItemId?: string;
  onSelectEvidence?: (target: ResultEvidenceTarget) => void;
  /** 외부에서 PNG 저장 완료 알림을 받고 싶을 때 */
  onExported?: (filename: string) => void;
  /** 데모처럼 독립 화면일 때 카드 상단에 회의 제목까지 함께 포함 */
  showHeader?: boolean;
}) {
  const { sheet, activeItemId, onSelectEvidence, showHeader = true } = props;
  const captureRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);

  const isCompleted = sheet.overallStatus === 'completed';
  const hasContent = sheet.overallStatus !== 'empty';

  const exportPng = async () => {
    if (!captureRef.current) return;
    setSaving(true);
    try {
      const dataUrl = await toPng(captureRef.current, {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        filter: (node) => !(node instanceof HTMLElement && node.dataset.noExport === 'true'),
      });
      const slug = (sheet.title || 'dodami-result').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 32);
      const filename = `${slug}-결과.png`;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      a.click();
      props.onExported?.(filename);
    } finally {
      setSaving(false);
    }
  };

  const trigger = (itemId: string, label: string, segIds: number[]) => {
    if (!onSelectEvidence || !segIds.length) return;
    onSelectEvidence({ itemId, label, segIds });
  };

  const exportButton = (
    <div data-no-export="true">
      <Button
        size="sm"
        variant={isCompleted ? 'primary' : 'secondary'}
        icon={<Icon icon={ArrowDownTrayIcon} />}
        label={saving ? '저장 중…' : '결과 이미지 저장'}
        isDisabled={!hasContent || saving}
        onClick={() => void exportPng()}
      />
    </div>
  );

  const firstBlockId = sheet.blocks[0]?.id;

  const renderFlowBlock = (block: Extract<ResultBlock, { kind: 'flow' }>) => {
    const badge = blockBadge(block, hasContent);
    const items: FlowStepItem[] = block.items;
    return (
      <section key={block.id} className={`rb-section rb-route-box state-${block.status}`}>
        <div className="rb-sec-head">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{block.title}</Text>
            <Token size="sm" color={badge.color} label={badge.label} />
            {block.subtitle && (
              <Text type="supporting" color="secondary">
                {block.subtitle}
              </Text>
            )}
          </HStack>
          {!showHeader && block.id === firstBlockId && exportButton}
        </div>

        <div
          className="rb-route-track"
          style={{ gridTemplateColumns: items.map(() => 'minmax(160px, 1fr)').join(' auto ') }}
        >
          {items.map((step, idx) => {
            const clickable = step.sourceSegIds.length > 0 && !!onSelectEvidence;
            const isActive = activeItemId === step.id;
            const nextStep = items[idx + 1];
            const connStatus: SlotStatus =
              step.status === 'confirmed' && nextStep?.status === 'confirmed'
                ? 'confirmed'
                : step.status !== 'empty' && nextStep?.status !== 'empty'
                  ? 'proposed'
                  : 'empty';
            const displayLabel = step.value ? `${step.label} ${step.value}` : step.label;

            return (
              <Fragment key={step.id}>
                <div
                  key={`${step.id}-${step.updatedAt ?? 0}`}
                  role={clickable ? 'button' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  className={`rb-stop state-${step.status} ${step.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                  onClick={() => trigger(step.id, displayLabel, step.sourceSegIds)}
                  onKeyDown={(e) => {
                    if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      trigger(step.id, displayLabel, step.sourceSegIds);
                    }
                  }}
                >
                  {step.status === 'empty' ? (
                    <div className="rb-stop-empty">
                      <span className="rb-stop-idx">{idx + 1}</span>
                      <Text type="supporting" color="secondary">
                        단계 미정
                      </Text>
                    </div>
                  ) : (
                    <>
                      <div className="rb-stop-top">
                        <HStack gap={1} vAlign="center">
                          <span className={`rb-stop-idx state-${step.status}`}>{idx + 1}</span>
                          <Token
                            size="sm"
                            color={step.status === 'confirmed' ? 'green' : 'orange'}
                            label={step.status === 'confirmed' ? '확정' : '제안'}
                          />
                        </HStack>
                        {clickable && (
                          <span className="rb-ev-chevron" title="근거 자막 보기" data-no-export="true">
                            <Icon icon={ChevronRightIcon} size="sm" color={isActive ? 'accent' : 'secondary'} />
                          </span>
                        )}
                      </div>
                      <div className="rb-stop-main">
                        <span className="rb-stop-city">{step.label}</span>
                        {step.value ? (
                          <span className={`rb-stop-nights state-${step.status}`}>{step.value}</span>
                        ) : (
                          <span className="rb-stop-nights is-pending">세부 미정</span>
                        )}
                      </div>
                      {step.tags.length > 0 && (
                        <div className="rb-stop-tags">
                          {step.tags.map((t) => (
                            <span key={t} className="rb-tag">
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                {idx < items.length - 1 && <FlowConnector status={connStatus} />}
              </Fragment>
            );
          })}
        </div>
      </section>
    );
  };

  const renderAgendasBlock = (block: Extract<ResultBlock, { kind: 'agendas' }>) => {
    const badge = blockBadge(block, hasContent);
    return (
      <section key={block.id} className={`rb-section rb-agendas-box state-${block.status}`}>
        <div className="rb-sec-head">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{block.title}</Text>
            <Token size="sm" color={badge.color} label={badge.label} />
            <Text type="supporting" color="secondary">
              {block.items.length}개 안건
            </Text>
          </HStack>
          {!showHeader && block.id === firstBlockId && exportButton}
        </div>

        <div className="rb-agendas-grid">
          {block.items.map((ag, idx) => {
            const agBadge =
              ag.status === 'confirmed'
                ? { label: '확정', color: 'green' as const }
                : ag.status === 'proposed'
                  ? { label: '논의 중', color: 'orange' as const }
                  : { label: '논의 전', color: 'gray' as const };
            return (
              <div key={`${ag.id}-${ag.updatedAt ?? 0}`} className={`rb-agenda-card state-${ag.status}`}>
                <div className="rb-agenda-head">
                  <HStack gap={1} vAlign="center" style={{ minWidth: 0 }}>
                    <span className={`rb-stop-idx state-${ag.status}`}>{idx + 1}</span>
                    <span className="rb-agenda-title">{ag.title}</span>
                  </HStack>
                  <Token size="sm" color={agBadge.color} label={agBadge.label} />
                </div>

                {ag.highlights.length === 0 ? (
                  <div className="rb-agenda-empty">
                    <Text type="supporting" color="secondary">
                      발언이 쌓이면 핵심 결정이 여기에 채워집니다
                    </Text>
                  </div>
                ) : (
                  <div className="rb-agenda-list">
                    {ag.highlights.map((h) => {
                      const clickable = h.sourceSegIds.length > 0 && !!onSelectEvidence;
                      const isActive = activeItemId === h.id;
                      const kb = KIND_BADGE[h.kind];
                      return (
                        <div
                          key={`${h.id}-${h.updatedAt ?? 0}`}
                          role={clickable ? 'button' : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          className={`rb-agenda-row kind-${h.kind} ${h.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                          onClick={() => trigger(h.id, h.label, h.sourceSegIds)}
                          onKeyDown={(e) => {
                            if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              trigger(h.id, h.label, h.sourceSegIds);
                            }
                          }}
                        >
                          <div className="rb-agenda-row-main">
                            <HStack gap={1} vAlign="center" wrap="wrap">
                              <Token size="sm" color={kb.color} label={kb.label} />
                              <span className="rb-agenda-row-label">{h.label}</span>
                            </HStack>
                            {h.detail && <div className="rb-agenda-row-detail">{h.detail}</div>}
                          </div>
                          {clickable && (
                            <span className="rb-ev-chevron" title="근거 자막 보기" data-no-export="true">
                              <Icon icon={ChevronRightIcon} size="sm" color={isActive ? 'accent' : 'secondary'} />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const renderMetricsBlock = (block: Extract<ResultBlock, { kind: 'metrics' }>) => {
    const badge = blockBadge(block, hasContent);
    const barItems: MetricResultItem[] = block.showBars
      ? [...block.items].filter((x) => x.numeric !== undefined).sort((a, b) => (b.numeric ?? 0) - (a.numeric ?? 0))
      : [];
    const maxNumeric = Math.max(1, ...barItems.map((x) => x.numeric ?? 0));
    const useBars = !!block.showBars && barItems.length >= 2;

    return (
      <section
        key={`${block.id}-${block.updatedAt ?? 0}`}
        className={`rb-section rb-budget-box state-${block.status} ${block.updatedAt ? 'rb-flash' : ''}`}
      >
        <div className="rb-sec-head">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">{block.title}</Text>
            <Token size="sm" color={badge.color} label={badge.label} />
          </HStack>
          <HStack gap={2} vAlign="center">
            {block.sourceSegIds.length > 0 && onSelectEvidence && (
              <button
                type="button"
                className="rb-link-btn"
                data-no-export="true"
                onClick={() => trigger(`${block.id}-head`, block.title, block.sourceSegIds)}
              >
                근거 자막 <Icon icon={ChevronRightIcon} size="xsm" />
              </button>
            )}
            {!showHeader && block.id === firstBlockId && exportButton}
          </HStack>
        </div>

        {block.status === 'empty' && !block.items.length ? (
          <div className="rb-placeholder">
            <Text type="supporting" color="secondary">
              {hasContent ? '수치·기준 논의 중' : '합의된 수치·기준이 여기에 표시됩니다'}
            </Text>
          </div>
        ) : (
          <VStack gap={3}>
            {block.headline && (
              <div
                role={onSelectEvidence && block.sourceSegIds.length ? 'button' : undefined}
                tabIndex={onSelectEvidence && block.sourceSegIds.length ? 0 : undefined}
                className={`rb-budget-total ${activeItemId === `${block.id}-head` ? 'is-active' : ''}`}
                onClick={() => trigger(`${block.id}-head`, `${block.title} ${block.headline!.value}`, block.sourceSegIds)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    trigger(`${block.id}-head`, `${block.title} ${block.headline!.value}`, block.sourceSegIds);
                  }
                }}
              >
                <div className="rb-budget-num">{block.headline.value}</div>
                {block.headline.note && (
                  <Text type="supporting" color="secondary">
                    {block.headline.note}
                  </Text>
                )}
              </div>
            )}

            {useBars ? (
              <div className="rb-bars">
                {barItems.map((item, idx) => {
                  const pct = Math.max(8, Math.round(((item.numeric ?? 0) / maxNumeric) * 100));
                  const isActive = activeItemId === item.id;
                  const clickable = item.sourceSegIds.length > 0 && !!onSelectEvidence;
                  return (
                    <div
                      key={`${item.id}-${item.updatedAt ?? 0}`}
                      role={clickable ? 'button' : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      className={`rb-bar-row ${item.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                      onClick={() => trigger(item.id, `${item.label} ${item.valueText}`, item.sourceSegIds)}
                      onKeyDown={(e) => {
                        if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          trigger(item.id, `${item.label} ${item.valueText}`, item.sourceSegIds);
                        }
                      }}
                    >
                      <span className="rb-bar-label" title={item.label}>
                        {item.label}
                      </span>
                      <svg className="rb-bar-svg" viewBox="0 0 100 7" preserveAspectRatio="none" aria-hidden="true">
                        <rect x="0" y="0" width="100" height="7" rx="3.5" fill="#e2e8f0" />
                        <rect
                          x="0"
                          y="0"
                          width={pct}
                          height="7"
                          rx="3.5"
                          fill={BAR_PALETTE[idx % BAR_PALETTE.length]}
                          opacity={item.status === 'proposed' ? 0.55 : 1}
                        />
                      </svg>
                      <span className="rb-bar-val">
                        {item.valueText}
                        {clickable && (
                          <span className="rb-row-chevron" data-no-export="true">
                            ›
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rb-metric-kv-list">
                {block.items.map((item) => {
                  const isActive = activeItemId === item.id;
                  const clickable = item.sourceSegIds.length > 0 && !!onSelectEvidence;
                  return (
                    <div
                      key={`${item.id}-${item.updatedAt ?? 0}`}
                      role={clickable ? 'button' : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      className={`rb-metric-kv-row state-${item.status} ${item.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                      onClick={() => trigger(item.id, `${item.label} (${item.valueText})`, item.sourceSegIds)}
                      onKeyDown={(e) => {
                        if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          trigger(item.id, `${item.label} (${item.valueText})`, item.sourceSegIds);
                        }
                      }}
                    >
                      <div className="rb-metric-kv-text">
                        <span className="rb-metric-kv-label">{item.label}</span>
                        {item.detail && <span className="rb-metric-kv-detail">{item.detail}</span>}
                      </div>
                      <span className={`rb-metric-kv-val state-${item.status}`}>{item.valueText}</span>
                      {clickable && (
                        <span className="rb-ev-chevron" title="근거 자막 보기" data-no-export="true">
                          <Icon icon={ChevronRightIcon} size="sm" color={isActive ? 'accent' : 'secondary'} />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </VStack>
        )}
      </section>
    );
  };

  const renderActionsBlock = (block: Extract<ResultBlock, { kind: 'actions' }>) => {
    const badge = blockBadge(block, hasContent);
    const placeholderSlots = [1, 2, 3];

    return (
      <section
        key={`${block.id}-${block.updatedAt ?? 0}`}
        className={`rb-section rb-res-box state-${block.status} ${block.updatedAt ? 'rb-flash' : ''}`}
      >
        <div className="rb-sec-head">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">{block.title}</Text>
            <Token size="sm" color={badge.color} label={badge.label} />
          </HStack>
          {!showHeader && block.id === firstBlockId && exportButton}
        </div>

        <div className="rb-res-list">
          {block.items.length === 0
            ? placeholderSlots.map((slotNum) => (
                <div key={`empty-${slotNum}`} className="rb-res-row state-empty">
                  <div className="rb-res-empty">
                    <span className="rb-res-slot-num">{slotNum}</span>
                    <Text type="supporting" color="secondary">
                      {block.emptyLabel ?? '담당 미정'}
                    </Text>
                  </div>
                </div>
              ))
            : block.items.map((r) => {
                const clickable = r.sourceSegIds.length > 0 && !!onSelectEvidence;
                const isActive = activeItemId === r.id;
                return (
                  <div
                    key={`${r.id}-${r.updatedAt ?? 0}`}
                    role={clickable ? 'button' : undefined}
                    tabIndex={clickable ? 0 : undefined}
                    className={`rb-res-row state-${r.status} ${r.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                    onClick={() => trigger(r.id, `${r.owner ?? ''} ${r.task}`.trim(), r.sourceSegIds)}
                    onKeyDown={(e) => {
                      if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        trigger(r.id, `${r.owner ?? ''} ${r.task}`.trim(), r.sourceSegIds);
                      }
                    }}
                  >
                    <span className={`rb-res-owner state-${r.status}`}>{r.owner ?? '미정'}</span>
                    <span className="rb-res-scope">{r.task}</span>
                    {r.due && <span className="rb-res-due">{r.due}</span>}
                    {clickable && (
                      <span className="rb-ev-chevron" title="근거 자막 보기" data-no-export="true">
                        <Icon icon={ChevronRightIcon} size="sm" color={isActive ? 'accent' : 'secondary'} />
                      </span>
                    )}
                  </div>
                );
              })}
        </div>
      </section>
    );
  };

  const renderOpenBlock = (block: Extract<ResultBlock, { kind: 'open' }>) => {
    const badge = blockBadge(block, hasContent);
    return (
      <section key={block.id} className={`rb-section rb-open-box state-${block.status}`}>
        <div className="rb-sec-head">
          <HStack gap={2} vAlign="center">
            <Text weight="semibold">{block.title}</Text>
            <Token size="sm" color={badge.color} label={badge.label} />
          </HStack>
          {!showHeader && block.id === firstBlockId && exportButton}
        </div>

        {block.items.length === 0 ? (
          <div className="rb-placeholder">
            <Text type="supporting" color="secondary">
              남은 쟁점이 없습니다
            </Text>
          </div>
        ) : (
          <div className="rb-open-list">
            {block.items.map((o) => {
              const clickable = o.sourceSegIds.length > 0 && !!onSelectEvidence;
              const isActive = activeItemId === o.id;
              return (
                <div
                  key={`${o.id}-${o.updatedAt ?? 0}`}
                  role={clickable ? 'button' : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  className={`rb-open-row ${o.updatedAt ? 'rb-flash' : ''} ${clickable ? 'is-clickable' : ''} ${isActive ? 'is-active' : ''}`}
                  onClick={() => trigger(o.id, o.label, o.sourceSegIds)}
                  onKeyDown={(e) => {
                    if (clickable && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      trigger(o.id, o.label, o.sourceSegIds);
                    }
                  }}
                >
                  <span className="rb-open-mark" aria-hidden="true">
                    ?
                  </span>
                  <div className="rb-open-text">
                    <span className="rb-open-label">{o.label}</span>
                    {o.detail && <span className="rb-open-detail">{o.detail}</span>}
                  </div>
                  {clickable && (
                    <span className="rb-ev-chevron" title="근거 자막 보기" data-no-export="true">
                      <Icon icon={ChevronRightIcon} size="sm" color={isActive ? 'accent' : 'secondary'} />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  const renderBlock = (block: ResultBlock) => {
    switch (block.kind) {
      case 'flow':
        return renderFlowBlock(block);
      case 'agendas':
        return renderAgendasBlock(block);
      case 'metrics':
        return renderMetricsBlock(block);
      case 'actions':
        return renderActionsBlock(block);
      case 'open':
        return renderOpenBlock(block);
    }
  };

  const groups = groupBlocks(sheet.blocks);

  return (
    <div className="rb-wrap">
      <div className="rb-sheet" ref={captureRef}>
        {showHeader && (
          <div className="rb-sheet-head">
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Dodami mood={isCompleted ? 'happy' : 'listening'} size={28} />
              <Heading level={3}>{sheet.title}</Heading>
              <Token
                size="sm"
                color={isCompleted ? 'green' : hasContent ? 'orange' : 'gray'}
                label={isCompleted ? '결론 완료' : hasContent ? '논의 중' : '시작 대기'}
              />
            </HStack>
            {exportButton}
          </div>
        )}

        {groups.map((g, gi) =>
          g.full ? (
            <Fragment key={g.block.id}>{renderBlock(g.block)}</Fragment>
          ) : (
            <div key={`grp-${gi}`} className="rb-lower">
              {g.blocks.map((b) => renderBlock(b))}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
