// Camera monitor: a camera plugged into the Mac, shown whole (never cropped), with the centre
// cross and the rule-of-thirds grid drawn over the actual picture.

import { useEffect, useRef, useState } from "react";
import { selectTracking, stopTracking, useTrackingMonitor, useTrack } from "../logic/track";
import { useStore } from "../logic/store";
import { UNSURE_SCORE } from "../logic/trackControl";

export function Monitor() {
  const grid = useStore((s) => s.grid);
  const cross = useStore((s) => s.cross);
  const set = useStore((s) => s.set);
  const video = useRef<HTMLVideoElement>(null);
  const tracking = useTrackingMonitor(video);
  const area = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [aspect, setAspect] = useState(16 / 9);
  const [box, setBox] = useState({ w: 0, h: 0 });

  // fit the picture inside the area at its own aspect ratio
  useEffect(() => {
    const el = area.current!;
    const fit = () => {
      const W = el.clientWidth - 16, H = el.clientHeight - 16;
      setBox(W / H > aspect ? { w: H * aspect, h: H } : { w: W, h: W / aspect });
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, [aspect]);

  const listDevices = async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    setDevices(all.filter((d) => d.kind === "videoinput"));
  };
  useEffect(() => {
    void listDevices();
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, []);

  const pick = async (id: string) => {
    stopTracking();
    useTrack.setState({ready:false,box:null});
    setSrc(id);
    setError("");
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (!id) return;
    try {
      // before camera permission the browser hides device ids: ask for any camera first
      const s = await navigator.mediaDevices.getUserMedia({
        video: id === "default"
          ? { width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      stream.current = s;
      video.current!.srcObject = s;
      await listDevices(); // names appear only after permission is granted
      setSrc(s.getVideoTracks()[0]?.getSettings().deviceId ?? id); // show the camera actually opened
    } catch {
      setError("打不开这个摄像头，检查浏览器的摄像头权限");
      setSrc("");
    }
  };

  const line = "rgba(255,255,255,.28)";
  return (
    <section className="card" style={{ flex: "1.15 1 480px", minWidth: 0, height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div className="cardh">
        <h3>相机监视器</h3>
        <span className="grow" />
        <span title={tracking.reason}>
          <button className="btn sm" type="button" disabled={!tracking.active && !tracking.selecting && !!tracking.reason}
            onClick={tracking.active || tracking.selecting ? () => stopTracking() : selectTracking}>
            {tracking.active || tracking.selecting ? "停止跟踪" : "框选跟踪"}
          </button>
        </span>
        <label className="lbl" htmlFor="vsrc">视频源</label>
        <select id="vsrc" value={src} onChange={(e) => pick(e.target.value)}>
          <option value="">未选择</option>
          {devices.every((d) => !d.deviceId) && <option value="default">默认摄像头（会请求权限）</option>}
          {devices.filter((d) => d.deviceId).map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `摄像头 ${i + 1}`}</option>)}
        </select>
        <button className={`btn sm ${grid ? "on" : ""}`} type="button" onClick={() => set({ grid: !grid })}>九宫格</button>
        <button className={`btn sm ${cross ? "on" : ""}`} type="button" onClick={() => set({ cross: !cross })}>十字</button>
      </div>
      <div ref={area} style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-sunken)" }}>
        <div onPointerDown={tracking.pointerDown} onPointerMove={tracking.pointerMove} onPointerUp={tracking.pointerUp} onPointerCancel={tracking.pointerCancel} style={{
          touchAction: tracking.selecting ? "none" : "auto", cursor: tracking.selecting ? "crosshair" : undefined,
          position: "relative", width: box.w, height: box.h, overflow: "hidden", borderRadius: 2,
          background: "repeating-linear-gradient(135deg, #17191c 0 12px, #141619 12px 24px)",
        }}>
          <video ref={video} autoPlay muted playsInline
            onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) setAspect(v.videoWidth / v.videoHeight); }}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", display: src ? "block" : "none", background: "#000" }} />
          {!src && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, color: "var(--text-faint)" }}>
              <span className="mono" style={{ fontSize: "var(--fs-xs)", letterSpacing: ".08em" }}>相机实时画面</span>
              <span style={{ fontSize: "var(--fs-sm)", color: error ? "var(--warn)" : undefined }}>{error || "在右上角选择视频源"}</span>
            </div>
          )}
          {tracking.box && (tracking.active || tracking.selecting || tracking.lost) && <div style={{
            position: "absolute", pointerEvents: "none", boxSizing: "border-box",
            left: `${tracking.box[0]/640*100}%`, top: `${tracking.box[1]/tracking.height*100}%`,
            width: `${tracking.box[2]/640*100}%`, height: `${tracking.box[3]/tracking.height*100}%`,
            border: `2px solid var(${tracking.lost ? "--danger" : tracking.score < UNSURE_SCORE ? "--warn" : "--accent"})`,
          }} />}
          {(tracking.lost || tracking.selecting) && <span style={{position:"absolute",left:8,bottom:8,color:`var(${tracking.lost ? "--danger" : "--accent"})`,background:"var(--bg-sunken)",padding:"4px 8px",pointerEvents:"none"}}>
            {tracking.lost ? "跟丢了，请重新框选" : "在画面上拖框选择目标"}
          </span>}
          {grid && ["33.333%", "66.666%"].map((p) => (
            <span key={p}>
              <i style={{ position: "absolute", left: p, top: 0, bottom: 0, width: 1, background: line }} />
              <i style={{ position: "absolute", top: p, left: 0, right: 0, height: 1, background: line }} />
            </span>
          ))}
          {cross && (
            <>
              <i style={{ position: "absolute", left: "calc(50% - 22px)", top: "50%", width: 16, height: 1.5, background: "#fff" }} />
              <i style={{ position: "absolute", left: "calc(50% + 6px)", top: "50%", width: 16, height: 1.5, background: "#fff" }} />
              <i style={{ position: "absolute", top: "calc(50% - 22px)", left: "50%", height: 16, width: 1.5, background: "#fff" }} />
              <i style={{ position: "absolute", top: "calc(50% + 6px)", left: "50%", height: 16, width: 1.5, background: "#fff" }} />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
