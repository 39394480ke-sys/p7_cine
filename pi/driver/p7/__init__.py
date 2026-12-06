"""P7 Cartesian SDK adapter; it does not implement the six-motor Driver ABC."""
from .client import P7Client, P7Error

__all__ = ["P7Client", "P7Error"]
