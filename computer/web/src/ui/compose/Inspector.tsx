// Panel beside the canvas: the selected node or edge, adding a node at the arm's current pose,
// and the project's target points (user doc, 编排页).

import { useEffect, useState } from "react";
import type { Edge, Node } from "../../contracts";
import {
  addNode, addTarget, isEnd, nextSlot, removeSelected, removeTarget, updateEdge, updateNode, updateTarget, useCompose,
} from "../../logic/compose";
import { useStore } from "../../logic/store";
import { TYPE_NAME } from "./Canvas";

/** Text or number field that commits on Enter or blur, not on every key. */
function Field({ value, onCommit, num, width, label }: {
  value: string | number; onCommit: (v: string) => void; num?: boolean; width?: number; label?: string;
}) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const done = () => { if (v !== String(value)) onCommit(v); };
  return (
    <input className={num ? "num" : "txt"} aria-label={label} value={v} style={{ width: width ?? "100%", height: num ? 26 : 30 }}
      onChange={(e) => setV(e.target.value)} onBlur={done}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setV(String(value)); }} />
  );
}

const num = (s: string, min = -Infinity) => { const x = parseFloat(s); return Number.isFinite(x) ? Math.max(min, x) : null; };

function NodePanel({ n }: { n: Node }) {
  const project = useCompose((s) => s.project)!;
  const status = useStore((s) => s.status);
  const online = useStore((s) => s.conn === "online");
  const end = isEnd(project, n.id);
  const stop = !!n.stop || end;
  const fromArm = () => status && updateNode(n.id, { q: [...status.q] as Node["q"], pose: structuredClone(status.camera_pose) });
  const copy = () => addNode({ ...structuredClone(n), name: `${n.name} 副本`, canvas_xy: nextSlot(project) });
  return (
    <div className="col" style={{ gap: 10 }}>
      <b>节点</b>
      <Field label="节点名字" value={n.name} onCommit={(v) => v.trim() && updateNode(n.id, { name: v.trim() })} />
      <label className="row" style={{ justifyContent: "space-between" }}>
        <span>停留{end && <span className="dim">（首末节点总是停）</span>}</span>
        <input type="checkbox" checked={stop} disabled={end} onChange={(e) => updateNode(n.id, { stop: e.target.checked })} />
      </label>
      {stop && (
        <label className="row" style={{ justifyContent: "space-between" }}>
          <span>停留时长</span>
          <span className="row" style={{ gap: 4 }}>
            <Field num width={70} label="停留时长" value={(n.dwell ?? 0).toFixed(1)}
              onCommit={(v) => { const x = num(v, 0); if (x !== null) updateNode(n.id, { dwell: x }); }} />
            <span className="dim">s</span>
          </span>
        </label>
      )}
      <span className="lbl">复现方式</span>
      <div className="seg">
        <button type="button" className={(n.reproduce ?? "joint") === "joint" ? "on" : ""} onClick={() => updateNode(n.id, { reproduce: "joint" })}>按关节角</button>
        <button type="button" className={n.reproduce === "pose" ? "on" : ""} onClick={() => updateNode(n.id, { reproduce: "pose" })}>按相机位姿</button>
      </div>
      <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-dim)", lineHeight: 1.5 }}>
        光心 {n.pose.pos.map((v) => (v * 1000).toFixed(0)).join(", ")} mm
      </span>
      <button className="btn sm" type="button" disabled={!online || !status} title={online ? "" : "要连着树莓派"} onClick={fromArm}>用当前姿态更新</button>
      <div className="row">
        <button className="btn sm" type="button" style={{ flex: 1 }} onClick={copy}>复制节点</button>
        <button className="btn sm outline-danger" type="button" style={{ flex: 1 }} onClick={removeSelected}>删除</button>
      </div>
    </div>
  );
}

