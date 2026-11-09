// Lower half: tab row with the execution controls, then "找机位" or "编排" (stage 6).

import { useState } from "react";
import { TeleopArea } from "./Teleop";
import { useGates } from "./useGates";
import { ComposeArea, useAutosave } from "./compose/ComposeArea";
import { totalTime, useCompose, validPlan } from "../logic/compose";
import { run } from "../logic/link";
import { deleteKeypose, renameKeypose } from "../logic/local";
import { useStore } from "../logic/store";

function nodeName(id: string) {
  return useCompose.getState().project?.nodes?.find((n) => n.id === id)?.name ?? id;
}

// Execution of the project open on the "编排" tab: its plan is uploaded to the Pi and run there.
// Uploading needs the project's camera to be the one mounted (user doc, 执行控制).
function ExecBar() {
  const g = useGates();
  const t = useStore((s) => s.status?.traj_time ?? null);
  const piTraj = useStore((s) => s.status?.traj_id ?? null);
  const mounted = useStore((s) => s.status?.camera.name ?? null);
  const showToast = useStore((s) => s.showToast);
  const project = useCompose((s) => s.project);
  const plan = useCompose((s) => s.plan);
  const planning = useCompose((s) => s.planning || s.planRev !== s.rev);
  const valid = useCompose((s) => validPlan(s));
  const traj = valid?.trajectory ?? null; // only the plan of the current project version
  const total = totalTime(valid);
  const uploaded = !!traj && piTraj === traj.id;
  const mismatch = !!project && !!mounted && project.camera.name !== mounted;

  // checked again at the click: the project may have changed since the button was drawn
  const upload = async () => {
    const t = validPlan()?.trajectory;
    if (!t) return showToast("工程改过了，等编排完再下发");
    const r = await run("upload", t as unknown as Record<string, unknown>);
    if (r.ok) showToast(r.message || "已下发", false);
  };
  const start = async () => {
    const t = validPlan()?.trajectory;
    if (!t || useStore.getState().status?.traj_id !== t.id) return showToast("树莓派上的轨迹不是当前工程这一版，先下发");
    const r = await run("start");
    if (r.ok && r.message) showToast(r.message, false);
  };

  let info = "编排页里打开一个工程";
  let infoColor = "var(--text-dim)";
  if (project && planning) info = "编排中…";
  else if (project && plan && !plan.ok) {
    info = plan.issues?.[0]?.message ?? "编排没通过";
    infoColor = "var(--danger)";
  } else if (project && mismatch) {
    info = `工程用的相机是 ${project.camera.name}，当前挂载的是 ${mounted}`;
    infoColor = "var(--warn)";
  } else if (project && traj && total !== null) info = `${project.name} · 共 ${total.toFixed(1)} s${uploaded ? " · 已下发" : ""}`;
  else if (project) info = project.name;

  let where = "";
  if (traj && t !== null && uploaded) {
    const i = Math.round(t / traj.dt);
    const sec = (traj.sections ?? []).find((x) => i >= x.start_index && i <= x.end_index);
    if (sec) where = sec.kind === "dwell" ? `停在 ${nodeName(sec.start_node)}` : `${nodeName(sec.start_node)} → ${nodeName(sec.end_node)}`;
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "6px 0" }}>
      <span style={{ maxWidth: 300, fontSize: "var(--fs-sm)", color: infoColor, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        title={info}>{info}</span>
      <button className="btn" type="button" disabled={!g.upload || !traj || mismatch} onClick={upload}>下发</button>
      <button className="btn primary" type="button" disabled={!g.start || !uploaded} onClick={start}>开始</button>
      <button type="button" disabled={!g.pause} onClick={() => run("pause")} style={{
        width: 120, height: 40, borderRadius: 7, border: 0, fontSize: "var(--fs-lg)", fontWeight: 700, letterSpacing: ".12em",
        background: g.pause ? "var(--warn)" : "var(--hover)", color: g.pause ? "var(--warn-ink)" : "var(--text-off)",
        cursor: g.pause ? "pointer" : "not-allowed",
      }}>暂停</button>
      <button className="btn" type="button" disabled={!g.resume} onClick={() => run("resume")}>继续</button>
      <button className="btn outline-danger" type="button" disabled={!g.abort} onClick={() => run("abort")}>中止</button>
      <span className="mono" style={{ minWidth: 150, fontSize: "var(--fs-sm)", color: "var(--text-dim)" }}>
        {t === null ? "—" : `${t.toFixed(1)}${total !== null && uploaded ? ` / ${total.toFixed(1)}` : ""} s ${where}`}
      </span>
    </div>
  );
}

