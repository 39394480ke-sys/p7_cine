"""2. CameraProfile: one entry in the camera library on the Raspberry Pi."""

from __future__ import annotations

from datetime import datetime

from .common import Contract, Pose, Vec3

# Built-in profile: bracket fitted, no camera. Mass 0, counts as calibrated, cannot be deleted.
NO_CAMERA = "none"


class CameraProfile(Contract):
    name: str
    version: int
    tool0_to_camera: Pose  # optical centre relative to tool0 (the Ø7 hole on the mounting plate)
    mass: float  # kg, camera + accessories, written by payload calibration
    com: Vec3  # centre of mass relative to tool0, metres, written by payload calibration
    calibrated_at: datetime | None = None  # empty: gravity compensation is not allowed
    mass_measured: float | None = None  # kitchen-scale weight, only compared with calibration
    hfov_deg: float | None = None
    note: str = ""

    def is_calibrated(self) -> bool:
        return self.name == NO_CAMERA or self.calibrated_at is not None