function EdgePanel({ e }: { e: Edge }) {
  const project = useCompose((s) => s.project)!;
  const name = (id: string) => project.nodes?.find((n) => n.id === id)?.name ?? id;
  const targets = project.targets ?? [];
  const setType = (type: Edge["type"]) => {
    if (type === "orbit" && !e.target_id && !targets.length) return useStore.getState().showToast("先在下面加一个目标点");
    updateEdge(e.id, { type, target_id: type === "orbit" ? e.target_id ?? targets[0].id : null });
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <b>连线</b>
      <span className="dim">{name(e.from)} → {name(e.to)}</span>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
        {(Object.keys(TYPE_NAME) as Edge["type"][]).map((t) => (
          <button key={t} type="button" className={`btn sm ${e.type === t ? "on" : ""}`} onClick={() => setType(t)}>{TYPE_NAME[t]}</button>
        ))}
      </div>
      {e.type === "orbit" && (
        <label className="row" style={{ justifyContent: "space-between" }}>
          <span>绕哪个目标</span>
          <select aria-label="目标点" value={e.target_id ?? ""} onChange={(ev) => updateEdge(e.id, { target_id: ev.target.value })}>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      <label className="row" style={{ justifyContent: "space-between" }}>
        <span>时长</span>
        <span className="row" style={{ gap: 4 }}>
          <Field num width={70} label="时长" value={e.duration.toFixed(2)}
            onCommit={(v) => { const x = num(v, 0.1); if (x !== null) updateEdge(e.id, { duration: x }); }} />
          <span className="dim">s</span>
        </span>
      </label>
      <button className="btn sm outline-danger" type="button" onClick={removeSelected}>删除连线</button>
    </div>
  );
}

function Targets() {
  const project = useCompose((s) => s.project)!;
  const lockTarget = useStore((s) => s.target);
  const [xyz, setXyz] = useState(["0.30", "0.00", "0.15"]);
  const used = new Set((project.edges ?? []).map((e) => e.target_id).filter(Boolean));
  const targets = project.targets ?? [];
  const nextName = `目标 ${targets.length + 1}`;
  const manual = xyz.map((v) => parseFloat(v));
  return (
    <div className="col" style={{ gap: 8 }}>
      <b>目标点</b>
      {targets.length === 0 && <span className="dim" style={{ fontSize: "var(--fs-sm)" }}>围绕目标的连线要先有目标点</span>}
      {targets.map((t) => (
        <div key={t.id} className="col" style={{ gap: 4, padding: 8, borderRadius: "var(--r-sm)", background: "#202428" }}>
          <div className="row">
            <Field label="目标点名字" value={t.name} onCommit={(v) => v.trim() && updateTarget(t.id, { name: v.trim() })} />
            <button className="btn sm ghost" type="button" disabled={used.has(t.id)} title={used.has(t.id) ? "有连线在绕它" : "删除"}
              onClick={() => removeTarget(t.id)}>×</button>
          </div>
          <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-dim)" }}>
            {t.pos.map((v) => v.toFixed(3)).join(", ")} m
          </span>
        </div>
      ))}
      <button className="btn sm" type="button" disabled={!lockTarget} title={lockTarget ? "" : "找机位页还没设目标锁定的目标点"}
        onClick={() => lockTarget && addTarget(nextName, [...lockTarget] as [number, number, number])}>存入目标锁定的目标点</button>
      <div className="row" style={{ gap: 4 }}>
        {["X", "Y", "Z"].map((l, i) => (
          <input key={l} className="num" aria-label={`目标 ${l}`} style={{ width: 0, flex: 1 }} value={xyz[i]}
            onChange={(e) => setXyz(xyz.map((v, j) => (j === i ? e.target.value : v)))} />
        ))}
        <button className="btn sm" type="button" disabled={manual.some((v) => !Number.isFinite(v))}
          onClick={() => addTarget(nextName, manual as [number, number, number])}>添加</button>
      </div>
      <span className="lbl">手输基座坐标，单位 m</span>
    </div>
  );
}

export function Inspector() {
  const project = useCompose((s) => s.project);
  const selection = useCompose((s) => s.selection);
  const status = useStore((s) => s.status);
  const online = useStore((s) => s.conn === "online");
  if (!project) return null;
  const node = selection?.kind === "node" ? project.nodes?.find((n) => n.id === selection.id) : undefined;
  const edge = selection?.kind === "edge" ? project.edges?.find((e) => e.id === selection.id) : undefined;
  const addHere = () => {
    if (!status) return;
    const n = (project.nodes ?? []).length;
    addNode({ name: `节点 ${n + 1}`, q: [...status.q] as Node["q"], pose: structuredClone(status.camera_pose), reproduce: "joint",
      stop: false, dwell: 0, canvas_xy: nextSlot(project) });
  };
  return (
    <div style={{ width: 250, flex: "none", overflow: "auto", padding: 12, borderLeft: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 18 }}>
      <button className="btn primary sm" type="button" disabled={!online || !status} title={online ? "" : "要连着树莓派"} onClick={addHere}>
        用当前姿态加节点
      </button>
      {node && <NodePanel n={node} />}
      {edge && <EdgePanel e={edge} />}
      {!node && !edge && <span className="dim" style={{ fontSize: "var(--fs-sm)", lineHeight: 1.6 }}>点选画布上的节点或连线来修改。Delete 删除选中的，⌘Z 撤销。</span>}
      <Targets />
    </div>
  );
}
