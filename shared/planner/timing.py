"""The auto time curve of one move (architecture doc, "编排算法" step 5).

A move runs from one stop node to the next. s(t) is planned once over the whole move's
pseudo-arclength [0, S]: it passes each node's arclength at that node's arrival time, starts
and ends at rest, and is a quintic in every interval with the speed at a pass-through node
from the PCHIP rule and the acceleration there 0. So speed and acceleration are continuous at
every node. With one interval it is exactly the quintic smootherstep.

All speeds come from arclength / duration, so scaling every duration by k gives
s_k(t) = s(t / k): speed, acceleration and jerk scale by 1/k, 1/k², 1/k³.
"""

from __future__ import annotations

import numpy as np

MONOTONE_SHRINK = 0.9  # node speeds are shrunk by this until s(t) never goes back
MONOTONE_GRID = 64  # checks per interval


def _basis(tau: np.ndarray):
    """Quintic Hermite basis with zero end accelerations: p0, h·v0, h·v1, p1 and their τ-derivatives."""
    t2, t3, t4, t5 = tau**2, tau**3, tau**4, tau**5
    h = np.stack([1 - 10 * t3 + 15 * t4 - 6 * t5, tau - 6 * t3 + 8 * t4 - 3 * t5,
                  -4 * t3 + 7 * t4 - 3 * t5, 10 * t3 - 15 * t4 + 6 * t5])
    d = np.stack([-30 * t2 + 60 * t3 - 30 * t4, 1 - 18 * t2 + 32 * t3 - 15 * t4,
                  -12 * t2 + 28 * t3 - 15 * t4, 30 * t2 - 60 * t3 + 30 * t4])
    return h, d


def _pchip_speed(h1: float, h2: float, d1: float, d2: float) -> float:
    """Fritsch–Butland weighted harmonic mean of the two side speeds (both positive)."""
    w1, w2 = 2 * h2 + h1, h2 + 2 * h1
    return (w1 + w2) / (w1 / d1 + w2 / d2)


class TimeLaw:
    def __init__(self, node_s, durations):
        """node_s: arclength of each node in the move (0 … S); durations: one per interval."""
        self.S = np.asarray(node_s, dtype=float)
        self.h = np.asarray(durations, dtype=float)
        self.T = np.concatenate([[0.0], np.cumsum(self.h)])
        d = np.diff(self.S) / self.h  # average speed of each interval
        v = np.zeros(len(self.S))
        for i in range(1, len(self.S) - 1):
            v[i] = _pchip_speed(self.h[i - 1], self.h[i], d[i - 1], d[i])
        self.v = v
        self._make_monotone()

    def _make_monotone(self) -> None:
        tau = np.linspace(0, 1, MONOTONE_GRID)
        _, db = _basis(tau)
        for _ in range(200):
            bad = False
            for i in range(len(self.h)):
                c = np.array([self.S[i], self.h[i] * self.v[i], self.h[i] * self.v[i + 1], self.S[i + 1]])
                if (c @ db).min() < -1e-12:
                    bad = True
                    if i > 0:
                        self.v[i] *= MONOTONE_SHRINK
                    if i + 1 < len(self.S) - 1:
                        self.v[i + 1] *= MONOTONE_SHRINK
            if not bad:
                return

    def __call__(self, t) -> tuple[np.ndarray, np.ndarray]:
        """s(t) and ds/dt at times t (clipped to the move)."""
        t = np.clip(np.asarray(t, dtype=float), 0.0, self.T[-1])
        i = np.clip(np.searchsorted(self.T, t, side="right") - 1, 0, len(self.h) - 1)
        h = self.h[i]
        tau = (t - self.T[i]) / h
        b, db = _basis(tau)
        c = np.stack([self.S[i], h * self.v[i], h * self.v[i + 1], self.S[i + 1]])
        return (b * c).sum(0), (db * c).sum(0) / h
