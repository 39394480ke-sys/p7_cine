import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activeTurn, clearChat, sendChat, stopChat, toggleChat, useChat } from "../logic/chat";
import { useCompose } from "../logic/compose";
import { useStore } from "../logic/store";
import { ProposalCard } from "./ProposalCard";
import { Menu } from "./Menu";
import "../theme/chat.css";

export function AIStar() {
  return <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="m9 4 2.2 5.3L16 12l-4.8 2.2L9 20l-2.2-5.8L2 12l4.8-2.7L9 4Zm7-4 1.1 2.9L20 4l-2.9 1.1L16 8l-1.1-2.9L12 4l2.9-1.1L16 0ZM3 1l.8 1.7L5.5 3.5l-1.7.8L3 6l-.8-1.7L.5 3.5l1.7-.8L3 1Z" fill="currentColor" />
  </svg>;
}

// One strip drawn in SVG (viewBox 450 × 40): the white page tab ends in an S-curve into the AI part,
// whose bottom edge dips slightly and glows. The 编排 highlight is the same shape mirrored.
const TAB_PATH = "M12 0H134C158 0 151 40 175 40H12A12 12 0 0 1 0 28V12A12 12 0 0 1 12 0Z";
const AI_FILL = "M134 0C158 0 151 40 175 40Q225 47 275 40C299 40 292 0 316 0Z";
const AI_EDGE = "M134 0C158 0 151 40 175 40Q225 47 275 40C299 40 292 0 316 0";

export function ModeStrip({ tab, onFind, onCompose }: { tab: string; onFind: () => void; onCompose: () => void }) {
  const open = useChat(s => s.open);
  return <div className={`ai-mode-strip ${open ? "ai-open" : ""}`} role="group" aria-label="模式切换">
    <svg className="ai-strip-art" viewBox="0 0 450 40" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="ai-edge-fade" x1="134" x2="316" y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0" />
          <stop offset=".3" stopColor="var(--accent)" />
          <stop offset=".7" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="ai-under-glow" cx="225" cy="42" r="70" gradientUnits="userSpaceOnUse" gradientTransform="matrix(1 0 0 .22 0 32.8)">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".75" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </radialGradient>
        <filter id="ai-blur" x="-20%" y="-100%" width="140%" height="300%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <rect className="ai-strip-body" x=".5" y=".5" width="449" height="39" rx="12" />
      <ellipse className="ai-strip-halo" cx="225" cy="42" rx="95" ry="16" fill="url(#ai-under-glow)" />
      <path className="ai-strip-mid" d={AI_FILL} />
      <path className={`ai-strip-tab ${tab === "find" ? "on" : ""}`} d={TAB_PATH} />
      <path className={`ai-strip-tab ${tab === "compose" ? "on" : ""}`} d={TAB_PATH} transform="translate(450 0) scale(-1 1)" />
      <path className="ai-strip-edge-blur" d={AI_EDGE} stroke="url(#ai-edge-fade)" filter="url(#ai-blur)" />
      <path className="ai-strip-edge" d={AI_EDGE} stroke="url(#ai-edge-fade)" />
    </svg>
    <button className={`ai-strip-btn ${tab === "find" ? "on" : ""}`} type="button" aria-pressed={tab === "find"} onClick={onFind}>找机位</button>
    <button className={`ai-strip-btn ai-trigger ${open ? "on" : ""}`} type="button" aria-expanded={open}
      aria-controls="ai-chat" onClick={toggleChat}><AIStar />AI</button>
    <button className={`ai-strip-btn ${tab === "compose" ? "on" : ""}`} type="button" aria-pressed={tab === "compose"} onClick={onCompose}>编排</button>
  </div>;
}

