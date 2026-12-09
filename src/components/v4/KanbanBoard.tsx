// 시안 4: 도식을 선 그래프 대신 "안건별 칸 + 카드"로 보여 준다.
// 같은 노드 데이터(React Flow nodes)를 그대로 읽어서 칸으로 나눌 뿐이라, 그래프 보기와 언제든 오갈 수 있다.
// 모양은 Astryx 칸반 템플릿(kanban-board)을 따른다: 칸 = muted Card + Layout 머리줄, 항목 = 기본 Card, 종류 = Token.
import { Button, Card, EmptyState, Icon, IconButton, Text, Token } from '@astryxdesign/core';
import { Heading } from '@astryxdesign/core/Text';
import { HStack, Layout, LayoutContent, LayoutHeader, VStack } from '@astryxdesign/core/Layout';
import { ChevronRightIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import { KIND_LABEL } from '../../../shared/types';
import type { MeetingFlowNode } from '../MeetingNode';
import { Dodami } from './Dodami';
import { KIND_COLOR_NAME, KIND_ORDER, KIND_SVG } from './kinds';

const SHOW = 4;

interface Column {
  id: string;
  title: string;
  cards: MeetingFlowNode[];
}

function isGoal(n: MeetingFlowNode) {
  return n.data.kind === 'agenda' && !n.data.parent && /^목표/.test(n.data.label);
}

export function buildColumns(nodes: MeetingFlowNode[]): { goal?: MeetingFlowNode; columns: Column[] } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const goal = nodes.find(isGoal);
  const colNodes = nodes
    .filter((n) => n.data.kind === 'agenda' && n !== goal)
    .sort((a, b) => a.data.label.localeCompare(b.data.label, 'ko', { numeric: true }));
  const colIds = new Set(colNodes.map((n) => n.id));
  const columns = new Map<string, Column>(colNodes.map((n) => [n.id, { id: n.id, title: n.data.label.replace(/^안건\s*/, '안건 '), cards: [] }]));
  const etc: Column = { id: '__etc', title: '기타 논의', cards: [] };

  for (const n of nodes) {
    if (n.data.kind === 'agenda') continue;
    // 부모를 따라 올라가 처음 만나는 안건 칸에 넣는다.
    let p = n.data.parent;
    const seen = new Set<string>();
    while (p && !colIds.has(p) && !seen.has(p)) {
      seen.add(p);
      p = byId.get(p)?.data.parent;
    }
    (p && columns.get(p) ? columns.get(p)! : etc).cards.push(n);
  }
  const order = (n: MeetingFlowNode) => KIND_ORDER[n.data.kind] * 1e6 - (Number(n.id.replace(/\D/g, '')) || 0);
  const list = [...columns.values(), ...(etc.cards.length ? [etc] : [])];
  for (const c of list) c.cards.sort((a, b) => order(a) - order(b));
  return { goal, columns: list };
}

function BoardCard({
  node,
  parent,
  active,
  onEdit,
  onEvidence,
}: {
  node: MeetingFlowNode;
  parent?: MeetingFlowNode;
  active?: boolean;
  onEdit: (id: string) => void;
  onEvidence?: (node: MeetingFlowNode) => void;
}) {
  const d = node.data;
  return (
    <Card
      padding={3}
      className={`kb-card ${d.kind === 'decision' ? 'is-decision' : ''} ${active ? 'is-evidence-active' : ''}`}
      onDoubleClick={() => onEdit(node.id)}
      aria-description="두 번 누르면 고칠 수 있어요"
    >
      {/* key 가 바뀌면 다시 그려져 반짝임 애니메이션이 한 번 돈다 */}
      <VStack gap={2} key={d.flash ?? 0} className="kb-card-inner">
        <HStack gap={1} vAlign="center" hAlign="between">
          <HStack gap={1} vAlign="center">
            <Token size="sm" color={KIND_COLOR_NAME[d.kind]} label={KIND_LABEL[d.kind]} icon={<Icon icon={KIND_SVG[d.kind]} size="xsm" />} />
            {d.byHost && <Icon icon={PencilSquareIcon} size="sm" color="secondary" />}
          </HStack>
          {onEvidence && (
            <IconButton
              size="sm"
              variant={active ? 'secondary' : 'ghost'}
              icon={<Icon icon={ChevronRightIcon} />}
              label="근거 자막 보기"
              tooltip="근거가 된 자막으로 이동"
              onClick={(e) => {
                e.stopPropagation();
                onEvidence(node);
              }}
            />
          )}
        </HStack>
        <Text weight="semibold" display="block">{d.label}</Text>
        {d.detail && (
          <Text type="supporting" color="secondary" display="block" maxLines={2}>
            {d.detail}
          </Text>
        )}
        {parent && parent.data.kind !== 'agenda' && (
          <Text type="supporting" color="secondary" display="block" maxLines={1}>
            ↳ {parent.data.label}
          </Text>
        )}
      </VStack>
    </Card>
  );
}

export function KanbanBoard({
  nodes,
  activeNodeId,
  onEdit,
  onEvidence,
  busy,
}: {
  nodes: MeetingFlowNode[];
  activeNodeId?: string;
  onEdit: (id: string) => void;
  onEvidence?: (node: MeetingFlowNode) => void;
  busy: boolean;
}) {
  const { columns } = useMemo(() => buildColumns(nodes), [nodes]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  if (!columns.length) {
    return (
      <EmptyState
        icon={<Dodami mood={busy ? 'thinking' : 'body'} size={120} />}
        title={busy ? '도담이가 안건 칸을 만드는 중' : '아직 안건이 없습니다'}
        description="말이 쌓이면 안건별로 카드가 생깁니다."
      />
    );
  }

  return (
    <HStack gap={3} className="kb">
      {columns.map((col) => {
        const expanded = open[col.id];
        const shown = expanded ? col.cards : col.cards.slice(0, SHOW);
        const rest = col.cards.length - shown.length;
        return (
          <Card key={col.id} variant="muted" padding={0} className="kb-col">
            <Layout
              height="fill"
              header={
                <LayoutHeader hasDivider padding={3}>
                  <HStack hAlign="between" vAlign="center" gap={2}>
                    <Heading level={4} accessibilityLevel={3} maxLines={1}>
                      {col.title}
                    </Heading>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {col.cards.length}
                    </Text>
                  </HStack>
                </LayoutHeader>
              }
              content={
                <LayoutContent padding={2}>
                  <VStack gap={2}>
                    {shown.map((n) => (
                      <BoardCard
                        key={n.id}
                        node={n}
                        parent={n.data.parent ? byId.get(n.data.parent) : undefined}
                        active={activeNodeId === n.id}
                        onEdit={onEdit}
                        onEvidence={onEvidence}
                      />
                    ))}
                    {!col.cards.length && (
                      <Text type="supporting" color="secondary" justify="center" display="block">
                        아직 논의 전
                      </Text>
                    )}
                    {col.cards.length > SHOW && (
                      <Button
                        variant="ghost"
                        size="sm"
                        width="100%"
                        label={expanded ? '접기' : `외 ${rest}개 보기`}
                        onClick={() => setOpen((o) => ({ ...o, [col.id]: !expanded }))}
                      />
                    )}
                  </VStack>
                </LayoutContent>
              }
            />
          </Card>
        );
      })}
    </HStack>
  );
}
