// On-screen stick and sliders. Pressing one counts as "operating" (deadman); letting go snaps
// it back to the centre. Values go to the store; the teleop loop sends them.

import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { useStore } from "../logic/store";

type Kind = "stick" | "v" | "h";
const REACH: Record<Kind, number> = { stick: 0.34, v: 0.38, h: 0.42 }; // full value at this fraction of the size

function useGrab(id: string, kind: Kind, enabled: boolean, onValue: (x: number, y: number) => void) {
  const held = useStore((s) => s.screenHeld?.[id] !== undefined);
  const calc = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let x = 0;
    let y = 0;
    if (kind === "stick") {
      x = dx / (REACH.stick * r.width);
      y = -dy / (REACH.stick * r.height);
      const m = Math.hypot(x, y);
      if (m > 1) [x, y] = [x / m, y / m];
    } else if (kind === "v") y = Math.max(-1, Math.min(1, -dy / (REACH.v * r.height)));
    else x = Math.max(-1, Math.min(1, dx / (REACH.h * r.width)));
    onValue(x, y);
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    const st = useStore.getState();
    if (st.screenHeld?.[id] !== e.pointerId) return;
    const remaining = { ...st.screenHeld };
    delete remaining[id];
    onValue(0, 0);
    st.set({ screenHeld: Object.keys(remaining).length ? remaining : null,
      source: Object.keys(remaining).length ? "screen" : null });
  };
  return {
    held,
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        const st = useStore.getState();
        if (!enabled || e.button !== 0 || st.source === "pad" || st.screenHeld?.[id] !== undefined) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId); // keep receiving moves outside the control
        } catch {
          /* not every pointer can be captured; moves over the control still work */
        }
        st.set({ screenHeld: { ...st.screenHeld, [id]: e.pointerId }, source: "screen" });
        calc(e);
      },
      onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
        if (useStore.getState().screenHeld?.[id] === e.pointerId) calc(e);
      },
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
    },
  };
}

const chevrons = (n: number) => {
  const c = n / 2, a = n / 2 - 12, b = 8;
  return (
    <g fill="none" stroke="var(--text-faint)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <polyline points={`${c - b},${c - a + b} ${c},${c - a} ${c + b},${c - a + b}`} />
      <polyline points={`${c - b},${c + a - b} ${c},${c + a} ${c + b},${c + a - b}`} />
      <polyline points={`${c - a + b},${c - b} ${c - a},${c} ${c - a + b},${c + b}`} />
      <polyline points={`${c + a - b},${c - b} ${c + a},${c} ${c + a - b},${c + b}`} />
    </g>
  );
};

export function Stick(props: {
  id: string;
  value: [number, number];
  onValue: (v: [number, number]) => void;
  enabled: boolean;
  live: boolean;
  size: number;
  knob: number;
  labels: [ReactNode, ReactNode, ReactNode, ReactNode]; // up, down, left, right
  dim?: boolean;
  children?: ReactNode;
}) {
  const { id, value, size, knob, labels } = props;
  const { held, handlers } = useGrab(id, "stick", props.enabled && !props.dim, (x, y) => props.onValue([x, y]));
  const W = size + 100;
  const H = size + 48;
  return (
    <div style={{ position: "relative", width: W, height: H, opacity: props.dim ? 0.35 : 1, flex: "none" }}>
      <span className="olbl" style={{ top: 0, left: 0, right: 0 }}>{labels[0]}</span>
      <span className="olbl" style={{ bottom: 0, left: 0, right: 0 }}>{labels[1]}</span>
      <span className="olbl" style={{ left: 0, top: H / 2 - 9, width: 50 }}>{labels[2]}</span>
      <span className="olbl" style={{ right: 0, top: H / 2 - 9, width: 50 }}>{labels[3]}</span>
      <div
        className="track"
        {...handlers}
        style={{
          position: "absolute", left: 50, top: 24, width: size, height: size, borderRadius: "50%",
          background: "radial-gradient(circle, #1b1e22 0 38%, var(--track) 72%)",
          cursor: props.dim || !props.enabled ? "not-allowed" : "grab",
        }}
      >
        <svg viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={size * 0.29} fill="none" stroke="var(--line)" strokeDasharray="3 4" />
          {chevrons(size)}
        </svg>
        <div
          className={`knob ${held || props.live ? "live" : ""}`}
          style={{ width: knob, height: knob, left: `${50 + value[0] * 34}%`, top: `${50 - value[1] * 34}%` }}
        />
      </div>
      {props.children}
    </div>
  );
}

export function Slider(props: {
  id: string;
  vertical?: boolean;
  value: number;
  onValue: (v: number) => void;
  enabled: boolean;
  live: boolean;
  style?: CSSProperties;
  knob: number;
  ends?: [ReactNode, ReactNode]; // labels inside the track: left/bottom, right/top (horizontal only)
}) {
  const kind: Kind = props.vertical ? "v" : "h";
  const { held, handlers } = useGrab(props.id, kind, props.enabled, (x, y) => props.onValue(props.vertical ? y : x));
  const pos = props.vertical
    ? { left: "50%", top: `${50 - props.value * 38}%` }
    : { left: `${50 + props.value * 42}%`, top: "50%" };
  return (
    <div className="track" {...handlers} style={{ flex: "none", cursor: props.enabled ? "grab" : "not-allowed", ...props.style }}>
      {props.vertical ? (
        <i style={{ position: "absolute", left: 14, right: 14, top: "50%", height: 1, background: "var(--line-2)" }} />
      ) : (
        <i style={{ position: "absolute", left: "50%", top: 8, bottom: 8, width: 1, background: "var(--line-2)" }} />
      )}
      {props.ends && (
        <>
          <span className="dim" style={endStyle("left")}>{props.ends[0]}</span>
          <span className="dim" style={endStyle("right")}>{props.ends[1]}</span>
        </>
      )}
      <div className={`knob ${held || props.live ? "live" : ""}`} style={{ width: props.knob, height: props.knob, ...pos }} />
    </div>
  );
}

const endStyle = (side: "left" | "right"): CSSProperties => ({
  position: "absolute", [side]: 14, top: 0, bottom: 0, display: "flex", alignItems: "center",
  fontSize: "var(--fs-sm)", pointerEvents: "none",
});
