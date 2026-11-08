"""Motion building blocks for the executor, one control cycle at a time.

- JointMotion: Ruckig keeps the commanded joint state (position, velocity, acceleration)
  continuous and jerk-limited. Used for point-to-point moves (move to start, parking),
  braking to a stop, and smoothing teleop velocities.
- Playback: plays an uploaded trajectory with a playback rate. Pause and resume ramp the
  rate between 1 and 0 (Smootherstep), so the arm stays exactly on the path.
"""

from __future__ import annotations

import numpy as np
from ruckig import ControlInterface, InputParameter, OutputParameter, Result, Ruckig

from shared.contracts import RobotConfig

STOP_VEL = 1e-4  # rad/s, below this a joint counts as stopped
LIMIT_MARGIN = 0.02  # rad, the teleop IK keeps this far from the joint limits
BRAKE_MARGIN = 0.05  # rad, teleop brakes to stop at least this far from a limit (> LIMIT_MARGIN)


def scaled_limits(config: RobotConfig, scale: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Trajectory limits times scale, for velocity, acceleration and jerk."""
    return (
        np.asarray(config.v_max) * scale,
        np.asarray(config.a_max) * scale,
        np.asarray(config.j_max) * scale,
    )


class JointMotion:
    """Commanded joint state driven by Ruckig."""

    def __init__(self, period: float):
        self.otg = Ruckig(6, period)
        self.inp = InputParameter(6)
        self.out = OutputParameter(6)
        self.q = np.zeros(6)
        self.dq = np.zeros(6)
        self.ddq = np.zeros(6)

    def reset(self, q, dq=None, ddq=None) -> None:
        """Take over from another source of commands (hold, playback, hand guiding)."""
        self.q = np.asarray(q, dtype=float).copy()
        self.dq = np.zeros(6) if dq is None else np.asarray(dq, dtype=float).copy()
        self.ddq = np.zeros(6) if ddq is None else np.asarray(ddq, dtype=float).copy()

    def set_limits(self, v, a, j) -> None:
        self.v_max = np.asarray(v, dtype=float)
        self.inp.max_velocity = self.v_max.tolist()
        self.inp.max_acceleration = np.asarray(a, dtype=float).tolist()
        self.inp.max_jerk = np.asarray(j, dtype=float).tolist()

    def step_to(self, q_target) -> bool:
        """One cycle towards q_target, arriving at rest. True when arrived."""
        self.inp.control_interface = ControlInterface.Position
        self.inp.target_position = np.asarray(q_target, dtype=float).tolist()
        self.inp.target_velocity = [0.0] * 6
        self.inp.target_acceleration = [0.0] * 6
        return self._step() == Result.Finished

    def step_velocity(self, dq_target) -> bool:
        """One cycle towards joint velocity dq_target. True when it is reached."""
        self.inp.control_interface = ControlInterface.Velocity
        dq = np.clip(np.asarray(dq_target, dtype=float), -self.v_max, self.v_max)
        self.inp.target_velocity = dq.tolist()
        self.inp.target_acceleration = [0.0] * 6
        return self._step() == Result.Finished

    def stopped(self) -> bool:
        return bool(np.all(np.abs(self.dq) < STOP_VEL) and np.all(np.abs(self.ddq) < 1e-3))

    def _step(self) -> Result:
        self.inp.current_position = self.q.tolist()
        self.inp.current_velocity = self.dq.tolist()
        self.inp.current_acceleration = self.ddq.tolist()
        res = self.otg.update(self.inp, self.out)
        if res not in (Result.Working, Result.Finished):
            raise RuntimeError(f"Ruckig failed: {res}")
        self.q = np.asarray(self.out.new_position)
        self.dq = np.asarray(self.out.new_velocity)
        self.ddq = np.asarray(self.out.new_acceleration)
        return res


def brake_for_limits(q, dq_target, dq_now, q_min, q_max, a_max, j_max) -> np.ndarray:
    """Zero the target velocity of joints that could not stop before their limit."""
    out = np.asarray(dq_target, dtype=float).copy()
    v = np.abs(dq_now)
    stop_dist = v**2 / (2 * a_max) + v * a_max / j_max + BRAKE_MARGIN
    out[(out > 0) & (q + stop_dist >= q_max)] = 0.0
    out[(out < 0) & (q - stop_dist <= q_min)] = 0.0
    return out


def smootherstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * x * (x * (6 * x - 15) + 10)


class Playback:
    """Plays a trajectory (N×6 samples, spacing dt) at a playback rate between 0 and 1."""

    MAX_RAMP = 20.0  # s, longest pause/resume ramp tried

    def __init__(self, q, dt: float, period: float):
        self.Q = np.asarray(q, dtype=float)
        self.dt = dt
        self.period = period
        self.duration = (len(self.Q) - 1) * dt
        self.s = 0.0  # trajectory time
        self.rate = 1.0
        self._ramp: tuple[float, float, float, float] | None = None  # r0, r1, elapsed, T
        self.history: list[np.ndarray] = []  # last commanded positions, for the limit check

    def sample(self, s) -> tuple[np.ndarray, np.ndarray]:
        """Position and path slope dq/ds at trajectory time s (arrays allowed)."""
        s = np.clip(np.asarray(s, dtype=float), 0.0, self.duration)
        x = s / self.dt
        i = np.minimum(np.floor(x).astype(int), len(self.Q) - 2) if len(self.Q) > 1 else np.zeros_like(x, int)
        if len(self.Q) == 1:
            return np.broadcast_to(self.Q[0], np.shape(s) + (6,)).copy(), np.zeros(np.shape(s) + (6,))
        frac = (x - i)[..., None]
        q0, q1 = self.Q[i], self.Q[i + 1]
        return q0 + frac * (q1 - q0), (q1 - q0) / self.dt

    def step(self) -> tuple[np.ndarray, np.ndarray, bool]:
        """Advance one control period. Returns q, dq and whether the end was reached."""
        if self._ramp is not None:
            r0, r1, t, T = self._ramp
            t += self.period
            self.rate = r0 + (r1 - r0) * float(smootherstep(t / T))
            self._ramp = None if t >= T else (r0, r1, t, T)
        self.s = min(self.s + self.rate * self.period, self.duration)
        q, slope = self.sample(self.s)
        self.history = (self.history + [q])[-3:]
        return q, slope * self.rate, self.s >= self.duration

    def ramping(self) -> bool:
        return self._ramp is not None

    def ramp_to(self, target: float, config: RobotConfig) -> float:
        """Start a pause (target 0) or resume (target 1) ramp. Returns its duration.

        The duration is at least pause_ramp, made longer until the ramp keeps every joint
        within its velocity, acceleration and jerk limits.
        """
        r0 = self.rate
        if abs(target - r0) < 1e-9:
            self._ramp = None
            return 0.0
        T = max(config.pause_ramp * abs(target - r0), self.period * 4)
        limits = [np.asarray(x) for x in (config.v_max, config.a_max, config.j_max)]
        while T < self.MAX_RAMP and not self._ramp_ok(r0, target, T, limits):
            T *= 1.25
        self._ramp = (r0, target, 0.0, T)
        return T

    def _ramp_ok(self, r0, r1, T, limits) -> bool:
        n = int(np.ceil(T / self.period)) + 3
        t = np.arange(1, n + 1) * self.period
        rate = r0 + (r1 - r0) * smootherstep(t / T)
        s = self.s + np.cumsum(rate) * self.period
        q, _ = self.sample(s)
        if self.history:
            q = np.vstack([np.array(self.history), q])
        x = q
        for limit in limits:
            x = np.diff(x, axis=0) / self.period
            if len(x) and np.any(np.abs(x) > limit * (1 + 1e-6)):
                return False
        return True
