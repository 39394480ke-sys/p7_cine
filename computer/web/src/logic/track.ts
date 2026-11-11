import { create } from "zustand";
import { useEffect, type PointerEvent, type RefObject } from "react";
import type { Quat, TrackFrame, TrackResult, TeleopCmd } from "../contracts";
import { useStore } from "./store";
import {
  WIDTH,
  LOW_SCORE,
  LOW_SECONDS,
  MAX_GROWTH,
  REPLY_TIMEOUT,
  SCORE_TAU,
  clamp,
  controlStep,
  newControl,
  ramp,
  slerp,
  trackingAxes,
  type Box,
  type Pair,
} from "./trackControl";

const FALLBACK_CAPTURE_DELAY = 0.12; // camera/transport estimate when captureTime is unavailable
interface View {
  active: boolean;
  selecting: boolean;
  lost: boolean;
  box: Box | null;
  height: number;
  score: number; // low-passed, for the box colour only
  ready: boolean;
}
export const useTrack = create<View>(() => ({
  active: false,
  selecting: false,
  lost: false,
  box: null,
  height: 360,
  score: 1,
  ready: false,
}));
let video: HTMLVideoElement | null = null,
  ws: WebSocket | null = null;
let generation = 0,
  seq = 0,
  pending: { seq: number; time: number; height: number; q: Quat } | null = null;
let control = newControl(),
  want: Pair = [0, 0],
  speed: Pair = [0, 0],
  braking = false,
  yielded = false;
let lastReply = 0,
  lowSince: number | null = null,
  lastTick = 0,
  cameraKey = "",
  startArea = 1;
let callback: number | null = null,
  fallback: ReturnType<typeof setTimeout> | null = null;
