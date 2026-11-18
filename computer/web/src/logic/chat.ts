// Shared conversation state. The transport can later be served by an in-process assistant.
import { create } from "zustand";
import type { ChatHistory, ChatRequest } from "../contracts";
import { commit, isDirty, save, selected, useCompose } from "./compose";
import { useStore } from "./store";

interface ChatUI {
  history: ChatHistory;
  open: boolean;
  full: boolean;
  draft: string;
  sending: boolean;
  ready: boolean;
}
export const useChat = create<ChatUI>(() => ({
  history: { messages: [], turn: null }, open: false, full: false, draft: "", sending: false, ready: false,
}));
let epoch = 0;
export const activeTurn = () => {
  const turn = useChat.getState().history.turn;
  return turn && (turn.state === "waiting" || turn.state === "processing") ? turn : null;
};
export function isProjectLocked(id: string | null | undefined): boolean {
  const turn = activeTurn();
  if (!id || !turn) return false;
  const context = useChat.getState().history.messages?.find(m => m.role === "user" && m.turn_id === turn.turn_id)?.context;
  return context?.project_id === id || (turn.project_ids ?? []).includes(id);
}
export function applyChat(history: ChatHistory): void {
  epoch++;
  useChat.setState({ history, ready: true });
}
export function toggleChat(): void {
  useChat.setState(s => ({ open: !s.open }));
}
async function request(path: string, method = "GET", body?: ChatRequest): Promise<boolean> {
  const before = epoch;
  try {
    const response = await fetch(path, { method, headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "对话操作失败");
    if (epoch === before) applyChat(data as ChatHistory);
    return true;
  } catch (error) {
    useStore.getState().showToast(error instanceof Error ? error.message : "本地服务没有回应");
    return false;
  }
}
export const loadChat = () => request("/api/ai/chat");
export const stopChat = () => request("/api/ai/stop", "POST");
export const clearChat = () => request("/api/ai/chat", "DELETE");
export async function sendChat(): Promise<boolean> {
  const ui = useChat.getState();
  const text = ui.draft.trim();
  if (!text || !ui.ready || ui.sending || activeTurn()) return false;
  useChat.setState({ sending: true });
  try {
    // Finish dragging as well as typing before publishing the snapshot to the assistant.
    if (useCompose.getState().dragStart) commit();
    if (isDirty(useCompose.getState()) && !(await save())) return false;
    const project = useCompose.getState().project;
    const body: ChatRequest = { text, context: {
      page: useStore.getState().tab, project_id: project?.id ?? null, project_name: project?.name ?? null,
      selection: selected().map(s => ({ kind: s.kind, id: s.id })),
    } };
    const ok = await request("/api/ai/messages", "POST", body);
    if (ok && useChat.getState().draft === ui.draft) useChat.setState({ draft: "" });
    return ok;
  } finally { useChat.setState({ sending: false }); }
}
