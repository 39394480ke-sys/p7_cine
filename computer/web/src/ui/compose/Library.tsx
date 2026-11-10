// 工程库 window (user doc, 编排页): search by name, newest first; each row shows the name, when it
// was saved and whether it is synced to the Pi, with open, copy, rename and delete.
// Deleting asks first and needs the Pi (the Pi keeps the project library).

import { useEffect, useState } from "react";
import type { Project } from "../../contracts";
import { copyProject, isDirty, openProject, removeProject, renameProject, useCompose } from "../../logic/compose";
import { useStore } from "../../logic/store";

const close = () => useStore.getState().set({ overlay: null });

function when(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Row({ p }: { p: Project }) {
  const openId = useCompose((s) => s.project?.id);
  const unsynced = useStore((s) => s.unsynced.includes(p.id));
  const online = useStore((s) => s.conn === "online");
  const [renaming, setRenaming] = useState<string | null>(null);
  const isOpen = openId === p.id;

  const open = () => {
    if (!isOpen && isDirty(useCompose.getState()) && !confirm("当前工程还没保存，换工程会丢掉修改。继续？")) return;
    if (!isOpen) openProject(p);
    close();
  };
  const rename = async () => {
    const n = renaming?.trim();
    setRenaming(null);
    if (n && n !== p.name) await renameProject(p, n);
  };
  const remove = async () => {
    if (confirm(`删除工程"${p.name}"？树莓派和本机上的都会删掉，不能恢复。`)) await removeProject(p.id);
  };

  return (
    <div className="row" style={{ padding: "8px 10px", borderRadius: "var(--r-sm)", background: isOpen ? "var(--selected)" : "#202428" }}>
      <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {renaming === null ? (
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {p.name}{isOpen && <span className="dim">（打开中）</span>}
          </span>
        ) : (
          <input className="txt" aria-label="新名字" autoFocus value={renaming} style={{ height: 28 }}
            onChange={(e) => setRenaming(e.target.value)} onBlur={rename}
            onKeyDown={(e) => { if (e.key === "Enter") void rename(); if (e.key === "Escape") setRenaming(null); }} />
        )}
        <span className="mono" style={{ fontSize: "var(--fs-xs)", color: "var(--text-dim)" }}>
          {when(p.updated_at)} · <span style={{ color: unsynced ? "var(--warn)" : "var(--text-dim)" }}>{unsynced ? "未同步" : "已同步"}</span>
        </span>
      </div>
      <button className="btn sm" type="button" onClick={open}>打开</button>
      <button className="btn sm" type="button" onClick={() => void copyProject(p)}>复制</button>
      <button className="btn sm" type="button" onClick={() => setRenaming(p.name)}>重命名</button>
      <button className="btn sm outline-danger" type="button" disabled={!online} title={online ? "" : "要连着树莓派"} onClick={remove}>删除</button>
    </div>
  );
}

export function Library() {
  const projects = useStore((s) => s.projects);
  const [q, setQ] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const shown = projects
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return (
    <div className="backdrop" onClick={close}>
      <div className="dlg" style={{ width: 640, maxHeight: "80vh" }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h4>工程库</h4>
          <button className="btn sm" type="button" onClick={close}>关闭</button>
        </div>
        <input className="txt" aria-label="搜索工程" placeholder="按名字搜索" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
          {shown.length === 0 && <span className="dim" style={{ padding: 8 }}>{projects.length ? "没有名字里带这个的工程" : "还没有工程"}</span>}
          {shown.map((p) => <Row key={p.id} p={p} />)}
        </div>
        <span className="lbl">工程存在本机；点工程栏的"同步工程"才和树莓派对一次，较晚保存的那份留下。</span>
      </div>
    </div>
  );
}
