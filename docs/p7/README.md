# P7 第一阶段：SDK 封装与手柄遥控

本提交把用户已验证的 P7 键盘控制流程拆成 SDK 适配器与遥操作执行器，并提供独立验证服务、标准手柄网页。P7 路径不安装、不导入 motorbridge，不发送 Damiao 电机指令。

**范围：基座坐标系下的 P7 SDK 末端 TCP 遥控。不是原摄影界面完整的七轴迁移。** 新服务使用 `/p7/ws` 和 `/p7/status`，不把七轴状态假装成原来的六轴 `RobotStatus`。现有摄影界面仍连旧接口，不能直接用新服务替换它。

基于仓库 `39394480ke-sys/p7_cine` 提交 `a20f2806424c52065fd25911fb4e33b96f8d6b85`。

## 文件与调用关系

| 文件 | 内容 |
|---|---|
| `pi/driver/p7/client.py` | SDK 连接、七轴反馈、控制权、伺服位姿、急停和显式恢复 |
| `pi/executor/p7_teleop.py` | 复用 `TeleopCmd`；最新输入优先、速度积分、输入超时与锁定 |
| `shared/contracts/p7.py` | P7 专用配置、位姿、七轴快照、状态和动作模型 |
| `pi/service/p7.py` | 独立 FastAPI 验证入口，单一控制连接 |
| `examples/p7/gamepad.html` | 标准映射手柄页面；基座模式方向沿用原项目 |
| `config/p7.example.json` | 新路径的初始参数；默认禁止运动 |
| `examples/p7/reference/` | 用户已有源码与历史操作记录 |
| `pi/executor/__init__.py` | 延迟导入旧执行器，避免 P7 导入六轴运动学栈 |
| `pyproject.toml` | 新增 `p7` 依赖组，锁定官方 SDK 下载文件及 SHA-256 |

```text
浏览器标准手柄 → TeleopCmd → P7Teleop → P7Client → 官方 SDK → P7 控制服务
```

## 安装

官方 SDK 下载页：
https://docs.discover-robotics.com/document/airbot-p7/changelog.html#20260910

2026-12-06 核对的下载文件版本为 1.2.8。安装在运行 P7 服务、能访问机械臂网口的 Linux 主控板上。推荐沿用仓库的 Python 3.12；这个项目本身要求 `>=3.12,<3.13`。先在开发机合入补丁，再按照项目现有同步流程同步源码。

在仓库根目录、目标 Python 环境中：

```bash
python -m pip install -e ".[p7]"
python -c "import arm_p7_sdk; print(arm_p7_sdk.__version__)"
```

该依赖组不要求安装 `.[pi]`。后者属于旧路径，会安装 motorbridge 等依赖。
`pyproject.toml` 中使用官方 wheel URL 和哈希，故 SDK 不必复制进 GitHub 仓库。

官方 wheel：
```text
https://docs.discover-robotics.com/document/assets/airbot-p7/1.2.8/arm_p7_sdk-1.2.8-py3-none-any.whl
SHA256: 4fb7a1b988bb3e752b6e1f3bb5d15713d94281899a14beec6e9e5e79f373c40f
```

核对过官方 wheel 中的 `client.py`、`models.py`、`_backends/grpc_route.py`，与用户压缩包中的三个文件逐字节一致。没有据此推断全部 SDK 文件或机械臂固件一致。

## 保留原来的已验证基线

`examples/p7/reference/airbot_keyboard_pose_estop.py` 与用户上传版本逐字节一致，没有改写。它依赖 Linux/Unix 的 `termios`，不能直接在原生 Windows 运行。

```bash
python examples/p7/reference/airbot_keyboard_pose_estop.py
```

原 `quickstart.md` 原样保存为 `examples/p7/reference/quickstart.md`，校验和与上传版本一致；正文、历史绝对路径、网卡名和原有笔误均保留，**它是历史验证记录，不是新入口的启动指南**。它引用的另外四个辅助脚本也一并保留，但用户只确认上述两个文件已验证。校验和与来源见 `source_manifest.json`。

## 启动新的 P7 验证服务

先把示例复制到运行时数据目录，保留默认 `motion_enabled: false`：

```bash
mkdir -p data/pi
cp config/p7.example.json data/pi/p7.json
python -m pi.service.p7 --config data/pi/p7.json --host 0.0.0.0 --port 8007
```

确认 `host` 是 P7 的地址，`port` 是其 SDK 服务端口。服务启动只注册 SDK 客户端并读状态，不获取运动控制权、不自动使能。`0.0.0.0` 用于同一受信局域网内的验证；默认不传该选项时只监听本机。

