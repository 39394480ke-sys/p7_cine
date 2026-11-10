// The node canvas (React Flow), drawn entirely from the open project:
// - drag a node: its canvas_xy changes live, and the whole drag is one undo step;
// - drag from a node's right handle to another node: a new edge, only if the canvas stays one chain;
// - drop a key pose from the right-hand column: a new node at that spot;
// - click selects a node or an edge (Inspector shows it); deleting is the keyboard's job (useComposeKeys).

import "@xyflow/react/dist/style.css";
import {
  Background, Handle, MarkerType, Panel, Position, ReactFlow, useReactFlow,
  type Edge as RFEdge, type Node as RFNode, type NodeChange, type NodeProps,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";
import type { Edge } from "../../contracts";
import {
  GRID, addEdge, addNode, arrange, canConnect, chainOrder, commit, isEnd, snapXY, transient, useCompose,
} from "../../logic/compose";
import { useStore } from "../../logic/store";

export const TYPE_NAME: Record<Edge["type"], string> = { joint: "关节运动", linear: "直线", spline: "平滑曲线", orbit: "围绕目标" };

const EDGE_STYLE: Record<Edge["type"], { stroke: string; strokeDasharray?: string; strokeWidth: number }> = {
  joint: { stroke: "var(--text-dim)", strokeWidth: 1.5 },
  linear: { stroke: "var(--accent)", strokeWidth: 2 },
  spline: { stroke: "var(--accent)", strokeDasharray: "7 4", strokeWidth: 2 },
  orbit: { stroke: "var(--warn)", strokeDasharray: "2 4", strokeWidth: 2 },
};

type ShotData = { name: string; index: number | null; stop: boolean; dwell: number; issue: string | null };

function ShotNode({ data, selected }: NodeProps<RFNode<ShotData>>) {
  const border = data.issue ? "var(--danger)" : selected ? "var(--accent)" : "var(--line-2)";
  return (
    <div title={data.issue ?? undefined} style={{
      minWidth: 110, padding: "7px 12px", borderRadius: "var(--r)", background: selected ? "var(--selected)" : "var(--raised)",
      border: `1px solid ${border}`, boxShadow: selected ? "0 0 0 2px rgba(98,198,221,.25)" : "none", color: "var(--text)",
      fontSize: "var(--fs)", display: "flex", alignItems: "center", gap: 8,
    }}>
      <Handle type="target" position={Position.Left} style={{ background: "var(--line-3)", border: 0, width: 8, height: 8 }} />
      <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-faint)" }}>
        {data.index === null ? "··" : String(data.index + 1).padStart(2, "0")}
      </span>
      <span style={{ whiteSpace: "nowrap" }}>{data.name}</span>
      {data.stop && (
        <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--warn)" }}>
          停{data.dwell > 0 ? ` ${data.dwell.toFixed(1)}s` : ""}
        </span>
      )}
      <Handle type="source" position={Position.Right} style={{ background: "var(--accent)", border: 0, width: 8, height: 8 }} />
    </div>
  );
}

const nodeTypes = { shot: ShotNode };

