// The node canvas (React Flow), drawn entirely from the open project:
// - drag a node: its canvas_xy changes live, and the whole drag is one undo step;
// - drag from a node's right handle to another node: a new edge, only if the canvas stays one chain;
// - drop a key pose from the right-hand column: a new node at that spot;
// - click selects a node or an edge (Inspector shows it); deleting is the keyboard's job (useComposeKeys).

import "@xyflow/react/dist/style.css";
import {
  Background, BaseEdge, Handle, MarkerType, Panel, Position, ReactFlow, getSmoothStepPath, getStraightPath, useReactFlow,
  type Edge as RFEdge, type EdgeProps, type Node as RFNode, type NodeChange, type NodeProps,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";
import type { Edge } from "../../contracts";
import {
  GRID, addEdge, addNode, arrange, canConnect, chainOrder, commit, isEnd, snapXY, transient, useCompose,
} from "../../logic/compose";
import { useStore } from "../../logic/store";
import { NO_TONE, segTones } from "./segments";

export const TYPE_NAME: Record<Edge["type"], string> = { joint: "关节运动", linear: "直线", spline: "平滑曲线", orbit: "围绕目标" };
const SHORT_NAME: Record<Edge["type"], string> = { joint: "关节", linear: "直线", spline: "平滑", orbit: "围绕目标" };
const TYPES = Object.keys(TYPE_NAME) as Edge["type"][];

// Each route type is its own kind of line (user doc, 画布): joint a dashed right-angle line, linear a
// thin straight line, spline a thick curve, orbit a dotted arc. The colour is the segment's.
const STROKE: Record<Edge["type"], { strokeWidth: number; strokeDasharray?: string; strokeLinecap?: "round" }> = {
  joint: { strokeWidth: 1.5, strokeDasharray: "7 5" },
  linear: { strokeWidth: 1.5 },
  spline: { strokeWidth: 3 },
  orbit: { strokeWidth: 2, strokeDasharray: "1 5", strokeLinecap: "round" },
};
const DANGER = "#e0624f"; // --danger, spelled out because marker ids are built from the colour
const SELECTED = "#e4e6e8"; // --text
const NODE_W = 150; // px

/** The line's path and where its label goes (above the line). Each shape stays readable even when
 *  the two nodes are level, which is how 整理 lays them out. */
function routePath(type: Edge["type"], p: Pick<EdgeProps, "sourceX" | "sourceY" | "targetX" | "targetY" | "sourcePosition" | "targetPosition">): [string, number, number] {
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = p;
  const mx = (sx + tx) / 2;
  const top = Math.min(sy, ty);
  if (type === "linear") {
    const [d, lx, ly] = getStraightPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty });
    return [d, lx, ly - 12];
  }
  if (type === "spline") {
    // a gentle S between the two ends
    const dx = (tx - sx) / 3;
    return [`M${sx},${sy} C${sx + dx},${sy - 18} ${tx - dx},${ty + 18} ${tx},${ty}`, mx, top - 20];
  }
  if (type === "orbit") {
    // an arc lifted above both ends; the label sits on its top
    const cy = top - Math.max(40, Math.abs(tx - sx) * 0.45);
    const apex = (sy + 2 * cy + ty) / 4;
    return [`M${sx},${sy} Q${mx},${cy} ${tx},${ty}`, mx, apex - 12];
  }
  if (Math.abs(ty - sy) < 8) {
    // level ends: a square step up and back down in the middle third
    const a = sx + (tx - sx) / 3, b = tx - (tx - sx) / 3, up = top - 16;
    return [`M${sx},${sy} H${a} V${up} H${b} V${ty} H${tx}`, mx, up - 12];
  }
  const [d, lx, ly] = getSmoothStepPath({ ...p, borderRadius: 0, offset: 20 });
  return [d, lx, ly - 12];
}

type SegData = { type: Edge["type"]; color: string; issue: string | null; sel: boolean; text: string };

function SegEdge({ markerEnd, data, ...p }: EdgeProps<RFEdge<SegData>>) {
  const d = data!;
  const [path, labelX, labelY] = routePath(d.type, p);
  const color = d.issue ? DANGER : d.sel ? SELECTED : d.color;
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} style={{ stroke: color, ...STROKE[d.type] }}
        label={d.text} labelX={labelX} labelY={labelY}
        labelStyle={{ fill: d.issue ? DANGER : d.sel ? SELECTED : "#9aa1a9", fontSize: 10.5 }} labelShowBg
        labelBgStyle={{ fill: "#121416", fillOpacity: 0.85 }} labelBgPadding={[4, 2]} labelBgBorderRadius={0} />
      {d.issue && <path d={path} fill="none" stroke="transparent" strokeWidth={16}><title>{d.issue}</title></path>}
    </>
  );
}

