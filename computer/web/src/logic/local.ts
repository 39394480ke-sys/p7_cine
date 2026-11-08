// Calls to the Mac local service (same origin as the page).

import type { CameraProfile, KeyPose, RobotConfig } from "../contracts";
import { useStore } from "./store";

export interface Settings {
  pi_host: string;
  pi_port: number;
}

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

export const getSettings = () => get<Settings>("/api/settings");

/** Read the cached config, cameras and key poses into the store. */
export async function loadCache(): Promise<void> {
  const [config, cameras, keyposes] = await Promise.all([
    get<RobotConfig>("/api/robot_config"),
    get<CameraProfile[]>("/api/cameras"),
    get<KeyPose[]>("/api/keyposes"),
  ]);
  useStore.getState().set({ cachedConfigVersion: config.version, cameras, keyposes });
}

let syncing = false;
let lastTry = 0;

/** Ask the local service to pull from the Pi once, then reload the cache. Returns false on failure. */
export async function sync(force = false): Promise<boolean> {
  const now = Date.now();
  if (syncing || (!force && now - lastTry < 10_000)) return false;
  syncing = true;
  lastTry = now;
  try {
    const r = await fetch("/api/sync", { method: "POST" });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      useStore.getState().showToast(`同步失败：${body.detail ?? r.status}`);
      return false;
    }
    await loadCache();
    return true;
  } catch {
    useStore.getState().showToast("同步失败：本地服务没有回应");
    return false;
  } finally {
    syncing = false;
  }
}

/** Called on every status: sync when the Pi's config or mounted camera is newer than the cache. */
export function syncIfStale(): void {
  const { status, cachedConfigVersion, cameras } = useStore.getState();
  if (!status) return;
  const cam = cameras.find((c) => c.name === status.camera.name);
  if (status.robot_config_version !== cachedConfigVersion || !cam || cam.version !== status.camera.version) {
    void sync();
  }
}
