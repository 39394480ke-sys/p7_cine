// Mac-local changes; this connection never talks to the controller board.
import type { LocalEvent } from "../contracts";
import { receiveDeletion, receiveProject, useCompose } from "./compose";
import { loadCache } from "./local";
import { applyChat, loadChat, useChat } from "./chat";
import { useStore } from "./store";

export function startEvents(): () => void {
  let stopped = false;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let connected = false;
  const connect = () => {
    socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/events`);
    socket.onopen = () => {
      const reconnect = connected;
      connected = true;
      // Recover round identity before replaying a missed project version.
      void loadChat().then(async () => {
        if (!reconnect || stopped) return;
        await loadCache();
        const current = useCompose.getState().project;
        if (!current) return;
        const latest = useStore.getState().projects.find(p => p.id === current.id);
        if (!latest) receiveDeletion(current.id);
        else if (Date.parse(latest.updated_at) > Date.parse(current.updated_at)) {
          const turn = useChat.getState().history.turn;
          receiveProject(latest, (turn?.project_ids ?? []).includes(latest.id) ? turn!.turn_id : null);
        }
      }).catch(() => {});
    };
    socket.onmessage = message => {
      const event = JSON.parse(message.data) as LocalEvent;
      if (event.chat) { applyChat(event.chat); return; }
      if (event.source === useStore.getState().clientId) return;
      if (event.kind === "project_saved" && event.project) receiveProject(event.project, event.source === "ai" ? event.turn_id ?? null : null);
      if (event.kind === "project_deleted" && event.project_id) receiveDeletion(event.project_id);
      void loadCache().catch(() => useStore.getState().showToast("本地缓存刷新失败"));
    };
    socket.onclose = () => { if (!stopped) timer = setTimeout(connect, 1000); };
    socket.onerror = () => socket?.close();
  };
  connect();
  return () => { stopped = true; clearTimeout(timer); socket?.close(); };
}
