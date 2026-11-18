"""将同步服务线程里的变更按提交顺序送到网页。"""
import asyncio
from contextlib import suppress

from fastapi import WebSocket, WebSocketDisconnect
from shared.contracts import LocalEvent


class EventHub:
    def __init__(self):
        self.loop = None
        self.queues: set[asyncio.Queue] = set()

    def emit(self, event: LocalEvent):
        if self.loop is not None:
            self.loop.call_soon_threadsafe(self._publish, event.model_dump_json())

    def _publish(self, text):
        for queue in self.queues:
            queue.put_nowait(text)

    async def serve(self, ws: WebSocket):
        await ws.accept()
        queue = asyncio.Queue()
        self.queues.add(queue)

        async def send():
            while True:
                await ws.send_text(await queue.get())

        sender = asyncio.create_task(send())
        try:
            while True:
                await ws.receive_text()
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            self.queues.discard(queue)
            sender.cancel()
            with suppress(asyncio.CancelledError, RuntimeError):
                await sender
