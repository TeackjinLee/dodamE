import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { KIND_LABEL, type NodeKind } from '../../shared/types';

export type MeetingNodeData = {
  kind: NodeKind;
  label: string;
  detail?: string;
  parent?: string;
  sourceSegIds?: number[];
  flash?: number; // 바뀔 때마다 숫자가 바뀌어 반짝임 애니메이션을 다시 튼다
  byHost?: boolean;
  onEvidence?: (id: string) => void;
};

export type MeetingFlowNode = Node<MeetingNodeData, 'meeting'>;

function MeetingNodeView({ id, data, selected }: NodeProps<MeetingFlowNode>) {
  return (
    <div className={`mnode kind-${data.kind} ${selected ? 'selected' : ''}`}>
      <Handle type="target" position={Position.Top} />
      <div key={data.flash ?? 0} className="mnode-inner">
        <div className="mnode-head">
          <span className="mnode-badge">{KIND_LABEL[data.kind]}</span>
          {data.byHost && <span className="mnode-host" title="진행자가 고친 노드">✎</span>}
          {data.onEvidence && (
            <button
              type="button"
              className="mnode-ev-btn nodrag nopan"
              title="근거가 된 자막으로 이동"
              aria-label="근거 자막 보기"
              onClick={(e) => {
                e.stopPropagation();
                data.onEvidence?.(id);
              }}
            >
              ›
            </button>
          )}
        </div>
        <div className="mnode-label">{data.label}</div>
        {data.detail && <div className="mnode-detail">{data.detail}</div>}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const MeetingNode = memo(MeetingNodeView);
export const nodeTypes = { meeting: MeetingNode };
