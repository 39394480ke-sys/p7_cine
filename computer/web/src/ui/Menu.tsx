// A small pop-up menu at a point on the screen (right click, or a long press on a touch screen).
// It closes on a click outside, on Escape, and after an item is chosen.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string; // hover text, e.g. why it is disabled
  checked?: boolean; // shows a tick; items with `checked` set (true or false) keep room for it
  danger?: boolean;
}

/** `null` in the list draws a divider. */
export function Menu({ x, y, items, label, onClose }: { x: number; y: number; items: (MenuItem | null)[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  // keep the whole menu on screen
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
  }, [x, y]);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    // capture: the canvas underneath must not also react to this press or key
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    addEventListener("resize", onClose);
    addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
      removeEventListener("resize", onClose);
      removeEventListener("blur", onClose);
    };
  }, [onClose]);
  const ticks = items.some((it) => it && it.checked !== undefined);
  return createPortal(
    <div ref={ref} role="menu" aria-label={label} onContextMenu={(e) => e.preventDefault()} style={{
      position: "fixed", ...at, zIndex: 1000, minWidth: 168, padding: 4, display: "flex", flexDirection: "column",
      background: "var(--raised)", border: "1px solid var(--line-2)", borderRadius: "var(--r)", boxShadow: "var(--shadow)",
    }}>
      {items.map((it, i) => it === null ? (
        <div key={i} style={{ height: 1, margin: "4px 6px", background: "var(--line)" }} />
      ) : (
        <button key={i} type="button" role="menuitem" className="menu-item" disabled={it.disabled} title={it.title}
          style={{ color: it.disabled ? "var(--text-off)" : it.danger ? "var(--danger)" : "var(--text)" }}
          onClick={() => { onClose(); it.onClick(); }}>
          {ticks && (
            <svg width={12} height={12} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {it.checked && <path d="M2 6.5 4.8 9 10 3" />}
            </svg>
          )}
          {it.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
