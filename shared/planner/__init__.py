"""Shot planning on the Mac: Project → PlanResult (architecture doc, "编排算法").

Only the Mac local service imports this; the Raspberry Pi does not.
"""

from .plan import SAFETY_MARGIN, plan
from .paths import R_EFF
