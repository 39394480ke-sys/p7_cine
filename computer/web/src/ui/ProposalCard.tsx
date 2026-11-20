import type { ArmProposal } from "../contracts";
import { cancelProposal, executeProposal, isProposalPage } from "../logic/proposals";
import { useStore } from "../logic/store";

function ActionIcon({ kind }: { kind: ArmProposal["kind"] }) {
  const path = kind === "enable" || kind === "disable" ? "M12 2v10M6 5a9 9 0 1 0 12 0"
    : kind === "pause" ? "M8 5v14M16 5v14"
    : kind === "start" || kind === "resume" ? "m7 4 13 8-13 8Z"
    : kind === "abort" ? "M5 5h14v14H5Z"
    : kind === "set_camera" || kind === "save_keypose" || kind === "calibrate_payload" ? "M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0"
    : kind === "move_to_joints" || kind === "move_to_keypose" ? "M3 17h5l4-10 5 6h4M14 4l5 1-1 5"
    : kind === "upload" ? "M12 16V3m-5 5 5-5 5 5M4 14v7h16v-7"
    : kind === "ack_fault" ? "m12 3 10 18H2ZM12 9v5m0 3v1"
    : "M8 12V5a2 2 0 0 1 4 0v7-9a2 2 0 0 1 4 0v9-6a2 2 0 0 1 4 0v10c0 4-3 6-7 6-3 0-4-2-6-5l-4-5a2 2 0 0 1 3-2l2 2Z";
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
const LABEL = { pending: "等待执行", executing: "执行中", executed: "已执行", failed: "失败", cancelled: "已取消", expired: "已过期" };
export function ProposalCard({ proposal: p }: { proposal: ArmProposal }) {
  const clientId = useStore(s => s.clientId);
  const mine = p.target_client_id === clientId && isProposalPage(p);
  return <article className={`ai-proposal ai-proposal-${p.status}`}>
    <div className="ai-proposal-top">
      <span className="ai-action-icon"><ActionIcon kind={p.kind} /></span>
      <div className="ai-proposal-body">
        <strong>{p.title}</strong>
        {p.move_preview && <div className="ai-proposal-info">
          <span title={p.move_preview.joint_deltas.map((v, i) => `J${i + 1} ${(v * 180 / Math.PI).toFixed(1)}°`).join(" · ")}>
            最大转角 {(p.move_preview.max_angle * 180 / Math.PI).toFixed(1)}°
          </span>
          <span className="checked">限位 · 高度 · 碰撞已检查</span>
        </div>}
        {p.preview && !p.move_preview && <div className="ai-proposal-info">
          {p.preview.duration != null && <span><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4v4l3 2" /></svg>{p.preview.duration.toFixed(1)} s</span>}
          {p.preview.ok != null && <span className={p.preview.ok ? "checked" : "issues"}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1 6 3v4c0 3-6 7-6 7S2 11 2 8V4Zm-3 7 2 2 4-4" /></svg>{p.preview.ok ? "已检查" : p.preview.issues?.join("；")}</span>}
          {p.preview.message && p.preview.ok == null && <span>{p.preview.message}</span>}
        </div>}
      </div>
    </div>
    {p.status === "pending" && p.needs_confirm
      ? <div className="ai-proposal-actions" title={mine ? undefined : "在持有控制权的页面确认"}>
        <button type="button" className="btn primary" disabled={!mine} onClick={() => void executeProposal(p, true)}>确认执行 ▶</button>
        <button type="button" className="btn" disabled={!mine} onClick={() => void cancelProposal(p)}>取消</button>
      </div>
      : <div className="ai-proposal-result" role="status">{LABEL[p.status ?? "pending"]}{p.message && p.message !== LABEL[p.status ?? "pending"] ? ` · ${p.message}` : ""}</div>}
  </article>;
}