export function AIChat() {
  const { history, pending, open, full, draft, sending, ready } = useChat();
  const active = !!activeTurn();
  const tab = useStore(st => st.tab);
  const projectName = useCompose(st => st.project?.name);
  const context = tab === "compose" ? (projectName ? `编排 · ${projectName}` : "编排") : "找机位";
  useLayoutEffect(() => {
    if (input.current) { input.current.style.height = "auto"; input.current.style.height = `${Math.min(input.current.scrollHeight, 120)}px`; }
  }, [draft, open]);
  const stream = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (open && stream.current) stream.current.scrollTop = stream.current.scrollHeight; }, [open, history, pending]);
  useEffect(() => { if (!open) setMenu(null); }, [open]);
  if (!open) return null;
  return createPortal(
    <section id="ai-chat" role="dialog" aria-label="AI 助手" className={`ai-chat ${full ? "ai-full" : ""}`}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); toggleChat(); } }}>
      <header className="ai-chat-head">
        <AIStar /><h3>AI 助手</h3><span className="ai-context" title={context}>{context}</span><span className="grow" />
        <button className="ai-icon-button" type="button" title={full ? "还原" : "全屏"} aria-label={full ? "还原" : "全屏"}
          onClick={() => useChat.setState({ full: !full })}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            {full ? <path d="M6 1v5H1m9-5v5h5M1 10h5v5m4 0v-5h5" /> : <path d="M1 6V1h5m4 0h5v5M1 10v5h5m4 0h5v-5" />}
          </svg>
        </button>
        <button className="ai-icon-button" type="button" title="关闭" aria-label="关闭 AI 助手" onClick={toggleChat}><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 4 12 12M16 4 4 16" /></svg></button>
      </header>
      <div ref={stream} className="ai-stream" role="log" aria-live="polite" aria-relevant="additions text">
        {[...(history.messages ?? []), ...(pending ? [pending] : []), ...(history.proposals ?? [])]
          .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
          .map(message => "kind" in message
            ? <div key={message.id} className="ai-message ai-assistant"><span className="ai-avatar"><AIStar /></span><ProposalCard proposal={message} /></div>
            : <div key={message.id} className={`ai-message ai-${message.role}`}>
          <span className="ai-avatar" aria-label={message.role === "user" ? "用户" : "AI"}>
            {message.role === "assistant" ? <AIStar /> : <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="10" cy="6" r="3" /><path d="M3 18v-2a7 7 0 0 1 14 0v2" /></svg>}
          </span>
          <div className="ai-bubble">{message.text}</div>
        </div>)}
        {(active || sending) && <div className="ai-message ai-assistant"><span className="ai-avatar"><AIStar /></span>
          <span className="ai-working" role="status">处理中<span className="ai-dots"><i /><i /><i /></span></span>
        </div>}
      </div>
      <footer className="ai-compose">
        <button className="ai-new" type="button" aria-label="对话菜单" title="新对话" onClick={e => {
          const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.top - 48 });
        }}><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M10 3v14M3 10h14" /></svg></button>
        <div className="ai-input-wrap">
          <textarea ref={input} value={draft} rows={1} aria-label="发送给 AI 的消息" placeholder="输入你的指令…"
            onChange={e => useChat.setState({ draft: e.target.value })}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void sendChat(); }
            }} />
          <button className="ai-send" type="button" aria-label={active ? "停止" : "发送"} title={active ? "停止" : "发送"}
            disabled={!active && (!ready || sending || !draft.trim())} onClick={() => { if (active) void stopChat(); else void sendChat(); }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {active ? <rect x="6" y="6" width="12" height="12" rx="2" /> : <path d="M21.5 2.5 15 21l-4.1-7.8L3 9l18.5-6.5ZM11.2 11.8l3 5.7 4.7-13.2-7.7 7.5Z" />}
            </svg>
          </button>
        </div>
      </footer>
      {menu && <Menu {...menu} label="对话菜单" onClose={() => setMenu(null)} items={[
        { label: "新对话", danger: true, onClick: () => { void clearChat(); } },
      ]} />}
    </section>, document.body,
  );
}
