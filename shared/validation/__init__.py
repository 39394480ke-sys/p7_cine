"""Kinematics, gravity and limit checks. Depends only on shared.contracts, Pinocchio and NumPy."""

from .arm import ROBOT_DIR, ArmModel, IKResult, pose_to_se3, se3_to_pose
from .trajectory_check import Violation, check_joint_limits, check_trajectory, check_workspace
