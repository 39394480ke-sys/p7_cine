"""Mac local service (FastAPI): serves the web page and the robot model, and keeps the cache.

- /                    the built web page (computer/web/dist)
- /static/robot/…      shared/robot: URDF and meshes for the 3D view
- /api/settings        the Pi address, from data/computer/settings.json
- /api/sync            pull robot config, camera library and key poses from the Pi into the cache
- /api/robot_config, /api/cameras, /api/keyposes   read the cache
- PUT / DELETE /api/cameras/{name}   change the camera library on the Pi, then sync
- /api/projects        read the project cache (stage 5: hand-written files in data/computer/projects/)
- PUT /api/projects/{id}   save a project to the Mac cache, offline too (stage 6)
- POST /api/projects/sync, GET /api/projects/sync_state, DELETE /api/projects/{id}   project sync with the Pi
- PUT / DELETE /api/keyposes/{id}   rename or delete a key pose on the Pi, then sync
- POST /api/plan       Project → PlanResult (shared/planner), with the cached config and camera

The local service never moves the arm: commands, teleop and status go straight between the
web page and the Pi. It syncs only when the web page asks, once, with a 2 s timeout.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import urllib.error
import urllib.request
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, TypeAdapter

from computer.tracking import TrackingSession, models
from shared.contracts import TrackFrame, CameraProfile, KeyPose, PlanResult, Project, RobotConfig
from shared.library import Store
from shared.planner import plan
from shared.validation import ArmModel

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data" / "computer"
ROBOT_DIR = ROOT / "shared" / "robot"
WEB_DIST = ROOT / "computer" / "web" / "dist"
SETTINGS = DATA_DIR / "settings.json"
SYNCED = DATA_DIR / "projects_synced.json"  # project id → its updated_at at the last project sync
BOARD_NAMES = {"rdk": "RDK", "pi": "树莓派"}
PI_TIMEOUT = 2.0  # s, one request to the Pi; no retries here

log = logging.getLogger("computer")


class Settings(BaseModel):
    pi_host: str = "192.168.127.10"  # RDK X5; scripts/use_board.sh rewrites the file when switching
    pi_port: int = 8000
    board: Literal["rdk", "pi"] = "rdk"  # main controller board, named in the page text


def load_settings() -> Settings:
    """Created with the defaults on first run; edit the file to point at another Pi."""
    if not SETTINGS.exists():
        SETTINGS.parent.mkdir(parents=True, exist_ok=True)
        SETTINGS.write_text(Settings().model_dump_json(indent=2) + "\n", encoding="utf-8")
    return Settings.model_validate_json(SETTINGS.read_text(encoding="utf-8"))


def create_app() -> FastAPI:
    store = Store(DATA_DIR)
    active_track: tuple[WebSocket, TrackingSession] | None = None
    track_lock = asyncio.Lock()

    @asynccontextmanager
    async def lifespan(app):
        models.start()
        try:
            yield
        finally:
            if active_track is not None:
                socket, session = active_track
                with suppress(RuntimeError):
                    await socket.close(code=1001)
                await asyncio.to_thread(session.close)

    app = FastAPI(title="reBot_cine Mac", lifespan=lifespan)

    @app.get("/api/track/status")
    def track_status():
        return {"ready": models.ready}

    @app.websocket("/ws/track")
    async def track(ws: WebSocket):
        nonlocal active_track
        await ws.accept()
        session = None
        try:
            # Serialize replacement and wait for the former inference owner to finish.
            async with track_lock:
                if active_track is not None:
                    old_ws, old_session = active_track
                    active_track = None
                    with suppress(RuntimeError):
                        await old_ws.close(code=1000, reason="Tracking connection replaced")
                    await asyncio.to_thread(old_session.close)
                if not models.ready:
                    await ws.close(code=1013, reason="Tracking models are not ready")
                    return
                session = TrackingSession()
                active_track = (ws, session)
            while active_track is not None and active_track[0] is ws:
                frame = TrackFrame.model_validate_json(await ws.receive_text())
                if active_track is None or active_track[0] is not ws:
                    break
                result = await asyncio.to_thread(session.process, frame)
                if active_track is not None and active_track[0] is ws:
                    await ws.send_text(result.model_dump_json())
        except WebSocketDisconnect:
            pass
        except ValueError:
            with suppress(RuntimeError):
                await ws.close(code=1008, reason="Invalid tracking frame")
        except Exception:
            if active_track is not None and active_track[0] is ws:
                log.exception("Tracking failed")
                with suppress(RuntimeError):
                    await ws.close(code=1011, reason="Tracking failed")
        finally:
            async with track_lock:
                if session is not None:
                    await asyncio.to_thread(session.close)
                if active_track is not None and active_track[0] is ws:
                    active_track = None

    @app.middleware("http")
    async def no_stale_page(request: Request, call_next):
        """The browser must recheck the page itself after every build, or it keeps an old copy that
        points at the old script. Built scripts have the content hash in their name and may be cached."""
        response = await call_next(request)
        if not request.url.path.startswith("/assets/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    def pi_get(path: str):
        s = load_settings()
        url = f"http://{s.pi_host}:{s.pi_port}{path}"
        try:
            with urllib.request.urlopen(url, timeout=PI_TIMEOUT) as r:
                return json.loads(r.read())
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise HTTPException(502, f"连不上{BOARD_NAMES[s.board]} {s.pi_host}:{s.pi_port}：{getattr(e, 'reason', e)}")

    def pi_send(method: str, path: str, body: dict | None = None):
        """One write request to the Pi; its HTTP errors come back to the page unchanged."""
        s = load_settings()
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(f"http://{s.pi_host}:{s.pi_port}{path}", data=data, method=method,
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=PI_TIMEOUT) as r:
                text = r.read()
                return json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            detail = json.loads(e.read() or b"{}").get("detail", str(e))
            raise HTTPException(e.code, detail)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise HTTPException(502, f"连不上{BOARD_NAMES[s.board]} {s.pi_host}:{s.pi_port}：{getattr(e, 'reason', e)}")

    @app.get("/api/settings")
    def get_settings() -> Settings:
        return load_settings()

    @app.post("/api/sync")
    def sync() -> dict:
        """Replace the cache with the Pi's robot config, camera library and key poses."""
        config = RobotConfig.model_validate(pi_get("/api/robot_config"))
        cameras = TypeAdapter(list[CameraProfile]).validate_python(pi_get("/api/cameras"))
        keyposes = TypeAdapter(list[KeyPose]).validate_python(pi_get("/api/keyposes"))
        store.save_robot_config(config, bump=False)
        for cam in cameras:
            store.save_camera(cam, bump=False)
        names = {cam.name for cam in cameras}
        for path in (DATA_DIR / "cameras").glob("*.json"):
            if path.stem not in names:
                path.unlink()
        ids = {kp.id for kp in keyposes}
        for kp in keyposes:
            store.save_keypose(kp)
        for kp in store.keyposes():
            if kp.id not in ids:
                store.delete_keypose(kp.id)
        log.info("已同步：配置 v%d，相机 %d 个，关键姿态 %d 个", config.version, len(cameras), len(keyposes))
        return {"robot_config_version": config.version, "cameras": len(cameras), "keyposes": len(keyposes)}

    @app.get("/api/robot_config")
    def get_robot_config() -> RobotConfig:
        return store.robot_config()

    @app.get("/api/cameras")
    def get_cameras() -> list[CameraProfile]:
        return store.cameras()

    @app.put("/api/cameras/{name}")
    def put_camera(name: str, profile: CameraProfile) -> CameraProfile:
        saved = CameraProfile.model_validate(pi_send("PUT", f"/api/cameras/{name}", profile.model_dump(mode="json")))
        sync()
        return saved

    @app.delete("/api/cameras/{name}")
    def delete_camera(name: str) -> None:
        pi_send("DELETE", f"/api/cameras/{name}")
        sync()

    @app.get("/api/keyposes")
    def get_keyposes() -> list[KeyPose]:
        return store.keyposes()

    @app.get("/api/projects")
    def get_projects() -> list[Project]:
        return store.projects()

    @app.put("/api/projects/{project_id}")
    def put_project(project_id: str, project: Project) -> Project:
        """Save to the Mac cache only; "同步工程" takes it to the Pi (data doc, section 七)."""
        if project.id != project_id:
            raise HTTPException(400, "工程 id 和地址里的不一致")
        return store.save_project(project.model_copy(update={
            "updated_at": datetime.now(timezone.utc), "robot_config_version": store.robot_config().version}))

    def synced_stamps() -> dict[str, str]:
        return json.loads(SYNCED.read_text(encoding="utf-8")) if SYNCED.exists() else {}

    def write_stamps(stamps: dict[str, str]) -> None:
        SYNCED.write_text(json.dumps(stamps, indent=1) + "\n", encoding="utf-8")

    @app.get("/api/projects/sync_state")
    def project_sync_state() -> dict:
        """Ids of the cached projects changed since the last project sync (or never synced)."""
        stamps = synced_stamps()
        return {"unsynced": [p.id for p in store.projects() if stamps.get(p.id) != p.updated_at.isoformat()]}

    @app.post("/api/projects/sync")
    def sync_projects() -> dict:
        """Only on "同步工程": the later saved copy of each project wins on both sides; one that is
        only on one side is copied to the other. Nothing is backed up."""
        remote = {p.id: p for p in TypeAdapter(list[Project]).validate_python(pi_get("/api/projects"))}
        local = {p.id: p for p in store.projects()}
        pushed = pulled = 0
        stamps: dict[str, str] = {}
        for pid in remote.keys() | local.keys():
            mine, theirs = local.get(pid), remote.get(pid)
            if theirs is None or (mine is not None and mine.updated_at > theirs.updated_at):
                kept = Project.model_validate(pi_send("PUT", f"/api/projects/{pid}", mine.model_dump(mode="json", by_alias=True)))
                pushed += 1
                if kept.updated_at != mine.updated_at:  # the Pi had a later one after all
                    store.save_project(kept)
                    pulled += 1
            elif mine is None or theirs.updated_at > mine.updated_at:
                kept = store.save_project(theirs)
                pulled += 1
            else:
                kept = mine
            stamps[pid] = kept.updated_at.isoformat()
        write_stamps(stamps)
        log.info("工程已同步：推送 %d 个，拉回 %d 个", pushed, pulled)
        return {"pushed": pushed, "pulled": pulled}

    @app.delete("/api/projects/{project_id}")
    def delete_project(project_id: str) -> None:
        """Only while the Pi answers: delete there first, then here."""
        pi_send("DELETE", f"/api/projects/{project_id}")
        store.delete_project(project_id)
        stamps = synced_stamps()
        if stamps.pop(project_id, None) is not None:
            write_stamps(stamps)

    @app.put("/api/keyposes/{keypose_id}")
    def put_keypose(keypose_id: str, keypose: KeyPose) -> KeyPose:
        """Rename: the Pi keeps the key pose library; the cache follows by a sync."""
        saved = KeyPose.model_validate(pi_send("PUT", f"/api/keyposes/{keypose_id}", keypose.model_dump(mode="json")))
        sync()
        return saved

    @app.delete("/api/keyposes/{keypose_id}")
    def delete_keypose(keypose_id: str) -> None:
        pi_send("DELETE", f"/api/keyposes/{keypose_id}")
        sync()

    arm_lock = threading.Lock()  # ArmModel is not thread-safe; FastAPI runs these in a thread pool
    arm_cache: dict[str, ArmModel] = {}

    @app.post("/api/plan")
    def post_plan(project: Project) -> PlanResult:
        config = store.robot_config()
        try:
            camera = store.camera(project.camera.name)
        except KeyError:
            raise HTTPException(404, f"本地缓存里没有相机 {project.camera.name}，先同步")
        with arm_lock:
            key = config.model_dump_json()
            if key not in arm_cache:
                arm_cache.clear()
                arm_cache[key] = ArmModel(config)
            return plan(project, config, camera, arm_cache[key])

    app.mount("/static/robot", StaticFiles(directory=ROBOT_DIR), name="robot")
    if WEB_DIST.exists():
        app.mount("/", StaticFiles(directory=WEB_DIST, html=True), name="web")
    else:
        @app.get("/", response_class=HTMLResponse)
        def not_built() -> str:
            return "<p>网页还没打包：<code>cd computer/web && npm run build</code>，然后重启本服务。</p>"

    return app
