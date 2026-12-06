"""First P7 handpad path: existing TeleopCmd -> base-frame SDK TCP pose.

Only cartesian/base is supported. Camera frame, target lock, trajectories and
gripper control are intentionally rejected, not mapped to the wrong coordinates.
The worker keeps only the newest input; receive() never performs robot RPCs.
"""
from __future__ import annotations

import math
import threading
import time

import numpy as np
from scipy.spatial.transform import Rotation

from pi.driver.p7 import P7Client
from shared.contracts.p7 import P7Config, P7Pose, P7Snapshot, P7TeleopStatus
from shared.contracts.teleop import TeleopCmd


class P7Teleop:
    def __init__(self, config: P7Config, *, driver=None, clock=time.monotonic):
        self.config = config
        self.driver = driver or P7Client(config)
        self.clock = clock
        self._lock = threading.RLock()  # state + robot operations, never held by receive()
        self._input_lock = threading.Lock()
        self._latest = None
        self._received = 0.0
        self._last_seq = -1
        self._state = "DISCONNECTED"
        self._detail = ""
        self._snapshot = P7Snapshot()
        self._target = self._origin = None
        self._velocity = np.zeros(6)
        self._last_tick = None
        self._armed_at = 0.0
        self._last_status = 0.0
        self._stop = threading.Event()
        self._estop_requested = threading.Event()
        self._estop_epoch = 0
        self._thread = None

    def connect(self):
        with self._lock:
            self._snapshot = self.driver.connect()
            self._state = "IDLE"
            self._detail = "Connected; no motion enabled"

    def start(self):
        self.connect()
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="p7-teleop", daemon=True)
        self._thread.start()

    def receive(self, cmd: TeleopCmd) -> bool:
        # Revalidate even constructed Python models; reject NaN and out-of-range axes.
        cmd = TeleopCmd.model_validate(cmd.model_dump())
        if cmd.mode != "cartesian" or cmd.frame != "base":
            raise ValueError("P7 phase one supports cartesian/base only")
        if len(cmd.axes) != 6 or any(not math.isfinite(x) or abs(x) > 1 for x in cmd.axes):
            raise ValueError("axes must contain six finite numbers in [-1, 1]")
        if not math.isfinite(cmd.speed_scale):
            raise ValueError("speed_scale must be finite")
        with self._input_lock:
            if cmd.seq <= self._last_seq:
                return False
            self._last_seq = cmd.seq
            self._latest = cmd.model_copy(deep=True)
            self._received = self.clock()
        return True

    def _input(self):
        with self._input_lock:
            return self._latest, self._received

    def new_input_session(self):
        """Call only after the prior owner was disconnected and motion latched stopped."""
        with self._lock:
            if self._state == "ARMED":
                raise RuntimeError("Disconnect the previous owner before replacing input")
            with self._input_lock:
                self._latest, self._received, self._last_seq = None, 0.0, -1

    def arm(self):
        with self._lock:
            if self._estop_requested.is_set():
                raise RuntimeError("Emergency stop is latched; recover explicitly")
            if self._state not in ("IDLE", "LOCKED"):
                raise RuntimeError(f"Cannot arm from {self._state}")
            cmd, received = self._input()
            if (cmd is None or self.clock() - received > self.config.input_timeout_s
                    or cmd.deadman or any(abs(x) > 1e-6 for x in cmd.axes)):
                raise RuntimeError("Send a fresh neutral input with deadman=false before arming")
            if self.driver.servo_ready:
                # A watchdog stop keeps the session; re-arm deliberately refreshes the pose.
                pose = self.driver.hold_measured()
            else:
                try:
                    pose = self.driver.start_servo()
                except Exception as exc:
                    self._state, self._detail = "FAULT", f"Arming failed: {exc}"
                    raise
            if self._estop_requested.is_set():
                self.estop()
                raise RuntimeError("Arming interrupted by emergency stop")
            self._target = self._origin = pose
            self._velocity[:] = 0
            self._armed_at = self.clock()
            self._last_tick = self._armed_at
            self._state, self._detail = "ARMED", "Hold A to move; base frame / SDK TCP"

    def disarm(self):
        with self._lock:
            self._state = "LOCKED"
            self._velocity[:] = 0
            try:
                self.driver.stop_servo()
            except Exception as exc:
                self._fault(exc)
                raise
            self._target = self._origin = None
            self._state, self._detail = "IDLE", "Servo stopped and control released"

    def request_estop(self):
        """Set immediately from a network callback, before waiting for the RPC lock."""
        with self._input_lock:
            self._estop_epoch += 1
            self._estop_requested.set()

    def estop(self):
        self.request_estop()
        with self._lock:
            self._velocity[:] = 0
            self._target = self._origin = None
            self._state, self._detail = "FAULT", "Emergency stop request pending"
            try:
                self.driver.emergency_stop()
            except Exception as exc:
                self._detail = f"Software stop NOT confirmed: {exc}"
                raise
            self._state, self._detail = "ESTOP", "Software emergency stop acknowledged"

    def recover(self):
        with self._lock:
            if self._state not in ("ESTOP", "FAULT", "IDLE"):
                raise RuntimeError("Disarm before recovery")
            self._target = self._origin = None
            self._velocity[:] = 0
            with self._input_lock:
                epoch = self._estop_epoch
            state = self.driver.recover()
            with self._input_lock:
                interrupted = self._estop_epoch != epoch
                if not interrupted:
                    self._estop_requested.clear()
            if interrupted:
                self.estop()
                raise RuntimeError("Recovery interrupted by a new emergency stop")
            self._state, self._detail = "IDLE", f"Recovery requested; SDK FSM={state}; re-arm explicitly"

    def disconnect_input(self):
        with self._lock:
            if self._state == "ARMED":
                try:
                    self._lock_motion("Input connection lost; explicit re-arm required")
                except Exception as exc:
                    self._fault(exc)
            with self._input_lock:
                self._latest = None

    def status(self) -> P7TeleopStatus:
        with self._lock:
            return P7TeleopStatus(p7_state=self._state, detail=self._detail,
                                 snapshot=self._snapshot, target=self._target)

    def _lock_motion(self, reason):
        self._state, self._detail = "LOCKED", reason
        self._velocity[:] = 0
        if self.driver.servo_ready:
            self._target = self.driver.hold_measured()

    def _fault(self, exc):
        active = self._state in ("ARMED", "LOCKED")
        self._state, self._detail = "FAULT", str(exc)
        self._velocity[:] = 0
        self._target = None
        if active:
            self._estop_requested.set()
            try:
                self.driver.emergency_stop()
            except Exception as stop_error:
                self._detail += f"; software stop NOT confirmed: {stop_error}"

    @staticmethod
    def _unit_ball(v):
        return v / max(1.0, float(np.linalg.norm(v)))

    @staticmethod
    def _slew(current, target, max_delta):
        delta = target - current
        length = float(np.linalg.norm(delta))
        return target.copy() if length <= max_delta else current + delta * max_delta / length

    def tick(self):
        """One worker cycle; callable with an injected clock/driver for offline checks."""
        with self._lock:
            now = self.clock()
            try:
                if self._estop_requested.is_set() and self._state not in ("ESTOP", "FAULT"):
                    self.estop()
                    return
                if self._state != "ARMED":
                    if now - self._last_status >= 0.5:
                        self._last_status = now
                        self._snapshot = self.driver.snapshot()
                    return
                elapsed = now - self._last_tick
                self._last_tick = now
                if elapsed <= 0:
                    return
                cmd, received = self._input()
                if elapsed > self.config.input_timeout_s:
                    self._lock_motion("Control loop overrun; explicit re-arm required")
                    return
                if cmd is None or now - received > self.config.input_timeout_s:
                    self._lock_motion("Teleop timeout; late packets cannot resume motion")
                    return
                if now - self._last_status >= 0.1:
                    self._snapshot = self.driver.snapshot()
                    self._last_status = now
                    if not self.driver.servo_ready:
                        raise RuntimeError(f"Servo session lost: {self._snapshot.fsm_state}")
                if not cmd.deadman or received <= self._armed_at:
                    desired = np.zeros(6)
                else:
                    axes = np.asarray(cmd.axes, dtype=float)
                    desired = np.concatenate((self._unit_ball(axes[:3]) * self.config.linear_speed,
                                              self._unit_ball(axes[3:]) * self.config.angular_speed))
                    desired *= cmd.speed_scale
                # Do not integrate a delayed wall-time gap into a large movement.
                dt = min(elapsed, 2.0 / self.config.control_hz)
                self._velocity[:3] = self._slew(self._velocity[:3], desired[:3], self.config.linear_acceleration * dt)
                self._velocity[3:] = self._slew(self._velocity[3:], desired[3:], self.config.angular_acceleration * dt)
                if np.linalg.norm(self._velocity) < 1e-10:
                    return  # no stream of identical idle targets
                measured = self.driver.read_pose()
                pos = np.asarray(self._target.position) + self._velocity[:3] * dt
                rot = Rotation.from_rotvec(self._velocity[3:] * dt) * Rotation.from_quat(self._target.orientation)
                current_rot = Rotation.from_quat(measured.orientation)
                if (np.linalg.norm(pos - measured.position) > self.config.max_position_lead
                        or (rot * current_rot.inv()).magnitude() > self.config.max_rotation_lead):
                    self._lock_motion("Tracking lead exceeded; re-sync before continuing")
                    return
                origin_rot = Rotation.from_quat(self._origin.orientation)
                if (np.linalg.norm(pos - self._origin.position) > self.config.session_translation_limit
                        or (rot * origin_rot.inv()).magnitude() > self.config.session_rotation_limit):
                    self._lock_motion("Session travel limit reached; inspect and re-arm")
                    return
                target = P7Pose(position=tuple(pos), orientation=tuple(rot.as_quat()))
                if self._estop_requested.is_set():
                    self.estop()
                    return
                self.driver.send_pose(target)
                self._target = target
            except Exception as exc:
                self._fault(exc)

    def _run(self):
        period = 1.0 / self.config.control_hz
        while not self._stop.is_set():
            before = self.clock()
            self.tick()
            self._stop.wait(max(0.0, period - (self.clock() - before)))

    def close(self):
        self._stop.set()
        if self._thread is not None:
            self._thread.join()  # do not close the SDK while a worker RPC still owns it
        with self._lock:
            try:
                self.driver.close()
            finally:
                self._state = "DISCONNECTED"
                self._snapshot = P7Snapshot()
