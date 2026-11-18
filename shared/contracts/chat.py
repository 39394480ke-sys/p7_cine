"""本地 AI 对话及轮次；位置、角度、时间仍使用项目统一单位。"""
from datetime import datetime
from typing import Literal

from pydantic import Field
from .common import Contract


class ChatSelection(Contract):
    kind: Literal["node", "edge"]
    id: str
    name: str | None = None  # MCP 取消息时从工程解析；网页只须提供 id


class ChatContext(Contract):
    page: Literal["find", "compose"]
    project_id: str | None = None
    project_name: str | None = None
    selection: list[ChatSelection] = Field(default_factory=list)


class ChatRequest(Contract):
    text: str
    context: ChatContext


class ChatMessage(Contract):
    id: str
    role: Literal["user", "assistant"]
    text: str
    created_at: datetime
    turn_id: str
    context: ChatContext | None = None


class ChatTurn(Contract):
    turn_id: str
    state: Literal["waiting", "processing", "replied", "stopped"]
    project_ids: list[str] = Field(default_factory=list)


class ChatHistory(Contract):
    messages: list[ChatMessage] = Field(default_factory=list)
    turn: ChatTurn | None = None
