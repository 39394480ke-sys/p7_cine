"""DaSiamRPN per frame, independently remembered EdgeTAM verification.

Only boxes and states leave this module. No robot state or motion commands.
"""
from __future__ import annotations

import base64
import math
import threading
from collections import OrderedDict, deque
from dataclasses import dataclass
from time import monotonic, perf_counter

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from shared.contracts import TrackFrame, TrackResult
from .models import models

ABSENCE_COUNT = 2
DISAGREEMENT_COUNT = 2
PARTIAL_AREA = 0.35
PARTIAL_RATIO = 2.5
REFERENCE_AREA_MIN = 0.7
REFERENCE_AREA_MAX = 1.5
REFERENCE_BLEND = 0.1
RECOVERY_COUNT = 3
RECOVERY_AREA_MIN = 0.5
RECOVERY_AREA_MAX = 2.0
SEARCH_SECONDS = 10.0
CACHE_SECONDS = 1.0


@dataclass(frozen=True)
class Observation:
    generation: int
    seq: int
    box: list[int] | None
    logit: float


class Verifier:
    """Protected selection + capacity-one latest frame. One inference owner."""

    def __init__(self):
        self.condition = threading.Condition()
        self.generation = 0
        self.initial = self.latest = None
        self.stopped = False
        self.results = deque()
        self.error = None
        self.thread = threading.Thread(target=self._run, name="tracking-verifier", daemon=True)
        self.thread.start()

    def reset(self, generation, item=None):
        with self.condition:
            self.generation = generation
            self.initial = item
            self.latest = None
            self.results.clear()
            self.condition.notify_all()

    def submit(self, generation, seq, image):
        with self.condition:
            if not self.stopped and generation == self.generation:
                self.latest = (generation, seq, image, None)
                self.condition.notify_all()

    def take_results(self):
        with self.condition:
            if self.error:
                raise RuntimeError("EdgeTAM verification failed") from self.error
            result = list(self.results)
            self.results.clear()
            return result

    def _run(self):
        active = None
        stream = None
        try:
            while True:
                with self.condition:
                    self.condition.wait_for(lambda: self.stopped or self.initial is not None or self.latest is not None)
                    if self.stopped:
                        return
                    if self.initial is not None:
                        item, self.initial = self.initial, None
                    else:
                        item, self.latest = self.latest, None
                generation, seq, image, init = item
                with models.edge_lock:
                    # A replacement may arrive while this worker waits for the GPU.
                    with self.condition:
                        if self.stopped or generation != self.generation:
                            continue
                    if generation != active:
                        if init is None:
                            continue
                        stream = models.new_edge()
                        active = generation
                    box, logit = stream.step(image, init)
                with self.condition:
                    if not self.stopped and generation == self.generation:
                        self.results.append(Observation(generation, seq, box, logit))
        except Exception as error:
            with self.condition:
                self.error = error

    def close(self):
        with self.condition:
            self.stopped = True
            self.initial = self.latest = None
            self.results.clear()
            self.condition.notify_all()
        self.thread.join()


