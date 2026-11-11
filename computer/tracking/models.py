"""Process-wide weights, loaded once off the service event loop."""
from __future__ import annotations

import logging
import threading



log = logging.getLogger(__name__)


class Models:
    def __init__(self):
        self._ready = threading.Event()
        self._start_lock = threading.Lock()
        # OpenCV Net and EdgeTAM's model-side caches are mutable.
        self.fast_lock = threading.Lock()
        self.edge_lock = threading.Lock()
        self.thread = None
        self.nets = None
        self.predictor = None

    @property
    def ready(self):
        return self._ready.is_set()

    def start(self):
        with self._start_lock:
            if self.thread is None:
                self.thread = threading.Thread(target=self._load, name="tracking-models", daemon=True)
                self.thread.start()

    def _load(self):
        try:
            from .fetch_models import MODELS, verify_models
            import cv2
            import numpy as np
            import torch
            from .edge import EdgeStream, load_predictor

            verify_models()
            if not torch.backends.mps.is_available():
                raise RuntimeError("Tracking requires an available Apple MPS device")
            torch.set_num_threads(1)
            self.nets = tuple(cv2.dnn.readNetFromONNX(str(MODELS / name)) for name in (
                "dasiamrpn_model.onnx", "dasiamrpn_kernel_cls1.onnx", "dasiamrpn_kernel_r1.onnx",
            ))
            for net in self.nets:
                net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
                net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
            self.predictor = load_predictor(MODELS / "edgetam.pt")
            # Warm both initialization and propagation before publishing ready.
            image = np.zeros((360, 640, 3), dtype=np.uint8)
            fast = cv2.TrackerDaSiamRPN_create(*self.nets)
            fast.init(image, (240, 120, 120, 120))
            fast.update(image)
            edge = EdgeStream(self.predictor)
            edge.step(image, [240, 120, 120, 120])
            edge.step(image)
            self._ready.set()
            log.info("DaSiamRPN and EdgeTAM ready (CPU + MPS)")
        except Exception:
            log.exception("Tracking models failed to load; ready remains false")

    def new_fast(self):
        import cv2
        if not self.ready:
            raise RuntimeError("Tracking models are not ready")
        return cv2.TrackerDaSiamRPN_create(*self.nets)

    def new_edge(self):
        from .edge import EdgeStream
        if not self.ready:
            raise RuntimeError("Tracking models are not ready")
        return EdgeStream(self.predictor)


models = Models()
