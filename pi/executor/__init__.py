"""Executor entry points. Load the legacy six-joint stack only when requested.

This preserves `from pi.executor import Executor, Rejected` while allowing
`pi.executor.p7_teleop` without installing MuJoCo/mink/Pinocchio/motorbridge.
"""
from __future__ import annotations

__all__ = ["Executor", "Rejected"]


def __getattr__(name):
    if name in __all__:
        from .executor import Executor, Rejected
        globals().update(Executor=Executor, Rejected=Rejected)
        return globals()[name]
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
