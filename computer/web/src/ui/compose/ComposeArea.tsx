// The "编排" tab: project bar on top, canvas with its panel in the middle, timeline below.
// The project library itself (search, save as, copy, rename, delete, import, export, sync) is 6b;
// here there is just open, new, rename, the project's camera, and save to the Mac cache.

import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useState } from "react";
import { edit, isDirty, newProject, openProject, redo, removeSelected, save, undo, useCompose } from "../../logic/compose";
import { useStore } from "../../logic/store";
import { Canvas } from "./Canvas";
import { Inspector } from "./Inspector";
import { Timeline } from "./Timeline";

const AUTOSAVE = 30_000; // ms, to the Mac cache only (user doc, 保存和同步)

function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

/** ⌘Z / Ctrl+Z undo, with Shift redo; Delete or Backspace removes the selection. Only on this tab. */
function useComposeKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useStore.getState().tab !== "compose" || typing()) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

/** Mounted by Lower, so it keeps saving while the "找机位" tab is shown. */
export function useAutosave() {
  useEffect(() => {
    const id = setInterval(() => { if (isDirty(useCompose.getState())) void save(); }, AUTOSAVE);
    return () => clearInterval(id);
  }, []);
}

function ProjectBar() {
  const project = useCompose((s) => s.project);
  const dirty = useCompose(isDirty);
  const canUndo = useCompose((s) => s.past.length > 0);
  const canRedo = useCompose((s) => s.future.length > 0);
  const projects = useStore((s) => s.projects);
  const cameras = useStore((s) => s.cameras);
  const mounted = useStore((s) => s.status?.camera.name ?? null);
  const [name, setName] = useState(project?.name ?? "");
  useEffect(() => setName(project?.name ?? ""), [project?.name]);

  const open = (id: string) => {
    if (isDirty(useCompose.getState()) && !confirm("当前工程还没保存，换工程会丢掉修改。继续？")) return;
    openProject(projects.find((p) => p.id === id) ?? null);
  };
  const list = project && !projects.some((p) => p.id === project.id) ? [...projects, project] : projects;
  const camName = project?.camera.name;
  const mismatch = !!project && !!mounted && camName !== mounted;

  return (
    <div className="row" style={{ flex: "none", flexWrap: "wrap", padding: "8px 12px", borderBottom: "1px solid var(--line)" }}>
      <select aria-label="打开工程" value={project?.id ?? ""} onChange={(e) => e.target.value && open(e.target.value)} style={{ height: 30 }}>
        <option value="">打开工程…</option>
        {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button className="btn sm" type="button" onClick={() => {
        if (isDirty(useCompose.getState()) && !confirm("当前工程还没保存，新建会丢掉修改。继续？")) return;
        newProject();
      }}>新建</button>
      {project && (
        <>
          <span className="sep" />
          <input className="txt" aria-label="工程名" value={name} style={{ height: 30, width: 180 }}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== project.name && edit((d) => { d.name = name.trim(); })}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          <span className="lbl">相机</span>
          <select aria-label="工程用的相机" value={camName}
            onChange={(e) => {
              const c = cameras.find((x) => x.name === e.target.value);
              if (c) edit((d) => { d.camera = { name: c.name, version: c.version }; });
            }} style={{ height: 30 }}>
            {!cameras.some((c) => c.name === camName) && <option value={camName}>{camName}（缓存里没有）</option>}
            {cameras.map((c) => <option key={c.name} value={c.name}>{c.name === "none" ? "无相机" : c.name}</option>)}
          </select>
          {mismatch && <span style={{ fontSize: "var(--fs-sm)", color: "var(--warn)" }}>和当前挂载的不一样，不能下发</span>}
          <span className="grow" />
          <button className="btn sm ghost" type="button" disabled={!canUndo} title="撤销 ⌘Z" onClick={undo}>撤销</button>
          <button className="btn sm ghost" type="button" disabled={!canRedo} title="重做 ⇧⌘Z" onClick={redo}>重做</button>
          <span className="lbl" style={{ color: dirty ? "var(--warn)" : "var(--text-dim)" }}>{dirty ? "未保存" : "已保存"}</span>
          <button className="btn sm" type="button" disabled={!dirty} title="保存到本机 ⌘S" onClick={() => void save()}>保存</button>
        </>
      )}
    </div>
  );
}

export function ComposeArea() {
  useComposeKeys();
  return (
    <div className="card" style={{ flex: "1 1 560px", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <ProjectBar />
      <div style={{ flex: 1, minHeight: 90, display: "flex" }}>
        <ReactFlowProvider>
          <Canvas />
        </ReactFlowProvider>
        <Inspector />
      </div>
      <Timeline />
    </div>
  );
}