const history: { time: number; q: Quat }[] = [];
const now = () => performance.now() / 1000;
// Retain camera poses so each result uses the orientation at capture time.
useStore.subscribe((s, prev) => {
  if (s.status !== prev.status && s.status) {
    history.push({ time: now(), q: s.status.camera_pose.quat });
    while (history.length > 1 && history[0].time < now() - 3) history.shift();
  }
  if (s.conn !== "online") history.length = 0;
});
function poseAt(t: number): Quat | null {
  if (!history.length) return null;
  for (let i = 1; i < history.length; i++)
    if (history[i].time >= t) {
      const a = history[i - 1],
        b = history[i];
      return slerp(a.q, b.q, clamp((t - a.time) / (b.time - a.time), 0, 1));
    }
  return history[history.length - 1].q;
}
function hfov() {
  const s = useStore.getState();
  return s.cameras.find((c) => c.name === s.status?.camera.name)?.hfov_deg;
}
function currentCamera() {
  const c = useStore.getState().status?.camera;
  return `${c?.name}:${c?.version}`;
}
export function trackReason(): string {
  const s = useStore.getState(),
    f = hfov();
  if (!f || !Number.isFinite(f) || f <= 0 || f >= 180)
    return "请先填写有效的水平视场角（0–180 度）";
  if (s.conn !== "online" || s.status?.owner !== s.clientId)
    return "没有控制权";
  if (s.status.state !== "HOLD" && s.status.state !== "TELEOP")
    return "只在保持或遥控状态可开始";
  if (
    !useTrack.getState().ready ||
    !video ||
    video.readyState < 2 ||
    !video.videoWidth ||
    video.paused ||
    video.ended
  )
    return "监视器没有画面";
  return "";
}
// Invalidate pending callbacks before closing the current frame stream.
function closeFrames() {
  generation++;
  if (callback !== null) video?.cancelVideoFrameCallback(callback);
  callback = null;
  if (fallback !== null) clearTimeout(fallback);
  fallback = null;
  const old = ws;
  ws = null;
  old?.close();
  pending = null;
}
export function stopTracking(lost = false) {
  drag = null;
  const v = useTrack.getState();
  if (v.active) braking = true;
  want = [0, 0];
  closeFrames();
  useTrack.setState({ active: false, selecting: false, lost: lost || v.lost });
}
export function selectTracking() {
  if (trackReason()) return;
  stopTracking();
  useTrack.setState({ selecting: true, lost: false, box: null });
}
function start(box: Box) {
  if (trackReason()) {
    stopTracking();
    return;
  }
  closeFrames();
  control = newControl();
  want = [0, 0];
  lowSince = null;
  braking = false;
  yielded = false;
  cameraKey = currentCamera();
  startArea = box[2] * box[3];
  lastReply = now();
  useTrack.setState({
    active: true,
    selecting: false,
    lost: false,
    box,
    score: 1,
  });
  const socket = new WebSocket(
    `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/track`,
  );
  ws = socket;
  socket.onopen = () => schedule(box);
  socket.onerror = socket.onclose = () => {
    if (ws === socket) stopTracking(true);
  };
  socket.onmessage = (e) => {
    if (ws !== socket || !pending || !useTrack.getState().active) return;
    let result: TrackResult;
    try {
      result = JSON.parse(e.data);
    } catch {
      stopTracking(true);
      return;
    }
    if (result.seq !== pending.seq) {
      stopTracking(true);
      return;
    }
    const frame = pending;
    pending = null;
    const dt = now() - lastReply;
    lastReply += dt;
    const b = result.box;
    if (
      !b ||
      b.length !== 4 ||
      !b.every(Number.isFinite) ||
      !Number.isFinite(result.score)
    ) {
      stopTracking(true);
      return;
    }
    const center: Pair = [b[0] + b[2] / 2, b[1] + b[3] / 2];
    const shown = useTrack.getState().score;
    useTrack.setState({
      box: b,
      score: shown + (result.score - shown) * (1 - Math.exp(-dt / SCORE_TAU)),
      height: frame.height,
    });
    if (result.score < LOW_SCORE) lowSince ??= lastReply;
    else lowSince = null;
    if (
      center[0] < 0 ||
      center[0] > WIDTH ||
      center[1] < 0 ||
      center[1] > frame.height ||
      b[2] * b[3] > MAX_GROWTH * startArea ||
      (lowSince !== null && lastReply - lowSince >= LOW_SECONDS)
    ) {
      stopTracking(true);
      return;
    }
    const f = hfov();
    if (trackReason() || !f || currentCamera() !== cameraKey) {
      stopTracking();
      return;
    }
    const next = controlStep(
      control,
      center,
      frame.height,
      f,
      poseAt(frame.time) ?? frame.q,
      frame.time,
    );
    control = next.state;
    want = next.want;
    schedule(null);
  };
}
// Keep exactly one frame in flight; the next capture follows its reply.
function schedule(init: Box | null) {
  const v = video,
    token = generation;
  if (!v) return;
  const capture = (time: number) => {
    callback = null;
    fallback = null;
    if (
      token !== generation ||
      !ws ||
      ws.readyState !== WebSocket.OPEN ||
      pending
    )
      return;
    if (trackReason()) {
      stopTracking();
      return;
    }
    const q = poseAt(time);
    if (!q) {
      stopTracking(true);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = Math.round((WIDTH * v.videoHeight) / v.videoWidth);
    canvas.getContext("2d")!.drawImage(v, 0, 0, WIDTH, canvas.height);
    const frame: TrackFrame = {
      seq: ++seq,
      jpeg: canvas.toDataURL("image/jpeg", 0.7).split(",")[1],
      init_box: init,
    };
    pending = { seq: frame.seq, time, height: canvas.height, q };
    useTrack.setState({ height: canvas.height });
    ws.send(JSON.stringify(frame));
  };
  if (typeof v.requestVideoFrameCallback === "function") {
    callback = v.requestVideoFrameCallback((_t, meta) => {
      const m = meta as VideoFrameCallbackMetadata & { captureTime?: number };
      // captureTime shares performance.now's clock; presentationTime is the fallback anchor.
      capture(
        m.captureTime !== undefined
          ? m.captureTime / 1000
          : m.presentationTime / 1000 - FALLBACK_CAPTURE_DELAY,
      );
    });
  } else
    fallback = setTimeout(
      () => capture(now() - FALLBACK_CAPTURE_DELAY),
      1000 / 30,
    );
}
/** Called by the existing 50 Hz sender. Manual input always wins this tick. */
export function trackCommand(manual: boolean): Omit<TeleopCmd, "seq"> | null {
  const t = now(),
    dt = lastTick ? Math.min(t - lastTick, 0.04) : 0.02;
  lastTick = t;
  if (
    manual &&
    (useTrack.getState().active || useTrack.getState().selecting || braking)
  ) {
    stopTracking();
    yielded = true;
  }
  if (useTrack.getState().active) {
    if (trackReason() || currentCamera() !== cameraKey) stopTracking();
    else if (t - lastReply > REPLY_TIMEOUT) stopTracking(true);
  }
  const active = useTrack.getState().active;
  if (!active && !braking) return null;
  speed = ramp(speed, active ? want : [0, 0], dt);
  const q = useStore.getState().status?.camera_pose.quat;
  const deadman = active || speed.some((v) => Math.abs(v) > 1e-12);
  if (!deadman) braking = false;
  if (manual || yielded || !q) return null;
  return {
    mode: "cartesian",
    frame: "base",
    axes: trackingAxes(speed, q),
    speed_scale: 1,
    deadman,
    target_pos: null,
  };
}

/** Frame lifecycle and selection coordinates live here, not in the monitor component. */
export function useTrackingMonitor(ref: RefObject<HTMLVideoElement | null>) {
  const view = useTrack();
  useStore((s) => s.status);
  useStore((s) => s.cameras);
  useStore((s) => s.conn);
  useEffect(() => {
    video = ref.current;
    const v = video!;
    const ready = () =>
      useTrack.setState({
        ready: !!v.srcObject && v.readyState >= 2 && !v.paused && !v.ended,
      });
    const ended = () => {
      useTrack.setState({ ready: false });
      stopTracking();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") stopTracking();
    };
    v.addEventListener("playing", ready);
    v.addEventListener("emptied", ended);
    v.addEventListener("pause", ended);
    v.addEventListener("ended", ended);
    window.addEventListener("keydown", esc);
    return () => {
      stopTracking();
      video = null;
      useTrack.setState({ ready: false });
      v.removeEventListener("playing", ready);
      v.removeEventListener("emptied", ended);
      v.removeEventListener("pause", ended);
      v.removeEventListener("ended", ended);
      window.removeEventListener("keydown", esc);
    };
  }, [ref]);
  return {
    ...view,
    reason: trackReason(),
    pointerDown,
    pointerMove,
    pointerUp,
    pointerCancel: () => {
      drag = null;
      stopTracking();
    },
  };
}
let drag: Pair | null = null;
function coordinates(e: PointerEvent<HTMLDivElement>): Pair {
  const r = e.currentTarget.getBoundingClientRect(),
    h = video
      ? Math.round((WIDTH * video.videoHeight) / video.videoWidth)
      : 360;
  return [
    clamp(((e.clientX - r.left) / r.width) * WIDTH, 0, WIDTH),
    clamp(((e.clientY - r.top) / r.height) * h, 0, h),
  ];
}
function pointerDown(e: PointerEvent<HTMLDivElement>) {
  if (!useTrack.getState().selecting || e.button !== 0) return;
  drag = coordinates(e);
  e.currentTarget.setPointerCapture(e.pointerId);
  useTrack.setState({
    height: Math.round((WIDTH * video!.videoHeight) / video!.videoWidth),
    box: [...drag, 0, 0],
  });
}
function pointerMove(e: PointerEvent<HTMLDivElement>) {
  if (!drag || !useTrack.getState().selecting) return;
  const p = coordinates(e);
  useTrack.setState({
    box: [
      Math.min(p[0], drag[0]),
      Math.min(p[1], drag[1]),
      Math.abs(p[0] - drag[0]),
      Math.abs(p[1] - drag[1]),
    ],
  });
}
function pointerUp(e: PointerEvent<HTMLDivElement>) {
  if (!drag || !useTrack.getState().selecting) return;
  pointerMove(e);
  drag = null;
  const b = useTrack.getState().box;
  if (b && b[2] >= 2 && b[3] >= 2) {
    const x = Math.round(b[0]),
      y = Math.round(b[1]);
    start([x, y, Math.round(b[0] + b[2]) - x, Math.round(b[1] + b[3]) - y]);
  }
}
