"""Collision checking for planning (stage 6): which parts are checked against which, and how far
apart they must stay (data doc, section 五, "碰撞检查"). The one place for this list; the
planner (shared/planner) will import it. Teleop on the Raspberry Pi does no collision checking.

Parts are MuJoCo bodies. Their collision shapes are the hand-placed boxes of class
"collision_box" in shared/robot/mjcf (plus the wrist rest pad on link5); TABLE is a horizontal
plane; its height is decided in stage 6 (for example workspace.z_min).
"""

COLLISION_MIN_DISTANCE = 0.01  # m, the general safety distance
TOUCH = 0.0  # m, parts that already touch at the parking pose: may touch, never press in

BOX_CLASS = "collision_box"  # MJCF class of the collision boxes
EXTRA_GEOMS = ("wrist_rest_pad",)  # other collision shapes that belong to the checked parts
TABLE = "table"

# (part, the parts it is checked against, safety distance)
PAIRS: list[tuple[str, tuple[str, ...], float]] = [
    ("link6", ("base_link", "link1", "link2", "link3", "link4"), COLLISION_MIN_DISTANCE),  # camera bracket
    ("link5", ("base_link", "link1", "link3"), COLLISION_MIN_DISTANCE),  # wrist, with the rest pad
    ("link5", ("link2",), TOUCH),
    ("link4", ("base_link",), COLLISION_MIN_DISTANCE),
    ("link4", ("link1", "link2"), TOUCH),
    ("link3", ("base_link",), COLLISION_MIN_DISTANCE),
    ("link3", ("link1",), TOUCH),
    (TABLE, ("link3", "link4", "link5", "link6"), COLLISION_MIN_DISTANCE),
]