export function Canvas() {
  const project = useCompose((s) => s.project);
  const selection = useCompose((s) => s.selection);
  const plan = useCompose((s) => s.plan);
  const keyposes = useStore((s) => s.keyposes);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const projectId = project?.id;
  const nodeCount = project?.nodes?.length ?? 0;
  const seen = useRef({ id: "", count: 0 });
  // a newly opened project, or a node added (it may land outside the view): show all of it
  useEffect(() => {
    const before = seen.current;
    seen.current = { id: projectId ?? "", count: nodeCount };
    if (!projectId || (before.id === projectId && nodeCount <= before.count)) return;
    const id = requestAnimationFrame(() => void fitView({ padding: 0.2, maxZoom: 1.2, duration: 200 }));
    return () => cancelAnimationFrame(id);
  }, [projectId, nodeCount, fitView]);

  const { nodes, edges } = useMemo(() => {
    if (!project) return { nodes: [], edges: [] };
    const order = chainOrder(project);
    const index = new Map(order?.map((n, i) => [n.id, i]) ?? []);
    const nodeIssue = new Map<string, string>();
    const edgeIssue = new Map<string, string>();
    for (const i of plan?.issues ?? []) {
      if (i.node_id && !nodeIssue.has(i.node_id)) nodeIssue.set(i.node_id, i.message);
      if (i.edge_id && !edgeIssue.has(i.edge_id)) edgeIssue.set(i.edge_id, i.message);
    }
    const nodes: RFNode<ShotData>[] = (project.nodes ?? []).map((n) => ({
      id: n.id, type: "shot", position: { x: n.canvas_xy?.[0] ?? 0, y: n.canvas_xy?.[1] ?? 0 },
      selected: selection?.kind === "node" && selection.id === n.id,
      data: { name: n.name, index: index.get(n.id) ?? null, stop: !!n.stop || isEnd(project, n.id), dwell: n.dwell ?? 0, issue: nodeIssue.get(n.id) ?? null },
    }));
    const edges: RFEdge[] = (project.edges ?? []).map((e) => {
      const bad = edgeIssue.get(e.id);
      const style = bad ? { ...EDGE_STYLE[e.type], stroke: "var(--danger)" } : EDGE_STYLE[e.type];
      const sel = selection?.kind === "edge" && selection.id === e.id;
      return {
        id: e.id, source: e.from, target: e.to, selected: sel, type: "smoothstep",
        pathOptions: { borderRadius: 14, offset: 24 },
        style: sel ? { ...style, strokeWidth: style.strokeWidth + 1 } : style,
        // marker size is in units of the line width
        markerEnd: { type: MarkerType.ArrowClosed, color: bad ? "#e0624f" : "#9aa1a9", width: 7, height: 7 },
        label: `${TYPE_NAME[e.type]} · ${e.duration.toFixed(1)}s`,
        labelStyle: { fill: bad ? "#e0624f" : "#c3c8cd", fontSize: 11 },
        labelBgStyle: { fill: "#1a1d20" }, labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 4,
        data: { issue: bad },
      };
    });
    return { nodes, edges };
  }, [project, selection, plan]);

  if (!project) {
    return <div className="dim" style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>在上面选一个工程，或新建一个</div>;
  }

  const onNodesChange = (changes: NodeChange<RFNode<ShotData>>[]) => {
    for (const c of changes) {
      if (c.type !== "position") continue;
      if (c.position) {
        const { x, y } = c.position;
        transient((d) => { d.nodes = (d.nodes ?? []).map((n) => (n.id === c.id ? { ...n, canvas_xy: [x, y] } : n)); });
      }
      if (c.dragging === false) commit();
    }
  };

  const onDrop = (ev: React.DragEvent) => {
    const id = ev.dataTransfer.getData("text/keypose-id");
    const kp = keyposes.find((k) => k.id === id);
    if (!kp) return;
    ev.preventDefault();
    const at = screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
    addNode({ name: kp.name, q: kp.q, pose: kp.pose, reproduce: "joint", stop: false, dwell: 0, canvas_xy: snapXY(at.x - 55, at.y - 16) });
  };

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/keypose-id")) e.preventDefault(); }} onDrop={onDrop}>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode="dark" fitView minZoom={0.3} maxZoom={2}
        snapToGrid snapGrid={[GRID, GRID]}
        deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null}
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => useCompose.setState({ selection: { kind: "node", id: n.id } })}
        onEdgeClick={(_, e) => useCompose.setState({ selection: { kind: "edge", id: e.id }, rangeEnd: null })}
        onPaneClick={() => useCompose.setState({ selection: null, rangeEnd: null })}
        isValidConnection={(c) => canConnect(project, c.source, c.target)}
        onConnect={(c) => addEdge(c.source, c.target)}
        proOptions={{ hideAttribution: true }}
        style={{ background: "transparent" }}
      >
        <Background color="#2c3238" gap={GRID} />
        <Panel position="top-left">
          <button className="btn sm" type="button" title="按链的顺序排成一行"
            onClick={() => { arrange(); requestAnimationFrame(() => void fitView({ padding: 0.2, maxZoom: 1.2 })); }}>整理</button>
        </Panel>
      </ReactFlow>
      {(project.nodes ?? []).length === 0 && (
        <div className="dim" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
          从右侧关键姿态拖进来，或在右边点"用当前姿态加节点"
        </div>
      )}
    </div>
  );
}
