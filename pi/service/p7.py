"""Isolated phase-one P7 service. Does not use the old six-joint Executor/app.

Run from the repository root: python -m pi.service.p7 --config config/p7.example.json
One controlling WebSocket, /p7/ws. Startup connects/readbacks only, never enables motion.
"""
from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import logging
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from pi.executor.p7_teleop import P7Teleop
from shared.contracts.p7 import P7Action, P7Config
from shared.contracts.teleop import TeleopCmd

log = logging.getLogger(__name__)


def create_app(config: P7Config, *, executor=None, origins=None) -> FastAPI:
    executor = executor or P7Teleop(config)
    origins = set(origins or ["http://127.0.0.1:8088", "http://localhost:8088"])
    owner = None

    @contextlib.asynccontextmanager
    async def lifespan(app):
        await run_in_threadpool(executor.start)
        try:
            yield
        finally:
            await run_in_threadpool(executor.close)

    app = FastAPI(title="P7 handpad validation", lifespan=lifespan)

    @app.get("/p7/status")
    async def status():
        return await run_in_threadpool(executor.status)

    @app.websocket("/p7/ws")
    async def control(ws: WebSocket):
        nonlocal owner
        if ws.headers.get("origin") not in origins:
            await ws.close(code=1008, reason="Open the supplied page on localhost:8088")
            return
        if owner is not None:
            await ws.close(code=1008, reason="Another P7 controller is already connected")
            return
        # Reserve synchronously before the first await; no owner race between sockets.
        owner = ws
        sender = None
        lock = asyncio.Lock()
        pending = None

        async def send(value):
            async with lock:
                await asyncio.wait_for(ws.send_json(value), timeout=1.0)

        async def push():
            try:
                while True:
                    value = await run_in_threadpool(executor.status)
                    await send({"type": "status", **value.model_dump(mode="json")})
                    await asyncio.sleep(0.1)
            except Exception:
                # A browser that stopped consuming must not retain a live input session.
                with contextlib.suppress(Exception):
                    await ws.close(code=1011)

        async def act(action):
            try:
                await run_in_threadpool(getattr(executor, action))
                await send({"type": "result", "action": action, "ok": True})
            except Exception as exc:
                await send({"type": "result", "action": action, "ok": False, "message": str(exc)})

        try:
            await ws.accept()
            await run_in_threadpool(executor.new_input_session)
            sender = asyncio.create_task(push())
            while True:
                text = await ws.receive_text()
                if len(text) > 4096:
                    await ws.close(code=1009)
                    break
                try:
                    data = json.loads(text)
                    if not isinstance(data, dict):
                        raise ValueError("JSON message must be an object")
                    if "action" in data:
                        command = P7Action.model_validate(data)
                        if command.action == "estop":
                            executor.request_estop()
                            await act("estop")
                        elif pending is not None and not pending.done():
                            await send({"type": "result", "ok": False, "message": "An action is still running"})
                        else:
                            pending = asyncio.create_task(act(command.action))
                    else:
                        executor.receive(TeleopCmd.model_validate(data))
                except (ValueError, TypeError) as exc:
                    # Invalid/unsupported movement input ends the session instead of
                    # leaving the previous nonzero input alive until its deadline.
                    await send({"type": "result", "ok": False, "message": str(exc)})
                    break
        except WebSocketDisconnect:
            pass
        finally:
            if sender is not None:
                sender.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await sender
            # Do not cancel a running SDK call: wait, then invalidate its session.
            if pending is not None:
                with contextlib.suppress(Exception):
                    await pending
            try:
                await run_in_threadpool(executor.disconnect_input)
            finally:
                owner = None
                with contextlib.suppress(Exception):
                    await ws.close()

    return app


def main():
    import uvicorn

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path("config/p7.example.json"))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8007)
    parser.add_argument("--origin", action="append", help="Allowed browser Origin; repeat for multiple origins")
    args = parser.parse_args()
    config = P7Config.model_validate_json(args.config.read_text(encoding="utf-8"))
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(create_app(config, origins=args.origin), host=args.host, port=args.port,
                ws="websockets", ws_ping_interval=0.5, ws_ping_timeout=1.5,
                ws_max_size=4096, ws_max_queue=4)


if __name__ == "__main__":
    main()
