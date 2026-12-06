"""P7 SDK 1.2.8 adapter extracted from the user's verified keyboard control flow.

No SDK import or network connection on module import. The executor serialises calls.
No motorbridge, local IK, local gravity compensation or automatic error recovery.
"""
from __future__ import annotations

from importlib import import_module

from shared.contracts.p7 import P7Config, P7Pose, P7Snapshot


class P7Error(RuntimeError):
    pass


class P7Client:
    def __init__(self, config: P7Config, *, sdk=None):
        self.config = config
        self._sdk = sdk  # dependency injection for offline verification
        self._client = None
        self._owns_control = False
        self.servo_ready = False

    def _connection(self):
        if self._client is None:
            raise P7Error("P7 is not connected")
        return self._client

    @staticmethod
    def _accepted(result, operation: str):
        if result is not True:
            raise P7Error(f"P7 rejected {operation}")

    def connect(self) -> P7Snapshot:
        if self._client is None:
            self._sdk = self._sdk or import_module("arm_p7_sdk")
            self._client = self._sdk.AirbotClient(
                host=self.config.host, port=self.config.port, backend="grpc",
                rpc_retry_count=0, client_name="p7-cine-teleop",
            )
        try:
            return self.snapshot()
        except Exception:
            self.close()
            raise

    def _service_state(self):
        state = self._connection().get_service_state()
        if state is None or not state.valid or not state.service_state:
            raise P7Error("P7 service state is unavailable or stale")
        return state

    def read_pose(self) -> P7Pose:
        pose = self._connection().get_end_pose()
        if pose is None:
            raise P7Error("P7 end pose is unavailable")
        return P7Pose(position=pose.position, orientation=pose.orientation)

    def snapshot(self) -> P7Snapshot:
        state = self._service_state()
        if self.servo_ready and state.fsm_state != "SERVO_CONTROL":
            self.servo_ready = False
        joints = self._connection().get_arm_joint_state()
        if joints is None:
            raise P7Error("P7 joint feedback is unavailable")
        return P7Snapshot(
            connected=True, servo_ready=self.servo_ready,
            fsm_state=state.fsm_state, pose=self.read_pose(), q=tuple(joints.angles),
        )

    def start_servo(self) -> P7Pose:
        if not self.config.motion_enabled:
            raise P7Error("motion_enabled is false; review the config before enabling motion")
        if self.servo_ready:
            raise P7Error("Already in servo control")
        state = self._service_state()
        if state.fsm_state != "IDLE":
            raise P7Error(f"Start requires IDLE, got {state.fsm_state}; recover explicitly if needed")
        client = self._connection()
        self._accepted(client.acquire_control(preempt=False), "acquire_control")
        self._owns_control = True
        try:
            # Validate feedback before changing modes, then resample after the switch.
            self.read_pose()
            self._accepted(client.switch_controller(self._sdk.Controller.servo_control, timeout_ms=3000), "servo_control")
            self._accepted(client.set_arm_speed(list(self.config.joint_speed)), "set_arm_speed")
            pose = self.read_pose()
            self.servo_ready = True
            self.send_pose(pose)  # measured position; never a hardcoded home pose
            return pose
        except Exception:
            # A partially successful mode change must not leave the stream active.
            try:
                self.emergency_stop()
            finally:
                self.servo_ready = False
            raise

    def send_pose(self, pose: P7Pose) -> None:
        if not self.servo_ready:
            raise P7Error("Servo session is not ready; explicit re-arm required")
        pose = P7Pose.model_validate(pose)
        sdk_pose = self._sdk.CartesianPose(position=pose.position, orientation=pose.orientation)
        options = self._sdk.CartesianMoveOptions(eff=list(self.config.efforts), blocking=False)
        try:
            self._accepted(self._connection().move_end_pose(
                sdk_pose, options, timeout_ms=self.config.rpc_timeout_ms,
            ), "move_end_pose")
        except Exception:
            self.servo_ready = False
            raise

    def hold_measured(self) -> P7Pose:
        pose = self.read_pose()
        self.send_pose(pose)
        return pose

    def stop_servo(self) -> None:
        client = self._connection()
        if self._owns_control:
            try:
                self._accepted(client.switch_controller(self._sdk.Controller.idle, timeout_ms=3000), "idle")
            except Exception:
                self.emergency_stop()
                raise
            finally:
                self.servo_ready = False
            client.release_control()
            self._owns_control = False

    def emergency_stop(self) -> None:
        # Invalidate local state even if the request times out. Do not claim it succeeded.
        self.servo_ready = False
        self._accepted(self._connection().set_arm_emergency_stop(True), "emergency_stop")
        self._owns_control = False

    def recover(self) -> str:
        """Explicit reset only; does not acquire control or resume a previous target."""
        self.servo_ready = False
        state = self._service_state().fsm_state
        client = self._connection()
        if state == "EMERGENCY_STOPPED":
            self._accepted(client.set_arm_emergency_stop(False), "clear_emergency_stop")
        elif state == "UNKNOWN_ERROR":
            self._accepted(client.clear_error(), "clear_error")
        elif state != "IDLE":
            raise P7Error(f"Cannot automatically recover {state}")
        if self._owns_control:
            client.release_control()
        self._owns_control = False
        return self._service_state().fsm_state  # may still be transitional; arm checks again

    def close(self) -> None:
        if self._client is None:
            return
        client = self._client
        try:
            self.stop_servo()
        finally:
            try:
                client.close()
            finally:
                self._client = None
                self.servo_ready = self._owns_control = False
