"""Mac 本地工程和缓存变更通知。"""
from typing import Literal

from .common import Contract
from .chat import ChatHistory
from .project import Project


class LocalEvent(Contract):
    kind: Literal["project_saved", "project_deleted", "cache_changed", "chat_message", "turn_changed", "chat_cleared"]
    project_id: str | None = None
    project: Project | None = None
    source: str
    turn_id: str | None = None
    chat: ChatHistory | None = None
