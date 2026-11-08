"""8. RobotStatus: pushed by the Raspberry Pi to every connected web page, 30 times a second."""

from __future__ import annotations

from enum import StrEnum

from .common import CameraRef, Contract, Joints6, Pose
from .errors import ErrorCode


class RobotState(StrEnum):
    DISCONNECTED = "DISCONNECTED"
    DISABLED = "DISABLED"
    HOLD = "HOLD"
    GRAVITY_COMP = "GRAVITY_COMP"
    TELEOP = "TELEOP"
    MOVING_TO_START = "MOVING_TO_START"
    PARKING = "PARKING"
    CALIBRATING = "CALIBRATING"
    RUNNING = "RUNNING"
    PAUSED = "PAUSED"
    FAULT = "FAULT"


class Fault(Contract):
    code: ErrorCode
    message: str


class CalibProgress(Contract):
    done: int
    total: int


class RobotStatus(Contract):
    state: RobotState
    is_sim: bool
    q: Joints6  # measured
    q_cmd: Joints6  # commanded
    camera_pose: Pose  # from the measured joints
    owner: str | None = None  # client_id of the control owner
    traj_id: str | None = None
    traj_time: float | None = None  # trajectory time, does not advance while paused
    calib_progress: CalibProgress | None = None
    fault: Fault | None = None
    robot_config_version: int
    camera: CameraRef
