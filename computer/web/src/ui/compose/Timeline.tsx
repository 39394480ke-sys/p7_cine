// Timeline under the canvas (user doc, 编排页 时间轴):
// - ruler and playhead: click or drag on it, the ghost arm in the 3D view shows that moment;
// - "运动时间": one block per interval (drag its right edge to change the duration, never below
//   the planner's minimum; later nodes move along) and one block per dwell;
// - "变速曲线": the planned speed, read only in v1;
// - 匀速分配: share a total time over the chosen intervals by path length.

import { useEffect, useRef, useState } from "react";
import type { Edge } from "../../contracts";
import { chainOrder, commit, evenSplit, pausePlayback, play, seek, totalTime, transient, useCompose } from "../../logic/compose";
import { useStore } from "../../logic/store";

const LABEL_W = 72; // px, track labels on the left
const MIN_DURATION = 0.1; // s, when there is no plan yet

interface Block { kind: "move" | "dwell"; id: string; label: string; t0: number; dur: number; edge?: Edge }

/** Width of an element that may appear later (the timeline only shows once there is a chain). */
function useWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [el]);
  const attach = (node: HTMLDivElement | null) => { ref.current = node; setEl(node); };
  return [ref, attach, w] as const;
}

function tickStep(total: number, px: number) {
  for (const s of [0.5, 1, 2, 5, 10, 20, 30, 60]) if ((s / total) * px >= 48) return s;
  return 120;
}

// Transport icons, drawn so they look the same everywhere (the ⏮ ⏸ characters can turn into emoji).
const ICON: Record<string, string> = {
  start: "M3 2h2v12H3zM14 2v12L6 8z",
  back: "M13 2v12L4 8z",
  pause: "M4 2h3v12H4zM9 2h3v12H9z",
  play: "M3 2v12l9-6z",
  end: "M11 2h2v12h-2zM2 2v12l8-6z",
};

function Btn({ icon, label, on, disabled, onClick }: { icon: string; label: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={`btn sm ${on ? "on" : ""}`} type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick}
      style={{ width: 30, padding: 0 }}>
      <svg width={12} height={12} viewBox="0 0 16 16" fill="currentColor"><path d={ICON[icon]} /></svg>
    </button>
  );
}

/** 回到起点、倒放、暂停、正放、回到终点: plays the ghost arm only, the real arm does not move. */
function Transport() {
  const plan = useCompose((s) => s.plan);
  const playing = useCompose((s) => s.playing);
  const total = totalTime(plan);
  const off = total === null;
  return (
    <span className="row" style={{ gap: 3 }} title="只播放影子，真机不动">
      <Btn icon="start" label="回到起点" disabled={off} onClick={() => seek(0)} />
      <Btn icon="back" label="倒放" on={playing < 0} disabled={off} onClick={() => play(-1)} />
      <Btn icon="pause" label="暂停" disabled={off || playing === 0} onClick={pausePlayback} />
      <Btn icon="play" label="正放" on={playing > 0} disabled={off} onClick={() => play(1)} />
      <Btn icon="end" label="回到终点" disabled={off} onClick={() => seek(total ?? 0)} />
    </span>
  );
}