class TrackingSession:
    def __init__(self):
        if not models.ready:
            raise RuntimeError("Tracking models are not ready")
        self.worker = Verifier()
        self.lock = threading.Lock()
        self.closed = False
        self.generation = 0
        self.state = "LOST"
        self.fast = None
        self.box = None
        self.frames = OrderedDict()
        self.history = {}
        self.absence = self.disagreement = self.found = 0
        self.search_started = None
        self.last_seq = None
        self.reference_area = self.reference_ratio = 1.0

    def close(self):
        # process() can still be finishing in asyncio.to_thread after a disconnect.
        with self.lock:
            if self.closed:
                return
            self.closed = True
            self.worker.close()
            self.frames.clear()
            self.history.clear()
            self.fast = None

    def _reference(self, box):
        self.reference_area = box[2] * box[3]
        self.reference_ratio = box[2] / box[3]

    @staticmethod
    def _clip(box, image):
        height, width = image.shape[:2]
        x, y, w, h = box
        x0 = max(0, min(width - 2, round(x)))
        y0 = max(0, min(height - 2, round(y)))
        x1 = max(x0 + 2, min(width, round(x + w)))
        y1 = max(y0 + 2, min(height, round(y + h)))
        return [x0, y0, x1 - x0, y1 - y0]

    def _replay(self, observation):
        if observation.seq not in self.frames:
            self.found = 0
            return False
        with models.fast_lock:
            candidate = models.new_fast()
            started = False
            for seq, (_, image) in self.frames.items():
                if seq == observation.seq:
                    box = self._clip(observation.box, image)
                    candidate.init(image, tuple(box))
                    started = True
                elif started:
                    ok, found = candidate.update(image)
                    if ok:
                        box = list(found)
                else:
                    continue
                self.history[seq] = box
            self.fast, self.box = candidate, box
        return True

    def _observe(self, observation, now):
        box = observation.box
        present = box is not None and observation.logit >= 0
        area = box[2] * box[3] if present else 0
        ratio = box[2] / box[3] if present else self.reference_ratio
        partial = present and (area < PARTIAL_AREA * self.reference_area or
                               max(ratio / self.reference_ratio, self.reference_ratio / ratio) > PARTIAL_RATIO)
        if self.state == "SEARCHING":
            valid = present and not partial and RECOVERY_AREA_MIN * self.reference_area <= area <= RECOVERY_AREA_MAX * self.reference_area
            self.found = self.found + 1 if valid else 0
            return "recover" if self.found >= RECOVERY_COUNT else None
        self.absence = self.absence + 1 if not present else 0
        if self.absence >= ABSENCE_COUNT:
            self.state = "SEARCHING"
            self.search_started = now
            self.absence = self.disagreement = self.found = 0
            return None
        if partial:
            self.disagreement = 0
            return None
        if present and REFERENCE_AREA_MIN * self.reference_area <= area <= REFERENCE_AREA_MAX * self.reference_area:
            self.reference_area = (1 - REFERENCE_BLEND) * self.reference_area + REFERENCE_BLEND * area
            self.reference_ratio = (1 - REFERENCE_BLEND) * self.reference_ratio + REFERENCE_BLEND * ratio
        fast_box = self.history.get(observation.seq)
        mismatch = False
        if present and fast_box is not None:
            cx, cy = fast_box[0] + fast_box[2] / 2, fast_box[1] + fast_box[3] / 2
            mismatch = not (box[0] <= cx <= box[0] + box[2] and box[1] <= cy <= box[1] + box[3])
        self.disagreement = self.disagreement + 1 if mismatch else 0
        if self.disagreement >= DISAGREEMENT_COUNT:
            self.disagreement = 0
            return "correct"
        return None

    def process(self, frame: TrackFrame) -> TrackResult:
        import cv2
        import numpy as np
        from shared.contracts import TrackResult

        start = perf_counter()
        with self.lock:
            if self.closed:
                raise RuntimeError("Tracking session is closed")
            if self.last_seq is not None and frame.seq <= self.last_seq:
                raise ValueError("Frame seq must increase")
            image = cv2.imdecode(np.frombuffer(base64.b64decode(frame.jpeg, validate=True), np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("Invalid JPEG")
            now = monotonic()
            if frame.init_box is not None:
                if not all(math.isfinite(v) for v in frame.init_box):
                    raise ValueError("Invalid initial box")
                x, y, w, h = (round(v) for v in frame.init_box)
                height, width = image.shape[:2]
                if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > width or y + h > height:
                    raise ValueError("Invalid initial box")
                self.generation += 1
                self.box = [x, y, w, h]
                self._reference(self.box)
                self.state = "TRACKING"
                self.search_started = None
                self.absence = self.disagreement = self.found = 0
                self.frames.clear()
                self.history.clear()
                with models.fast_lock:
                    self.fast = models.new_fast()
                    self.fast.init(image, tuple(self.box))
                self.worker.reset(self.generation, (self.generation, frame.seq, image, self.box))
            self.last_seq = frame.seq
            self.frames[frame.seq] = (now, image)
            while self.frames and now - next(iter(self.frames.values()))[0] > CACHE_SECONDS:
                old, _ = self.frames.popitem(last=False)
                self.history.pop(old, None)
            if self.state == "SEARCHING" and now - self.search_started > SEARCH_SECONDS:
                self.state = "LOST"
                self.generation += 1
                self.worker.reset(self.generation)
            # Current frame's fast box must exist before same-frame comparison.
            if self.state == "TRACKING":
                if frame.init_box is None:
                    with models.fast_lock:
                        ok, found = self.fast.update(image)
                    if ok:
                        self.box = list(found)
                self.history[frame.seq] = self.box
            for observation in self.worker.take_results():
                if self.state == "LOST" or observation.generation != self.generation:
                    continue
                action = self._observe(observation, now)
                if action is not None and self._replay(observation):
                    if action == "recover":
                        self.state = "TRACKING"
                        self.search_started = None
                        self.absence = self.disagreement = self.found = 0
                        self._reference(self.box)
            if self.state != "LOST" and frame.init_box is None:
                self.worker.submit(self.generation, frame.seq, image)
            return TrackResult(seq=frame.seq, state=self.state,
                               box=self.box if self.state == "TRACKING" else None,
                               ms=(perf_counter() - start) * 1000)
