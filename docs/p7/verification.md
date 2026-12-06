# 离线验证记录

日期：2026-12-06（Asia/Shanghai）。环境：Windows、Python 3.12.14、官方 arm-p7-sdk 1.2.8、Pydantic 2.14.3、SciPy 1.18.1、FastAPI 0.162.2。

没有连接机械臂。测试使用真实 SDK 的 CartesianPose、CartesianMoveOptions 和接口签名，但替换了网络连接。模拟连接立即跟随目标，不是机器人动力学仿真，不能证明真实停止距离、碰撞安全、动作平滑度或实时性能。

## Python 与服务验证

以下 23 组检查通过：

1. contract validation: seven joints, finite values, valid quaternion
2. connection is read-only; arming requires fresh neutral input
3. motion_enabled=false blocks acquisition and motion
4. arming uses measured pose, SDK types and non-preemptive lease
5. latest input wins; duplicate/out-of-order sequences discarded
6. invalid input and unsupported modes rejected
7. neutral input does not stream duplicate targets
8. deadman release ramps commanded velocity to zero
9. watchdog latches stop; late input cannot resume; neutral re-arm works
10. disconnect latches stop and new session resets sequence
11. session travel bound locks motion
12. tracking lead bound locks motion
13. rejected SDK send latches fault and requests software stop
14. failed disconnect hold escalates to reported fault
15. read-only telemetry failure does not stop another controller
16. estop recovery uses reset, never automatically resumes old target
17. UNKNOWN_ERROR recovery uses clear_error
18. new emergency stop during recovery is not lost
19. failed emergency stop is not reported as success
20. loss of servo mode is detected without automatic reacquisition
21. shutdown stops servo, releases lease, closes SDK
22. HTTP/WebSocket loop: status, arm, exclusive owner, disconnect, origin check
23. P7 import path avoids motorbridge / MuJoCo / mink

## 网页脚本验证

Node.js 语法检查通过。用模拟 DOM、WebSocket 和 Gamepad 对象检查了死区、轴方向、倍率、按住 A 才运动、准备前归中判断、B 键急停边沿、拔手柄断开、失焦断开。没有在实体手柄或真实浏览器上完成验收。

## 来源核对

官方 wheel 下载并安装成功。SHA-256 记录于 README。用户原始 Python 文件和 quickstart.md 均逐字节保留，校验和与上传版本一致。见 source_manifest.json。

## 待完成

实体 P7 / Linux 主控板 / 实体手柄联调、相机安装后 TCP 与负载确认、停止距离及抖动验收、旧摄影界面七轴迁移。此记录不代表这些项目已通过。

补充：pyproject.toml 的 editable 构建与安装检查通过；网页脚本语法检查通过。