function KeyPoses() {
  const g = useGates();
  const poses = useStore((s) => s.keyposes);
  const set = useStore((s) => s.set);
  const tab = useStore((s) => s.tab);
  const ghost = useCompose((s) => s.ghostKey);
  const online = useStore((s) => s.conn === "online");
  const [renaming, setRenaming] = useState<string | null>(null);
  const selected = poses.find((p) => p.id === ghost);
  const rename = async () => {
    const n = renaming?.trim();
    setRenaming(null);
    if (selected && n && n !== selected.name) await renameKeypose(selected, n);
  };
  const remove = async () => {
    if (!selected) return;
    if (!confirm(`删除关键姿态"${selected.name}"？\n用过它的工程不受影响：节点里存的是当时的关节角和位姿。`)) return;
    if (await deleteKeypose(selected.id)) useCompose.setState({ ghostQ: null, ghostKey: null });
  };
  return (
    <div className="card" style={{ flex: "1 1 220px", maxWidth: 260, display: "flex", flexDirection: "column", gap: 10, padding: 12, minHeight: 0 }}>
      <b>关键姿态</b>
      <button className="btn primary" type="button" style={{ height: 36 }} disabled={!g.saveKeypose} onClick={() => set({ overlay: "save" })}>
        存为关键姿态
      </button>
      <span style={{ fontSize: "var(--fs-xs)", lineHeight: 1.5, color: "var(--text-dim)" }}>
        保持或手推时可存{tab === "compose" ? "；拖进画布变成节点" : ""}。点一下显示影子，机械臂不会动
      </span>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {poses.length === 0 && <span className="dim" style={{ fontSize: "var(--fs-sm)" }}>还没有关键姿态</span>}
        {poses.map((p, i) => (
          <div key={p.id} draggable={tab === "compose"} title={tab === "compose" ? "拖进画布变成节点；点一下在三维里显示影子" : "点一下在三维里显示影子"}
            onDragStart={(e) => e.dataTransfer.setData("text/keypose-id", p.id)}
            onClick={() => useCompose.setState({ ghostQ: ghost === p.id ? null : [...p.q], ghostKey: ghost === p.id ? null : p.id, playhead: null })}
            style={{ height: 36, flex: "none", display: "flex", alignItems: "center", gap: 10, padding: "0 10px", borderRadius: "var(--r-sm)",
              background: ghost === p.id ? "var(--selected)" : "#202428", cursor: tab === "compose" ? "grab" : "pointer" }}>
            <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-dim)" }}>{String(i + 1).padStart(2, "0")}</span>
            {renaming !== null && ghost === p.id ? (
              <input className="txt" aria-label="关键姿态新名字" autoFocus value={renaming} style={{ height: 26, flex: 1, minWidth: 0 }}
                onClick={(e) => e.stopPropagation()} onChange={(e) => setRenaming(e.target.value)} onBlur={rename}
                onKeyDown={(e) => { if (e.key === "Enter") void rename(); if (e.key === "Escape") setRenaming(null); }} />
            ) : (
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
            )}
          </div>
        ))}
      </div>
      {selected && (
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm" type="button" style={{ flex: 1 }} disabled={!online} title={online ? "" : "要连着树莓派"}
            onClick={() => setRenaming(selected.name)}>重命名</button>
          <button className="btn sm outline-danger" type="button" style={{ flex: 1 }} disabled={!online} title={online ? "" : "要连着树莓派"}
            onClick={remove}>删除</button>
        </div>
      )}
    </div>
  );
}

export function Lower() {
  useAutosave();
  const tab = useStore((s) => s.tab);
  const set = useStore((s) => s.set);
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ minHeight: 48, flex: "none", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, borderBottom: "1px solid var(--line)", margin: "12px 12px 0" }}>
        <button className={`tab ${tab === "find" ? "on" : ""}`} type="button" onClick={() => set({ tab: "find" })}>找机位</button>
        <button className={`tab ${tab === "compose" ? "on" : ""}`} type="button" onClick={() => set({ tab: "compose", screenHeld: null, source: null })}>
          编排<span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-faint)", fontWeight: 400 }}>画布 + 时间轴</span>
        </button>
        <span className="grow" />
        <ExecBar />
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: tab === "find" ? "auto" : "hidden", display: "flex", flexWrap: tab === "find" ? "wrap" : "nowrap", gap: 12, padding: 12 }}>
        {tab === "find" ? <TeleopArea /> : <ComposeArea />}
        <KeyPoses />
      </div>
    </div>
  );
}