export function Timeline() {
  const project = useCompose((s) => s.project);
  const plan = useCompose((s) => s.plan);
  const planning = useCompose((s) => s.planning);
  const selection = useCompose((s) => s.selection);
  const rangeEnd = useCompose((s) => s.rangeEnd);
  const playhead = useCompose((s) => s.playhead);
  const runT = useStore((s) => (plan?.trajectory && s.status?.traj_id === plan.trajectory.id ? s.status?.traj_time ?? null : null));
  const [ref, attach, width] = useWidth();
  const [split, setSplit] = useState<string | null>(null); // total seconds being typed

  const order = project ? chainOrder(project) : null;
  if (!project || !order || order.length < 2) {
    return (
      <div className="dim" style={{ height: 132, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", borderTop: "1px solid var(--line)" }}>
        {project ? "节点连成一条链以后，这里显示时间轴" : ""}
      </div>
    );
  }

  const edgeAfter = new Map((project.edges ?? []).map((e) => [e.from, e]));
  const minDur = new Map((plan?.intervals ?? []).map((iv) => [`${iv.from}>${iv.to}`, iv.min_duration]));
  const blocks: Block[] = [];
  let t = 0;
  order.forEach((n, i) => {
    const stop = i === 0 || i === order.length - 1 || !!n.stop;
    if (stop && (n.dwell ?? 0) > 0) {
      blocks.push({ kind: "dwell", id: n.id, label: `停 ${n.name}`, t0: t, dur: n.dwell! });
      t += n.dwell!;
    }
    const e = edgeAfter.get(n.id);
    if (e && i < order.length - 1) {
      blocks.push({ kind: "move", id: e.id, label: `${n.name} → ${order[i + 1].name}`, t0: t, dur: e.duration, edge: e });
      t += e.duration;
    }
  });
  const total = Math.max(t, 0.1);
  const px = Math.max(width - LABEL_W, 100);
  const x = (s: number) => (s / total) * px;
  const step = tickStep(total, px);

  // selected range of intervals (edge ids in chain order)
  const moves = blocks.filter((b) => b.kind === "move").map((b) => b.id);
  const selEdge = selection?.kind === "edge" ? selection.id : null;
  const a = selEdge ? moves.indexOf(selEdge) : -1;
  const b = rangeEnd ? moves.indexOf(rangeEnd) : a;
  const chosen = a >= 0 && b >= 0 ? moves.slice(Math.min(a, b), Math.max(a, b) + 1) : moves;

  const setPlayhead = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const s = Math.max(0, Math.min(total, ((clientX - r.left - LABEL_W) / px) * total));
    seek(s);
  };
  const scrub = (ev: React.PointerEvent) => {
    (ev.target as Element).setPointerCapture(ev.pointerId);
    setPlayhead(ev.clientX);
  };

  const drag = (blk: Block) => (ev: React.PointerEvent) => {
    ev.stopPropagation();
    (ev.target as Element).setPointerCapture(ev.pointerId);
    const x0 = ev.clientX;
    const d0 = blk.dur;
    const lo = blk.kind === "move" ? minDur.get(`${blk.edge!.from}>${blk.edge!.to}`) ?? MIN_DURATION : 0;
    const scale = total / px; // s per px at the start of the drag
    const move = (e: PointerEvent) => {
      const d = Math.max(lo, Math.round((d0 + (e.clientX - x0) * scale) * 10) / 10);
      transient((p) => {
        if (blk.kind === "move") p.edges = (p.edges ?? []).map((x) => (x.id === blk.id ? { ...x, duration: d } : x));
        else p.nodes = (p.nodes ?? []).map((x) => (x.id === blk.id ? { ...x, dwell: d } : x));
      });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      commit();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const speeds = plan?.preview?.speeds ?? [];
  const vmax = Math.max(1e-6, ...speeds);
  const curve = speeds.map((v, i) => `${i ? "L" : "M"}${x(Math.min(i * 0.05, total)).toFixed(1)} ${(34 - (v / vmax) * 30).toFixed(1)}`).join(" ");
  const firstIssue = plan && !plan.ok ? plan.issues?.[0]?.message : null;
  const chosenTotal = blocks.filter((x) => chosen.includes(x.id)).reduce((s, x) => s + x.dur, 0);
  const line = (s: number | null, color: string) => s !== null && (
    <div style={{ position: "absolute", top: 0, bottom: 0, left: LABEL_W + x(s), width: 2, marginLeft: -1, background: color, pointerEvents: "none" }} />
  );

  return (
    <div style={{ flex: "none", borderTop: "1px solid var(--line)", padding: "8px 12px 10px", display: "flex", flexDirection: "column", gap: 6 }}>
      <div className="row" style={{ minHeight: 28 }}>
        <b>时间轴</b>
        <Transport />
        {playhead !== null && <span className="mono" style={{ fontSize: "var(--fs-sm)", minWidth: 44 }}>{playhead.toFixed(1)} s</span>}
        <span className="mono" style={{ fontSize: "var(--fs-sm)", color: firstIssue ? "var(--danger)" : "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          title={firstIssue ?? undefined}>
          {planning ? "编排中…" : firstIssue ?? `共 ${total.toFixed(1)} s`}
        </span>
        <span className="grow" />
        {split === null ? (
          <button className="btn sm" type="button" disabled={!plan?.intervals?.length}
            title={chosen.length === moves.length ? "全部区间" : `选中的 ${chosen.length} 个区间（Shift+点区间选范围）`}
            onClick={() => setSplit(chosenTotal.toFixed(1))}>匀速分配{chosen.length === moves.length ? "" : `（${chosen.length} 段）`}</button>
        ) : (
          <span className="row" style={{ gap: 4 }}>
            <span className="lbl">总时长</span>
            <input className="num" aria-label="匀速分配总时长" autoFocus style={{ width: 60 }} value={split} onChange={(e) => setSplit(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setSplit(null); if (e.key === "Enter") { const v = parseFloat(split); if (v > 0) evenSplit(chosen, v); setSplit(null); } }} />
            <span className="lbl">s</span>
            <button className="btn sm" type="button" onClick={() => { const v = parseFloat(split); if (v > 0) evenSplit(chosen, v); setSplit(null); }}>分配</button>
            <button className="btn sm ghost" type="button" onClick={() => setSplit(null)}>取消</button>
          </span>
        )}
        {playhead !== null && <button className="btn sm ghost" type="button" onClick={() => useCompose.setState({ playhead: null, playing: 0, ghostQ: null, ghostKey: null })}>隐藏影子</button>}
      </div>
      <div ref={attach} style={{ position: "relative", display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ position: "relative", height: 18, marginLeft: LABEL_W, cursor: "col-resize", touchAction: "none" }}
          onPointerDown={scrub} onPointerMove={(e) => e.buttons && setPlayhead(e.clientX)}>
          {Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step).map((s) => (
            <span key={s} className="mono" style={{ position: "absolute", left: x(s), fontSize: "var(--fs-xs)", color: "var(--text-faint)", borderLeft: "1px solid var(--line-2)", paddingLeft: 3, height: 18 }}>{s}s</span>
          ))}
        </div>
        <div className="row" style={{ gap: 0, height: 34 }}>
          <span className="lbl" style={{ width: LABEL_W, flex: "none" }}>运动时间</span>
          <div style={{ position: "relative", flex: 1, height: 34 }}>
            {blocks.map((blk) => {
              const sel = blk.kind === "move" && (chosen.length < moves.length ? chosen.includes(blk.id) : selEdge === blk.id);
              const issue = blk.kind === "move" && plan?.issues?.some((i) => i.edge_id === blk.id);
              return (
                <div key={blk.kind + blk.id} title={`${blk.label} ${blk.dur.toFixed(2)} s`}
                  onClick={(e) => {
                    if (blk.kind !== "move") return useCompose.setState({ selection: { kind: "node", id: blk.id }, rangeEnd: null });
                    if (e.shiftKey && selEdge) useCompose.setState({ rangeEnd: blk.id });
                    else useCompose.setState({ selection: { kind: "edge", id: blk.id }, rangeEnd: null });
                  }}
                  style={{
                    position: "absolute", left: x(blk.t0), width: Math.max(x(blk.dur) - 2, 4), top: 0, bottom: 0, borderRadius: 4,
                    background: blk.kind === "dwell" ? "repeating-linear-gradient(45deg,#2a2620,#2a2620 4px,#221f1a 4px,#221f1a 8px)" : sel ? "var(--selected)" : "var(--raised-2)",
                    border: `1px solid ${issue ? "var(--danger)" : sel ? "var(--accent)" : blk.kind === "dwell" ? "#5a4a2a" : "var(--line-2)"}`,
                    display: "flex", alignItems: "center", gap: 6, padding: "0 10px 0 8px", overflow: "hidden", cursor: "pointer", fontSize: "var(--fs-xs)",
                  }}>
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: blk.kind === "dwell" ? "var(--warn)" : "var(--text)" }}>{blk.label}</span>
                  <span className="mono dim" style={{ marginLeft: "auto" }}>{blk.dur.toFixed(1)}s</span>
                  <i onPointerDown={drag(blk)} title="拖动改时长" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 8, cursor: "ew-resize", background: "rgba(255,255,255,.06)" }} />
                </div>
              );
            })}
          </div>
        </div>
        <div className="row" style={{ gap: 0, height: 38 }}>
          <span className="lbl" style={{ width: LABEL_W, flex: "none" }}>变速曲线</span>
          <svg width={px} height={38} style={{ flex: "none", background: "var(--track)", borderRadius: 4, cursor: "col-resize", touchAction: "none" }}
            onPointerDown={scrub} onPointerMove={(e) => e.buttons && setPlayhead(e.clientX)}>
            {blocks.slice(1).map((blk) => <line key={blk.kind + blk.id} x1={x(blk.t0)} x2={x(blk.t0)} y1={0} y2={38} stroke="#2b3036" />)}
            {curve && <path d={curve} fill="none" stroke="var(--accent)" strokeWidth={1.5} />}
          </svg>
        </div>
        {line(playhead, "var(--text)")}
        {line(runT, "var(--accent)")}
      </div>
    </div>
  );
}