const edgeTypes = { seg: SegEdge };

/** Bottom-left key to the four kinds of line. */
function Legend() {
  const sample: Record<Edge["type"], string> = { joint: "M0 9H8V3H18V9H26", linear: "M0 6H26", spline: "M0 6C9 0 17 12 26 6", orbit: "M0 10Q13 -4 26 10" };
  return (
    <div className="row" style={{ gap: 14, fontSize: 10.5, color: "var(--text-faint)", pointerEvents: "none" }}>
      {TYPES.map((t) => (
        <span key={t} className="row" style={{ gap: 5 }}>
          <svg width={26} height={12} style={{ overflow: "visible" }}>
            <path d={sample[t]} fill="none" stroke="#9aa1a9" {...STROKE[t]} strokeDasharray={t === "joint" ? "3 2" : STROKE[t].strokeDasharray} strokeWidth={Math.min(STROKE[t].strokeWidth, 2.5)} />
          </svg>
          {TYPE_NAME[t]}
        </span>
      ))}
    </div>
  );
}

type ShotData = {
  name: string; index: number | null; stop: boolean; dwell: number; reproduce: string; tone: string; issue: string | null;
};

/** A node: number, name, what it does; a bar on top in the colour of the segment that leaves it. */
function ShotNode({ data, selected }: NodeProps<RFNode<ShotData>>) {
  const frame = data.issue ? "var(--danger)" : selected ? SELECTED : null;
  const what = data.issue ?? `${data.stop ? (data.dwell > 0 ? `停留 ${data.dwell.toFixed(1)} s` : "停") : "经过不停"} · ${data.reproduce === "pose" ? "按位姿" : "按关节"}`;
  const handle = { background: "#5a626b", border: 0, width: 7, height: 7, borderRadius: 0 };
  return (
    <div title={data.issue ?? undefined} style={{
      width: NODE_W, padding: "6px 10px 7px", background: "#22262b", color: "var(--text)",
      border: "1px solid #3a4047", borderTop: `3px solid ${data.issue ? "var(--danger)" : data.tone}`,
      boxShadow: frame ? `0 0 0 1px ${frame}` : "none", lineHeight: 1.35,
    }}>
      <Handle type="target" position={Position.Left} style={handle} />
      <div className="mono" style={{ fontSize: 10, color: "var(--text-faint)" }}>
        {data.index === null ? "··" : String(data.index + 1).padStart(2, "0")}
      </div>
      <div style={{ fontSize: 13, fontWeight: 500, margin: "1px 0", color: data.issue ? "var(--danger)" : "var(--text-strong)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {data.name}
      </div>
      <div style={{ fontSize: 10, color: data.issue ? "var(--danger)" : "var(--text-faint)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {what}
      </div>
      <Handle type="source" position={Position.Right} style={{ ...handle, background: "#8a9199" }} />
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
    const tones = segTones(project);
    const leaving = new Map((project.edges ?? []).map((e) => [e.from, tones.get(e.id)!.line]));
    const nodes: RFNode<ShotData>[] = (project.nodes ?? []).map((n) => ({
      id: n.id, type: "shot", position: { x: n.canvas_xy?.[0] ?? 0, y: n.canvas_xy?.[1] ?? 0 },
      selected: selection?.kind === "node" && selection.id === n.id,
      data: {
        name: n.name, index: index.get(n.id) ?? null, stop: !!n.stop || isEnd(project, n.id), dwell: n.dwell ?? 0,
        reproduce: n.reproduce ?? "joint", tone: leaving.get(n.id) ?? NO_TONE, issue: nodeIssue.get(n.id) ?? null,
      },
    }));
    const edges: RFEdge<SegData>[] = (project.edges ?? []).map((e) => {
      const issue = edgeIssue.get(e.id) ?? null;
      const sel = selection?.kind === "edge" && selection.id === e.id;
      const color = tones.get(e.id)!.line;
      return {
        id: e.id, source: e.from, target: e.to, selected: sel, type: "seg",
        markerEnd: { type: MarkerType.ArrowClosed, color: issue ? DANGER : sel ? SELECTED : color, width: 11, height: 11, markerUnits: "userSpaceOnUse" },
        data: { type: e.type, color, issue, sel, text: `${SHORT_NAME[e.type]} / ${e.duration.toFixed(1)} s` },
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
    addNode({ name: kp.name, q: kp.q, pose: kp.pose, reproduce: "joint", stop: false, dwell: 0, canvas_xy: snapXY(at.x - NODE_W / 2, at.y - 30) });
  };

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("text/keypose-id")) e.preventDefault(); }} onDrop={onDrop}>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} colorMode="dark" fitView minZoom={0.3} maxZoom={2}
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
        <Panel position="bottom-left"><Legend /></Panel>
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
