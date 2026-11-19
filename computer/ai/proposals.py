"""只提出操作和接收网页回报；不连接控制通道、不发送机械臂命令。"""
from datetime import datetime, timezone
import math
import time
from uuid import uuid4

from shared.contracts import (ArmProposal, CommandType, LocalEvent, ProposalExecution,
                              ProposalPreview)

CONFIRM = {"enable", "disable", "gravity_comp_on", "gravity_comp_off", "start", "resume", "calibrate_payload", "ack_fault", "move_to_keypose"}
TITLES = {"acquire_control": "获取控制权", "release_control": "释放控制权", "enable": "使能机械臂",
          "disable": "回零并失能", "gravity_comp_on": "开启手推", "gravity_comp_off": "关闭手推",
          "set_camera": "切换相机", "save_keypose": "保存关键姿态", "upload": "下发轨迹",
          "start": "开始播放", "pause": "暂停", "resume": "继续播放", "abort": "中止",
          "ack_fault": "确认故障", "calibrate_payload": "校准相机负载", "move_to_keypose": "前往关键姿态"}
STATES = {"enable": {"DISABLED"}, "disable": {"HOLD"}, "gravity_comp_on": {"HOLD"},
          "gravity_comp_off": {"GRAVITY_COMP"}, "set_camera": {"DISABLED", "HOLD"},
          "save_keypose": {"HOLD", "GRAVITY_COMP"}, "upload": {"HOLD"}, "start": {"HOLD"},
          "pause": {"RUNNING", "PARKING", "MOVING_TO_START", "MOVING_TO_POSE", "CALIBRATING"},
          "resume": {"PAUSED"}, "abort": {"PAUSED", "CALIBRATING"}, "ack_fault": {"FAULT"},
          "calibrate_payload": {"HOLD"}, "move_to_keypose": {"HOLD"}}
FINAL = {"executed", "failed", "cancelled", "expired"}


