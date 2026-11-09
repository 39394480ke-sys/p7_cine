// Lower half: tab row with the execution controls (stage 5), then "找机位" or the stage-6 "编排" sketch.

import { TeleopArea } from "./Teleop";
import { useGates } from "./useGates";
import { run } from "../logic/link";
import { loadCache, planProject } from "../logic/local";
import { useStore } from "../logic/store";

function nodeName(id: string) {
  const { projects, projectId } = useStore.getState();
  return projects.find((p) => p.id === projectId)?.nodes?.find((n) => n.id === id)?.name ?? id;
}

// Stage 5: pick a hand-written project, plan it on the Mac, upload it to the Pi and run it.
// The picker goes away when the stage-6 canvas and project library arrive.
function ExecBar() {
  const g = useGates();
  const t = useStore((s) => s.status?.traj_time ?? null);
  const piTraj = useStore((s) => s.status?.traj_id ?? null);
  const projects = useStore((s) => s.projects);
  const projectId = useStore((s) => s.projectId);
  const plan = useStore((s) => s.plan);
  const planning = useStore((s) => s.planning);
  const set = useStore((s) => s.set);
  const showToast = useStore((s) => s.showToast);
  const traj = plan?.ok ? plan.trajectory ?? null : null;
  const total = traj ? (traj.q.length - 1) * traj.dt : null;
  const uploaded = !!traj && piTraj === traj.id;

  const replan = async (id: string | null, reload = false) => {
    set({ projectId: id, plan: null });
    if (!id) return;
    set({ planning: true });
    if (reload) await loadCache().catch(() => showToast("读不到本地服务的工程缓存"));
    const project = useStore.getState().projects.find((p) => p.id === id);
    const r = project ? await planProject(project) : null;
    set({ plan: r, planning: false });
  };
  const upload = async () => {
    if (!traj) return;
    const r = await run("upload", traj as unknown as Record<string, unknown>);
    if (r.ok) showToast(r.message || "已下发", false);
  };
  const start = async () => {
    const r = await run("start");
    if (r.ok && r.message) showToast(r.message, false);
  };

  let info = "选一个工程";
  let infoColor = "var(--text-dim)";
  if (planning) info = "编排中…";
  else if (plan && !plan.ok) {
    info = plan.issues?.[0]?.message ?? "编排没通过";
    infoColor = "var(--danger)";
  } else if (traj && total !== null) info = `共 ${total.toFixed(1)} s${uploaded ? " · 已下发" : ""}`;

  let where = "";
  if (traj && t !== null) {
    const i = Math.round(t / traj.dt);
    const sec = (traj.sections ?? []).find((x) => i >= x.start_index && i <= x.end_index);
    if (sec) where = sec.kind === "dwell" ? `停在 ${nodeName(sec.start_node)}` : `${nodeName(sec.start_node)} → ${nodeName(sec.end_node)}`;
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "6px 0" }}>
      <select className="txt" aria-label="工程" value={projectId ?? ""} style={{ height: 36, maxWidth: 220 }}
        onChange={(e) => replan(e.target.value || null)}>
        <option value="">选工程（临时）</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button className="btn sm" type="button" disabled={!projectId || planning} title="重新读取工程文件并编排"
        onClick={() => replan(projectId, true)}>重算</button>
      <span style={{ maxWidth: 260, fontSize: "var(--fs-sm)", color: infoColor, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        title={info}>{info}</span>
      <button className="btn" type="button" disabled={!g.upload || !traj} onClick={upload}>下发</button>
      <button className="btn primary" type="button" disabled={!g.start || !uploaded} onClick={start}>开始</button>
      <button type="button" disabled={!g.pause} onClick={() => run("pause")} style={{
        width: 120, height: 40, borderRadius: 7, border: 0, fontSize: "var(--fs-lg)", fontWeight: 700, letterSpacing: ".12em",
        background: g.pause ? "var(--warn)" : "var(--hover)", color: g.pause ? "var(--warn-ink)" : "var(--text-off)",
        cursor: g.pause ? "pointer" : "not-allowed",
      }}>暂停</button>
      <button className="btn" type="button" disabled={!g.resume} onClick={() => run("resume")}>继续</button>
      <button className="btn outline-danger" type="button" disabled={!g.abort} onClick={() => run("abort")}>中止</button>
      <span className="mono" style={{ minWidth: 150, fontSize: "var(--fs-sm)", color: "var(--text-dim)" }}>
        {t === null ? "—" : `${t.toFixed(1)}${total !== null ? ` / ${total.toFixed(1)}` : ""} s ${where}`}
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
