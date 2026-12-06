"""P7 phase-one contracts. Separate from the existing six-joint robot protocol.

Units: metres, radians, seconds. Pose quaternion order is xyzw, matching P7 SDK.
These types are deliberately not substituted for JointState / RobotStatus.
"""
from __future__ import annotations

import math
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Finite = Annotated[float, Field(allow_inf_nan=False)]
Vec3 = tuple[Finite, Finite, Finite]
Quat = tuple[Finite, Finite, Finite, Finite]
Joints7 = tuple[Finite, Finite, Finite, Finite, Finite, Finite, Finite]


class P7Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class P7Pose(P7Model):
    position: Vec3
    orientation: Quat

    @model_validator(mode="after")
    def normalise_quaternion(self):
        norm = math.sqrt(sum(x * x for x in self.orientation))
        if norm < 1e-9:
            raise ValueError("Quaternion must be nonzero")
        object.__setattr__(self, "orientation", tuple(x / norm for x in self.orientation))
        return self


class P7Config(P7Model):
    host: str = "192.168.25.201"
    port: int = Field(default=50071, ge=1, le=65535)
    # Explicit opt-in for the NEW handpad path, not a claim of hardware calibration.
    motion_enabled: bool = False
    control_hz: Finite = Field(default=50.0, ge=10.0, le=100.0)
    input_timeout_s: Finite = Field(default=0.15, gt=0.0, le=1.0)
    rpc_timeout_ms: int = Field(default=200, ge=50, le=3000)
    joint_speed: Joints7 = (0.3,) * 7
    efforts: Joints7 = (8.0,) * 7  # SDK current/effort thresholds, NOT gravity torques
    linear_speed: Finite = Field(default=0.02, gt=0.0, le=0.1)
    angular_speed: Finite = Field(default=0.15, gt=0.0, le=0.5)
    linear_acceleration: Finite = Field(default=0.1, gt=0.0)
    angular_acceleration: Finite = Field(default=0.5, gt=0.0)
    max_position_lead: Finite = Field(default=0.01, gt=0.0)
    max_rotation_lead: Finite = Field(default=0.1, gt=0.0)
    session_translation_limit: Finite = Field(default=0.05, gt=0.0)
    session_rotation_limit: Finite = Field(default=0.35, gt=0.0)

    @model_validator(mode="after")
    def limits(self):
        if not self.host.strip():
            raise ValueError("host is empty")
        if any(v <= 0 for v in (*self.joint_speed, *self.efforts)):
            raise ValueError("Joint speed and effort thresholds must be positive")
        if self.input_timeout_s < 2.0 / self.control_hz:
            raise ValueError("input_timeout_s must cover at least two control cycles")
        return self


class P7Snapshot(P7Model):
    connected: bool = False
    servo_ready: bool = False
    fsm_state: str = "DISCONNECTED"
    pose: P7Pose | None = None
    q: Joints7 | None = None


class P7TeleopStatus(P7Model):
    p7_state: Literal["DISCONNECTED", "IDLE", "ARMED", "LOCKED", "ESTOP", "FAULT"]
    detail: str = ""
    snapshot: P7Snapshot
    target: P7Pose | None = None


class P7Action(P7Model):
    action: Literal["arm", "disarm", "estop", "recover"]
