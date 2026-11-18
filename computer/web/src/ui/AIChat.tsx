import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { activeTurn, clearChat, sendChat, stopChat, toggleChat, useChat } from "../logic/chat";
import { Menu } from "./Menu";
import "../theme/chat.css";

export function AIStar() {
  return <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="m10 2 2.3 5.7L18 10l-5.7 2.3L10 18l-2.3-5.7L2 10l5.7-2.3L10 2Z" fill="currentColor" />
  </svg>;
}

export function AIButton() {
  const open = useChat(s => s.open);
  return <button className={`ai-trigger ${open ? "on" : ""}`} type="button" aria-expanded={open}
    aria-controls="ai-chat" onClick={toggleChat}><AIStar />AI</button>;
}

export function AIChat() {
  const { history, open, full, draft, sending, ready } = useChat();
  const active = !!activeTurn();
  const stream = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => { if (open && stream.current) stream.current.scrollTop = stream.current.scrollHeight; }, [open, history]);
  useEffect(() => { if (!open) setMenu(null); }, [open]);
  if (!open) return null;
  return createPortal(
    <section id="ai-chat" role="dialog" aria-label="AI 助手" className={`ai-chat ${full ? "ai-full" : ""}`}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); toggleChat(); } }}>
      <header className="ai-chat-head">
        <AIStar /><h3>AI 助手</h3><span className="grow" />
        <button className="btn sm ghost" type="button" title="更多" aria-label="对话菜单" onClick={e => {
          const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 });
        }}>···</button>
        <button className="btn sm ghost" type="button" title={full ? "还原" : "全屏"} aria-label={full ? "还原" : "全屏"}
          onClick={() => useChat.setState({ full: !full })}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            {full ? <path d="M6 1v5H1m9-5v5h5M1 10h5v5m4 0v-5h5" /> : <path d="M1 6V1h5m4 0h5v5M1 10v5h5m4 0h5v-5" />}
          </svg>
        </button>
        <button className="btn sm ghost" type="button" title="关闭" aria-label="关闭 AI 助手" onClick={toggleChat}>×</button>
      </header>
      <div ref={stream} className="ai-stream" role="log" aria-live="polite" aria-relevant="additions text">
        {(history.messages ?? []).map(message => <div key={message.id} className={`ai-message ai-${message.role}`}>
          <span className="ai-avatar" aria-label={message.role === "user" ? "用户" : "AI"}>
            {message.role === "assistant" ? <AIStar /> : <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="10" cy="6" r="3" /><path d="M3 18v-2a7 7 0 0 1 14 0v2" /></svg>}
          </span>
          <div className="ai-bubble">{message.text}</div>
        </div>)}
        {active && <div className="ai-message ai-assistant"><span className="ai-avatar"><AIStar /></span>
          <span className="ai-working" role="status">处理中<span className="ai-dots"><i /><i /><i /></span></span>
        </div>}
      </div>
      <footer className="ai-compose">
        <textarea ref={input} value={draft} rows={2} aria-label="发送给 AI 的消息" placeholder="发消息…"
          onChange={e => useChat.setState({ draft: e.target.value })}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void sendChat(); }
          }} />
        {active ? <button className="btn" type="button" onClick={() => void stopChat()}>停止</button> :
          <button className="btn primary" type="button" disabled={!ready || sending || !draft.trim()} onClick={() => void sendChat()}>发送</button>}
      </footer>
      {menu && <Menu {...menu} label="对话菜单" onClose={() => setMenu(null)} items={[
        { label: "清空对话", danger: true, onClick: () => { void clearChat(); } },
      ]} />}
    </section>, document.body,
  );
}
