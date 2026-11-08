// Lower half: tab row with the execution controls, then "找机位" or the stage-6 "编排" sketch.

import { TeleopArea } from "./Teleop";
import { useGates } from "./useGates";
import { run } from "../logic/link";
import { useStore } from "../logic/store";

function ExecBar() {
  const g = useGates();
  const t = useStore((s) => s.status?.traj_time ?? null);
  const running = g.state === "RUNNING" || g.state === "PAUSED";
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "6px 0", opacity: running ? 1 : 0.55 }}>
      <span className="lbl" style={{ marginRight: 4 }}>执行控制{running ? "" : " · 阶段 5–6"}</span>
      <button className="btn" type="button" disabled>下发</button>
      <button className="btn" type="button" disabled>开始</button>
      <button type="button" disabled={!g.pause} onClick={() => run("pause")} style={{
        width: 120, height: 40, borderRadius: 7, border: 0, fontSize: "var(--fs-lg)", fontWeight: 700, letterSpacing: ".12em",
        background: g.pause ? "var(--warn)" : "var(--hover)", color: g.pause ? "var(--warn-ink)" : "var(--text-off)",
        cursor: g.pause ? "pointer" : "not-allowed",
      }}>暂停</button>
      <button className="btn" type="button" disabled={!g.resume} onClick={() => run("resume")}>继续</button>
      <button className="btn outline-danger" type="button" disabled={!g.abort} onClick={() => run("abort")}>中止</button>
      <span className="mono" style={{ width: 80, fontSize: "var(--fs-sm)", color: "var(--text-dim)" }}>
        {t === null ? "—" : `${t.toFixed(1)} s`}
      </span>
    </div>
  );
}

function KeyPoses() {
  const g = useGates();
  const poses = useStore((s) => s.keyposes);
  const set = useStore((s) => s.set);
  return (
    <div className="card" style={{ flex: "1 1 220px", maxWidth: 260, display: "flex", flexDirection: "column", gap: 10, padding: 12, minHeight: 0 }}>
      <b>关键姿态</b>
      <button className="btn primary" type="button" style={{ height: 36 }} disabled={!g.saveKeypose} onClick={() => set({ overlay: "save" })}>
        存为关键姿态
      </button>
      <span style={{ fontSize: "var(--fs-xs)", lineHeight: 1.5, color: "var(--text-dim)" }}>保持或手推时可存</span>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {poses.length === 0 && <span className="dim" style={{ fontSize: "var(--fs-sm)" }}>还没有关键姿态</span>}
        {poses.map((p, i) => (
          <div key={p.id} style={{ height: 36, flex: "none", display: "flex", alignItems: "center", gap: 10, padding: "0 10px", borderRadius: "var(--r-sm)", background: "#202428" }}>
            <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-dim)" }}>{String(i + 1).padStart(2, "0")}</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ComposeSketch() {
  return (
    <div style={{ flex: "999 1 560px", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--line-2)", borderRadius: "var(--r-card)", color: "var(--text-faint)", minHeight: 240 }}>
      画布和时间轴在阶段 6 做
    </div>
  );
}

export function Lower() {
  const tab = useStore((s) => s.tab);
  const set = useStore((s) => s.set);
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ minHeight: 48, flex: "none", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4, borderBottom: "1px solid var(--line)", margin: "12px 12px 0" }}>
        <button className={`tab ${tab === "find" ? "on" : ""}`} type="button" onClick={() => set({ tab: "find" })}>找机位</button>
        <button className={`tab ${tab === "compose" ? "on" : ""}`} type="button" onClick={() => set({ tab: "compose", screenHeld: null, source: null })}>
          编排<span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-faint)", fontWeight: 400 }}>画布 + 时间轴 · 阶段 6</span>
        </button>
        <span className="grow" />
        <ExecBar />
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexWrap: "wrap", gap: 12, padding: 12 }}>
        {tab === "find" ? <TeleopArea /> : <ComposeSketch />}
        <KeyPoses />
      </div>
    </div>
  );
}
