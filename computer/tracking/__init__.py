"""One ViT instance per WebSocket. No robot state or motion commands."""
import base64
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np

from shared.contracts import TrackFrame, TrackResult

MODEL = Path(__file__).parent / "models" / "object_tracking_vittrack_2023sep.onnx"


class TrackingSession:
    def __init__(self):
        self.tracker = None

    def process(self, frame: TrackFrame) -> TrackResult:
        start = perf_counter()
        image = cv2.imdecode(np.frombuffer(base64.b64decode(frame.jpeg, validate=True), np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Invalid JPEG")
        box, score = None, 0.0
        if frame.init_box is not None:
            x, y, w, h = (int(round(v)) for v in frame.init_box)
            height, width = image.shape[:2]
            if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > width or y + h > height:
                raise ValueError("Invalid initial box")
            params = cv2.TrackerVit_Params()
            params.net = str(MODEL)
            self.tracker = cv2.TrackerVit_create(params)
            self.tracker.init(image, (x, y, w, h))
            box, score = (x, y, w, h), 1.0
        elif self.tracker is not None:
            ok, found = self.tracker.update(image)
            score = float(self.tracker.getTrackingScore())
            if ok:
                box = found
        return TrackResult(seq=frame.seq, box=box, score=score, ms=(perf_counter() - start) * 1000)
