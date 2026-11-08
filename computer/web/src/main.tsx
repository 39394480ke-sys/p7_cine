import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Layout } from "./Layout";
import { startLink } from "./logic/link";
import { getSettings, loadCache } from "./logic/local";
import { useStore } from "./logic/store";
import { startTeleopLoop } from "./logic/teleop";
import "./theme/tokens.css";
import "./theme/base.css";

async function boot() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Layout />
    </StrictMode>,
  );
  try {
    await loadCache();
  } catch {
    useStore.getState().showToast("读不到本地缓存，连上树莓派后会自动同步");
  }
  const s = await getSettings();
  startLink(s.pi_host, s.pi_port);
  startTeleopLoop();
}

void boot();
