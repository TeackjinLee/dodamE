import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';

export const NODE_W = 230;
export const NODE_H = 92;
const GAP_X = 30;
const GAP_Y = 60;

function size(n: Node) {
  return { w: n.measured?.width ?? NODE_W, h: n.measured?.height ?? NODE_H };
}

function collides(x: number, y: number, nodes: Node[]) {
  return nodes.some((n) => {
    const { w, h } = size(n);
    return x < n.position.x + w + GAP_X && x + NODE_W + GAP_X > n.position.x && y < n.position.y + h + 20 && y + NODE_H + 20 > n.position.y;
  });
}

/** 기존 노드는 그대로 두고, 새 노드가 들어갈 빈자리를 찾는다. */
export function placeNode(nodes: Node[], parentId?: string): { x: number; y: number } {
  const parent = parentId ? nodes.find((n) => n.id === parentId) : undefined;
  if (parent) {
    // 부모 바로 아래에서 시작해, 한 줄에 최대 3칸(가운데·오른쪽·왼쪽)씩 채우고 아래 줄로 내려간다.
    const top = parent.position.y + size(parent).h + GAP_Y;
    for (let row = 0; row < 60; row++) {
      const y = top + row * (NODE_H + 24);
      for (const k of [0, 1, -1]) {
        const x = parent.position.x + k * (NODE_W + GAP_X);
        if (!collides(x, y, nodes)) return { x, y };
      }
    }
  }
  // 부모가 없으면 맨 윗줄 오른쪽 빈자리
  for (let k = 0; k < 200; k++) {
    const x = k * (NODE_W + GAP_X) * 3; // 안건마다 자식 3칸 폭만큼 띄운다

    if (!collides(x, 0, nodes)) return { x, y: 0 };
  }
  return { x: Math.random() * 800, y: Math.random() * 600 };
}

/** [정렬] 버튼: 나무 구조(부모 연결)만 보고 전체를 다시 배치한다. */
export function relayout<N extends Node>(nodes: N[], edges: Edge[]): N[] {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'TB', nodesep: 36, ranksep: 70, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) {
    const { w, h } = size(n);
    g.setNode(n.id, { width: w, height: h });
  }
  for (const e of edges) if (e.data?.tree && g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target);
  dagre.layout(g);
  return nodes.map((n) => {
    const p = g.node(n.id);
    const { w, h } = size(n);
    return p ? { ...n, position: { x: p.x - w / 2, y: p.y - h / 2 } } : n;
  });
}
