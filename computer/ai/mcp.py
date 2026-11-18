"""MCP 2.x 仅包装普通 Python 工具，HTTP 由 Mac 服务承载。"""
import asyncio
from functools import wraps
import re
import threading

from pydantic import ValidationError

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from .tools import AITools
from .conversation import relay_client


class ChineseMCPServer(MCPServer):
    async def call_tool(self, name, arguments, context=None):
        actor = (context.headers or {}).get("mcp-session-id") if context is not None else None
        token = relay_client.set(actor)
        try:
            return await super().call_tool(name, arguments, context)
        except ToolError as exc:
            # SDK 2.x adds an English prefix even to deliberately raised ToolError.
            cause = exc.__cause__
            if isinstance(cause, ValidationError):
                fields = "、".join(".".join(map(str, e["loc"])) for e in cause.errors())
                raise ToolError(f"参数不正确：{fields}。请按工具参数定义填写必填项和正确的数据类型") from exc
            message = re.sub(r"^Error executing tool [^:]+: ", "", str(exc))
            if not re.search(r"[\u4e00-\u9fff]", message):
                message = f"无法调用工具「{name}」，请检查工具名和参数"
            raise ToolError(message) from exc
        finally:
            relay_client.reset(token)


def create_mcp(service):
    server = ChineseMCPServer("reBot_cine", instructions=(
        "工程是一条单链，不分叉、不成环。工程、节点、目标点和关键姿态用 id 或名字指定；"
        "连线用 id 或起点名>终点名。重名请用 id。位置用米，角度用弧度，时间用秒。"
        "改动自动保存并实时显示在网页，可 Ctrl-Z 撤销。改完建议运行 plan_project。"
        "动臂只能 propose_arm_action 提案，由网页执行；needs_confirm 为真时必须等用户确认，wait_proposal 可等结果串起多步操作。"
        "中转循环：先 wait_for_message，处理消息（可调用编排工具），再 reply，然后再次 wait_for_message。"
        "同一轮的工程改动可一次撤销；用户停止后不要继续编辑，重新等待消息。"))
    api = AITools(service)

    def wrap(fn):
        @wraps(fn)
        async def invoke(*args, **kwargs):
            try:
                return await asyncio.to_thread(fn, *args, **kwargs)
            except ValueError as exc:
                raise ToolError(str(exc)) from exc
            except Exception as exc:
                raise ToolError("操作失败：本地服务无法完成该操作，请检查参数及缓存配置") from exc
        return invoke

    for name in dir(api):
        fn = getattr(api, name)
        if not name.startswith('_') and callable(fn):
            server.add_tool(wrap(fn), name=name, description=fn.__doc__)
    chat = service.conversation
    if chat is not None:
        @server.tool()
        async def wait_for_message(timeout: float = 600) -> dict:
            """中转循环第一步：等待并领取网页用户消息，timeout 单位秒，默认 600 秒。已有待处理消息立即返回，超时返回「没有新消息」。取得后调用编排工具处理，再 reply，之后再次 wait_for_message。"""
            cancel = threading.Event()
            try:
                return await asyncio.to_thread(chat.wait_for_message, timeout, cancel)
            except ValueError as exc:
                raise ToolError(str(exc)) from exc
            finally:
                cancel.set()
                with chat.condition:
                    chat.condition.notify_all()

        @server.tool()
        async def wait_proposal(id: str, timeout: float = 120) -> dict:
            """等待操作卡片终态（执行、失败、取消、过期），timeout 单位秒，超时返回当前状态；用于串起先使能、再下发、再开始。"""
            cancel = threading.Event()
            try:
                return await asyncio.to_thread(service.proposals.wait, id, timeout, cancel)
            except ValueError as exc:
                raise ToolError(str(exc)) from exc
            finally:
                cancel.set()

        @server.tool()
        async def reply(text: str) -> dict:
            """中转循环最后一步：把 text 回复到网页并结束当前轮次；没有进行中的轮次或已停止时报错。回复后再次 wait_for_message 等下一条消息。"""
            try:
                return (await asyncio.to_thread(chat.reply, text)).model_dump(mode="json")
            except ValueError as exc:
                raise ToolError(str(exc)) from exc

    return server