class Proposals:
    def __init__(self, service, chat):
        self.service, self.chat = service, chat

    def _changed(self):
        self.chat._persist()
        self.chat._broadcast("proposal_changed")
        self.chat.condition.notify_all()

    def expire(self):
        with self.chat.condition:
            changed = False
            now = datetime.now(timezone.utc)
            for p in self.chat.history.proposals:
                if p.status == "pending" and (now - p.created_at).total_seconds() >= 300:
                    p.status, p.message = "expired", "等待超过 5 分钟"
                    changed = True
            if changed:
                self._changed()

    def _find(self, identifier):
        p = next((p for p in self.chat.history.proposals if p.id == identifier), None)
        if p is None:
            raise ValueError("找不到这张操作卡片，可能已清空对话")
        return p

    def propose(self, api, kind, camera=None, keypose_name=None, project=None):
        try:
            kind = CommandType(kind)
        except ValueError:
            raise ValueError("未知操作，请使用工具列出的机械臂按钮名称")
        st = api._status()
        if kind != "acquire_control" and not st.owner:
            raise ValueError("还没有网页持有控制权，请先提出 acquire_control")
        if kind in STATES and st.state not in STATES[kind]:
            raise ValueError(f"当前状态为 {st.state}，不能{TITLES[kind]}；允许状态：{'、'.join(sorted(STATES[kind]))}")
        config = self.service.store.robot_config()
        if kind == "enable" and not st.is_sim and not config.calibrated:
            raise ValueError("配置还没标定，真机只能读数")
        if kind == "gravity_comp_on":
            cam = self.service.store.camera(st.camera.name)
            if cam.name != "none" and cam.calibrated_at is None:
                raise ValueError("当前相机还没做负载校准，不能开启手推")
        if kind in {"set_camera", "calibrate_payload"}:
            if not camera:
                raise ValueError("请指定相机名 camera")
            self.service.store.camera(camera)
            if kind == "calibrate_payload" and camera != st.camera.name:
                raise ValueError("只能校准当前挂载的相机")
        if kind == "save_keypose" and not (keypose_name and keypose_name.strip()):
            raise ValueError("请填写关键姿态名字 keypose_name")
        if kind == "move_to_keypose":
            if not (keypose_name and keypose_name.strip()):
                raise ValueError("请填写关键姿态名字 keypose_name")
            matches = [p for p in self.service.store.keyposes() if p.name == keypose_name]
            if not matches:
                raise ValueError(f"找不到关键姿态「{keypose_name}」")
            if len(matches) > 1:
                raise ValueError(f"关键姿态「{keypose_name}」重名，请先重命名")
        trajectory = None
        preview = None
        pid = None
        title = TITLES[kind]
        if kind == "upload":
            if not project:
                raise ValueError("下发需要指定工程 project")
            p = api._project(project)
            result = api._plan(p)
            if not result.ok or result.trajectory is None:
                raise ValueError("编排检查不通过：" + "；".join(i.message for i in result.issues))
            trajectory = result.trajectory
            if trajectory.camera != st.camera or trajectory.robot_config_version != st.robot_config_version:
                raise ValueError("工程相机或配置版本与主控板不一致，请先同步并检查工程")
            pid = p.id
            title = f"下发「{p.name}」并准备播放"
            preview = ProposalPreview(ok=True, duration=(len(trajectory.q)-1)*trajectory.dt, message="已检查")
        elif kind == "start":
            if not st.traj_id:
                raise ValueError("还没有上传轨迹，请先下发")
            candidates = list(self.service.planned_trajectories.values()) + list(self.chat.history.trajectories.values())
            trajectory_for_start = next((t for t in candidates if t.id == st.traj_id), None)
            if trajectory_for_start is None:
                raise ValueError("本机没有当前已上传轨迹的起点信息，请先通过下发提案重新上传，再提出开始")
            if trajectory_for_start.camera != st.camera or trajectory_for_start.robot_config_version != st.robot_config_version:
                raise ValueError("已上传轨迹的相机或配置版本已变，请重新下发")
            if config.version != st.robot_config_version:
                raise ValueError("本机配置版本与主控板不一致，请先同步")
            tr = trajectory_for_start
            moving = max(abs(a-b) for a,b in zip(st.q_cmd,tr.q[0])) > config.start_tolerance
            duration = (len(tr.q)-1)*tr.dt
            preview = ProposalPreview(message="会先低速移到起点，到达后需再次确认开始" if moving else f"开始播放，约 {duration:.1f} s",
                duration=None if moving else duration, start_q=tr.q[0], start_tolerance=config.start_tolerance)
        elif camera:
            title += f"「{camera}」"
        elif keypose_name:
            title += f"「{keypose_name}」"
        with self.chat.condition:
            tid = self.chat.current_turn_id()
            target = st.owner or self.chat.origin_client()
            if not target:
                raise ValueError("没有控制权持有者，也没有发起本轮消息的网页；请先从网页发消息再获取控制权")
            proposal = ArmProposal(id=str(uuid4()), turn_id=tid, created_at=datetime.now(timezone.utc), kind=kind,
                camera=camera, keypose_name=keypose_name, project_id=pid, title=title,
                needs_confirm=kind in CONFIRM, preview=preview, snapshot=st, target_client_id=target)
            self.chat.history.proposals.append(proposal)
            if trajectory:
                self.chat.history.trajectories[proposal.id] = trajectory
            self._changed()
            return proposal.model_dump(mode="json")

    def list(self, limit=10):
        self.expire()
        with self.chat.condition:
            return [p.model_dump(mode="json") for p in self.chat.history.proposals[-max(0,min(limit,100)):]][::-1] if limit > 0 else []

    def wait(self, identifier, timeout=120, cancel=None):
        if not math.isfinite(timeout) or timeout < 0:
            raise ValueError("等待时间必须是非负有限秒数")
        deadline = time.monotonic()+timeout
        with self.chat.condition:
            while True:
                self.expire()
                p = self._find(identifier)
                if p.status in FINAL or time.monotonic() >= deadline or self.chat.closed or (cancel and cancel.is_set()):
                    return p.model_dump(mode="json")
                self.chat.condition.wait(min(1, max(0, deadline-time.monotonic())))

    def claim(self, identifier, request):
        with self.chat.condition:
            self.expire()
            p = self._find(identifier)
            if p.target_client_id != request.client_id:
                raise ValueError("在持有控制权的页面确认")
            if p.status != "pending":
                raise ValueError("这张卡片已被领取或已经结束，不会重复执行")
            st = request.status
            reason = ""
            if st.state != p.snapshot.state: reason = "机械臂状态已变化"
            elif st.robot_config_version != p.snapshot.robot_config_version: reason = "机械臂配置版本已变化"
            elif st.camera != p.snapshot.camera: reason = "相机或版本已变化"
            elif st.owner != p.snapshot.owner: reason = "控制权已变化"
            elif p.kind == "start" and st.traj_id != p.snapshot.traj_id: reason = "已上传轨迹已变化"
            elif p.kind == "start" and p.preview and p.preview.start_q is not None:
                q, tolerance = p.preview.start_q, p.preview.start_tolerance
                if tolerance is None or ((max(abs(a-b) for a,b in zip(st.q_cmd,q)) > tolerance)
                        != (max(abs(a-b) for a,b in zip(p.snapshot.q_cmd,q)) > tolerance)):
                    reason = "保持位置已变化，请重新确认起点预览"
            if reason:
                p.status,p.message = "expired",reason
                self._changed()
                raise ValueError(reason)
            p.status,p.executor_client_id = "executing",request.client_id
            self._changed()
            return ProposalExecution(proposal=p.model_copy(deep=True), trajectory=self.chat.history.trajectories.get(p.id))

    def report(self, identifier, report):
        with self.chat.condition:
            self.expire()
            p = self._find(identifier)
            if report.client_id != p.target_client_id:
                raise ValueError("在持有控制权的页面确认")
            if p.status in FINAL:
                return p.model_copy(deep=True)
            if report.status in {"executed", "failed"}:
                if p.status != "executing" or p.executor_client_id != report.client_id:
                    raise ValueError("请先领取提案，再回报执行结果")
                if report.result is None or report.result.request_id != p.id:
                    raise ValueError("回报缺少匹配提案 id 的控制通道结果")
                if (report.status == "executed") != report.result.ok:
                    raise ValueError("执行状态和主控板结果不一致")
            elif report.status == "cancelled" and p.status != "pending":
                raise ValueError("命令已在执行，不能取消这张卡片")
            p.status,p.message,p.result = report.status,report.message,report.result
            self._changed()
            return p.model_copy(deep=True)

    def open_project(self, api, project):
        p = api._project(project)
        with self.chat.condition:
            tid = self.chat.current_turn_id()
            target = self.chat.origin_client()
            self.chat.emit(LocalEvent(kind="open_project", source="ai", turn_id=tid,
                target_client_id=target, project_id=p.id, project=p))
        return {"id":p.id,"name":p.name,"target_client_id":target}
