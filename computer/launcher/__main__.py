"""Start the small Mac window with python -m computer.launcher."""
from concurrent.futures import ThreadPoolExecutor
import queue
import tkinter as tk
from tkinter import ttk
import webbrowser

from .backend import Backend, SAFE
from . import dialogs

STATE_NAMES = dict(DISCONNECTED="驱动未连接", DISABLED="未使能", HOLD="保持",
                   GRAVITY_COMP="手推", TELEOP="遥控中", MOVING_TO_START="移到起点",
                   PARKING="回零中", CALIBRATING="负载校准中", RUNNING="运行中",
                   PAUSED="暂停", FAULT="故障")


class Window:
    def __init__(self, root, backend):
        self.root, self.backend = root, backend
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.events = queue.Queue()
        self.busy = False
        self.refreshing = False
        self.closing = False
        self.initial = True
        self.kind, self.status = "checking", None
        root.title("reBot_cine 启动器")
        root.resizable(False, False)
        frame = ttk.Frame(root, padding=20)
        frame.pack(fill="both", expand=True)
        self.lines = [tk.StringVar(value=text) for text in (
            "树莓派：检查中…", "服务：检查中…", "机械臂：—")]
        for line in self.lines:
            ttk.Label(frame, textvariable=line).pack(anchor="w", pady=4)
        self.note = tk.StringVar()
        ttk.Label(frame, textvariable=self.note, wraplength=440).pack(anchor="w", pady=8)
        buttons = ttk.Frame(frame)
        buttons.pack()
        self.buttons = []
        for i, (text, command) in enumerate([
            ("启动真机", lambda: self.start("real")),
            ("启动仿真", lambda: self.start("sim")),
            ("同步代码", self.sync), ("打开网页", self.open_web),
            ("停止树莓派服务", lambda: self.work(self.backend.stop, self.done)),
        ]):
            button = ttk.Button(buttons, text=text, command=command)
            button.grid(row=i // 3, column=i % 3, padx=4, pady=5)
            self.buttons.append(button)
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(100, self.drain)
        root.after(0, self.refresh)
        root.after(2000, self.tick)

    def work(self, operation, callback):
        if self.busy or self.closing:
            return
        self.busy = True
        for button in self.buttons:
            button.state(["disabled"])
        self.note.set("正在处理…")
        self.submit(operation, callback, refreshing=False)

    def submit(self, operation, callback, *, refreshing):
        def run():
            try:
                self.events.put((refreshing, callback, operation(), None))
            except Exception as error:
                self.events.put((refreshing, callback, None, str(error)))
        self.pool.submit(run)

    def drain(self):
        try:
            refreshing, callback, value, error = self.events.get_nowait()
        except queue.Empty:
            pass
        else:
            if refreshing:
                self.refreshing = False
            else:
                self.busy = False
            if not self.closing:
                if not refreshing:
                    for button in self.buttons:
                        button.state(["!disabled"])
                    self.note.set("")
                    self.refresh()
                if error:
                    dialogs.showerror("操作失败", error, parent=self.root)
                else:
                    callback(value)
            if self.closing and not self.busy and not self.refreshing:
                self.finish_close()
                return
        self.root.after(100, self.drain)

    def tick(self):
        if not self.closing:
            self.refresh()
            self.root.after(2000, self.tick)

    def refresh(self):
        # Refreshes share the serial worker, but never claim the user-operation lock.
        if self.busy or self.refreshing or self.closing:
            return
        self.refreshing = True
        self.submit(lambda: (*self.backend.check(), self.backend.revision()),
                    self.checked, refreshing=True)

    def checked(self, result):
        self.kind, self.status, rev = result
        connected = self.kind in {"running", "stopped", "unresponsive"}
        self.lines[0].set(f"树莓派：{'已连接' if connected else '连不上'} {self.backend.host}")
        service = {"offline": "未知", "stopped": "未在运行", "unresponsive": "在运行，接口无回应"}
        self.lines[1].set("服务：" + ("仿真" if self.status["is_sim"] else "真机")
                          if self.status else "服务：" + service[self.kind])
        state = self.status["state"] if self.status else "—"
        self.lines[2].set("机械臂：" + STATE_NAMES.get(state, state))
        mismatch = self.status is not None and self.status["code_rev"] != rev
        if not self.busy:
            self.note.set("树莓派运行代码与 Mac 不一致，可同步代码并重启。" if mismatch else "")
        if not self.initial:
            return
        self.initial = False
        if self.kind == "offline":
            if dialogs.askyesno("离线编排", f"连不上树莓派 {self.backend.host}，要离线只开编排页吗？", parent=self.root):
                self.open_web()
        elif self.kind == "stopped":
            mode = self.choose_mode()
            if mode:
                self.start(mode)
        elif self.kind == "unresponsive":
            if not self.busy:
                self.note.set("服务接口无回应，拒绝启停。请检查树莓派日志。")
        elif mismatch and dialogs.askyesno("同步代码", "代码版本不一致，要同步并重启树莓派服务吗？\n须先在网页上确认故障、失能。", parent=self.root):
            self.sync()
        else:
            self.open_web()

    def choose_mode(self):
        choice = dialogs.askyesnocancel("启动模式", "启动真机？\n是：真机；否：仿真；取消：暂不启动。", parent=self.root)
        return None if choice is None else "real" if choice else "sim"

    def start(self, mode):
        if self.status and self.status["is_sim"] != (mode == "sim") and self.status["state"] not in SAFE:
            dialogs.showwarning("不能切换", "先在网页上确认故障、失能，再切换。", parent=self.root)
            return
        self.work(lambda: self.backend.start(mode), lambda _: self.open_web())

    def sync(self):
        mode = ("sim" if self.status["is_sim"] else "real") if self.status else self.choose_mode()
        if mode:
            self.work(lambda: self.backend.sync(mode), lambda _: self.open_web())

    def open_web(self):
        self.work(self.backend.open_local, lambda url: webbrowser.open(url))

    def done(self, message):
        self.note.set(message)

    def close(self):
        self.closing = True
        for button in self.buttons:
            button.state(["disabled"])
        self.note.set("正在退出，等待当前操作完成…")
        if not self.busy and not self.refreshing:
            self.finish_close()

    def finish_close(self):
        # Cleanup also runs off the Tk thread. Only the child we started is stopped.
        future = self.pool.submit(self.backend.close)
        def poll():
            if future.done():
                self.pool.shutdown(wait=False)
                self.root.destroy()
            else:
                self.root.after(100, poll)
        poll()


def main():
    root = tk.Tk()
    try:
        backend = Backend()
    except Exception as error:
        root.withdraw()
        dialogs.showerror("启动失败", str(error), parent=root)
        root.destroy()
        return
    Window(root, backend)
    root.mainloop()


if __name__ == "__main__":
    main()