运行时配置不是手眼标定文件。`motion_enabled` 只表示操作者允许测试这条新增遥控路径，不等价于关节限位/负载/手眼已经标定。首次读数正常后停止此只读服务，审阅参数，把运行时文件的 `motion_enabled` 改成 `true`，再启动；不要将现场配置和 `data/pi/` 提交到 Git。

## 打开手柄页面

在连接手柄的电脑上，从仓库根目录启动静态页面（不安装 Python 运动依赖）：

```bash
python -m http.server 8088 --bind 127.0.0.1 --directory examples/p7
```

打开 `http://127.0.0.1:8088/gamepad.html`，在页面输入 `ws://主控板IP:8007/p7/ws`。如果服务也运行在这台电脑上，可保留 `ws://127.0.0.1:8007/p7/ws`。使用 localhost 页面是为了满足浏览器 Gamepad API 的安全上下文要求。

服务默认接受 `http://127.0.0.1:8088` 与 `http://localhost:8088` 两个浏览器 Origin。改变静态页面端口时，用服务端 `--origin` 显式添加新 Origin。此验证入口没有账号系统，不用于公开互联网部署。

1. 标准映射手柄（Xbox 或兼容模式）插上电脑，按一下按钮让浏览器识别。
2. 点击“连接”，检查七个关节角与末端位姿。
3. **松开 A 并将摇杆、扳机、肩键全部归零**，点击“准备遥控”。只有此时才获取 P7 控制权并进入伺服。
4. 默认页面速度倍率 20%。按住 A 后拨动摇杆；松开 A，软件将指令速度减至零。
5. B、空格或页面按钮发送软件急停。恢复时先点击“恢复状态”，再归中并重新“准备遥控”。
6. 正常结束点击“结束遥控”，确认 IDLE 后再结束服务。

| 输入 | 基座模式动作 |
|---|---|
| RT − LT | 基座 X 平移 |
| 左摇杆 | 基座 Y、Z 平移 |
| 右摇杆 | 绕基座 Y、Z 旋转 |
| RB − LB | 绕基座 X 旋转 |
| A | 按住才允许输入运动 |
| B / 空格 | 软件急停 |

初始平移上限 0.02 m/s、旋转上限 0.15 rad/s，叠加页面倍率；每次准备遥控的行程限制为 0.05 m / 0.35 rad。达到限制后进入 LOCKED，需检查姿态再归中、重新准备。参数是新代码的起始配置，尚未得到 P7 实机验收。

## 已实现的行为与限制

- SDK `eff` 沿用用户脚本的七个 8.0，是 SDK 的 effort/current 阈值，不当作重力补偿力矩。
- 不自动归零、不自动抢占别人控制权、不自动清错误、不操作夹爪。
- 输入采用已有 `TeleopCmd` 格式；只接收 `cartesian/base`。`joint`、`camera`、`target_lock` 明确拒绝。
- 线速度和角速度分别进行向量幅值限幅、加速度限制，再以四元数积分姿态。这里没有宣称实现原执行器的 jerk 受限停止或摄影级轨迹平滑。
- 常规松手逐步减速；超时、连接丢失或目标跟随偏差过大时，锁定输入并尝试把目标同步到实测位姿。迟到的包不能自动解除锁定。
- 验证网页在失焦、隐藏或检测到手柄拔出时主动断开控制连接，回来后需重新连接、准备遥控。
- 软件异常时停止发送新运动目标；有运动会话时请求软件急停。停止请求失败会明确报告，不能保证物理停止。软件急停不能替代物理急停，且正在执行的 SDK RPC 会影响软件响应时间。
- 界面显示的是 SDK TCP，**不是相机光心**。本阶段没有 P7 URDF 碰撞检查、现场障碍物检测或关节级规划；局部行程限制不等同于碰撞安全保证。
- Windows 下完成的是离线软件验证；没有连接 P7、主控板或实体手柄测试。

## 后续接回原摄影界面

原项目 `RobotStatus`、`JointState`、轨迹、模型和部分界面仍是六轴。本提交不修改这些既有约定，所以无需把本次新状态模型生成进旧前端。

下一阶段需统一修改 Python contracts 和生成的前端类型，接入 P7 七关节状态、TCP/相机坐标变换、控制状态和功能可用性；替换模型后再逐项验收目标锁定、关键姿态和轨迹。不要将 `make_driver("real")` 直接改为返回本适配器：旧执行器要求关节位置/速度/重力力矩指令，本适配器是 P7 服务级笛卡尔控制。

手眼问题另见 `calibration.md`；本提交软件验证情况见 `verification.md`。
