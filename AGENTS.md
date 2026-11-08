# reBot_cine 开发约定（给 AI 和人看）

开工前先读 `docs/摄影机械臂模块与数据约定.md`。三份设计文档的原件在用户的 Obsidian 里，`docs/` 里是拷贝；设计改动先改原件，再拷进来。

## 规矩


1. **数据约定只有一份。** 模块之间传的所有数据，都定义在 `shared/contracts/` 里（Python 的 pydantic 模型）。网页前端的类型由它自动生成，不手写。
2. **模块之间只通过约定交流。** 一个模块不能 import 另一个模块的内部代码，只能收发 `shared/contracts/` 里定义的数据。允许的依赖关系见第二节的表，表外的引用一律不允许。
3. **改约定要一次改完。** 改了 `shared/contracts/` 里的任何字段，同一次改动里必须把所有用到它的模块一起改好，并更新本文。
4. **不加本文没有的东西。** 新的数据类型、字段、模块、配置项，先提出来，确认后再加。本文没写清楚的行为，也先提问，不要自行假设。
5. **单位统一。** 文件、消息和计算一律用米、弧度、秒。界面可以显示毫米和度，换算只在网页界面里做。
6. **优先复用成熟库。** 系统架构文档里列了每项功能用哪个库。不要自己重写这些库已经做好的算法。
7. **不写测试套件。** 用户在真机上实测，发现问题再修。
8. **每台机器只跑自己那部分。** Mac 只运行 `computer/`，树莓派只运行 `pi/`（包括仿真）。`computer/` 不得 import `pi/` 的任何代码，反之亦然。
9. **只在 Mac 上改代码。** 改完用 `scripts/` 里的同步脚本（rsync `--delete`）单向覆盖到树莓派，让树莓派上的代码和 Mac 完全一致。同步时排除 `data/`、`.git/`、`node_modules/`、`__pycache__/`，绝不覆盖树莓派上的 `data/pi/`。
10. **不引用项目外的代码。** 不 import、不用相对路径读取 Rebot 文件夹或其他项目里的任何文件。需要的东西已经拷贝或移植进本项目。
11. **未标定不上真机。** 机械臂配置里的限位、速度、加速度还是待实测值时，只允许 `--driver sim`。
12. **SSH 只用来看和启停，不用来改。** SSH 到树莓派只做这些事：配置环境、启动和停止服务、查看 CAN 和串口状态、读取运行日志。**严禁通过 SSH 修改树莓派上的任何源码文件**，调试时发现问题，也回到 Mac 上改，再同步过去。树莓派上也不临时 `pip install`：缺包就改 `pyproject.toml`，同步后重新安装。需要 sudo 的操作，整理成命令交给用户执行。

## 当前阶段

一步一步开发，每个阶段由用户验收通过后才进入下一阶段。**只做当前阶段的内容，不提前写后面阶段的代码。**

- 已完成：阶段 0（准备）、阶段 1（骨架、数据格式、运动学）、阶段 2（树莓派仿真闭环）、阶段 3（最小网页 + 三维预览 + 遥控）
- 下一个：阶段 4，等用户说开始再做

## 两台机器

| 机器 | 地址 | 环境 |
| --- | --- | --- |
| Mac | 本机，代码在 `/Users/ke/dev/reBot_cine` | mamba 环境 `cine`，装 `.[computer]` |
| 树莓派 4B | `bensonpi@192.168.1.101`（网线），代码在 `~/reBot_cine` | Miniforge 在 `~/miniforge3`，环境 `cine`，装 `.[pi]` |

树莓派地址写在两处：脚本从 `scripts/pi.env` 读；网页从 `data/computer/settings.json` 读（本地服务第一次启动时自动生成）。

## 常用命令

```bash
mamba activate cine
python scripts/check_model.py      # 基准点、逆解、重力力矩自检
scripts/sync.sh                    # 把代码同步到树莓派（rsync --delete，不碰 data/）
scripts/pi_env.sh                  # 在树莓派上建好或更新 cine 环境（下载经 Mac 的代理）
scripts/pi_run.sh python scripts/check_model.py   # 在树莓派上运行一条命令
scripts/pi_service.sh start sim   # 在树莓派后台启动服务（stop / status / log）
python scripts/pi_probe.py --traj # 从 Mac 连树莓派：遥控、轨迹、暂停继续、失能

# 网页控制台（阶段 3）
cd computer/web && npm install && npm run build && cd ../..   # 第一次，或改了网页代码后
python -m computer.service         # Mac 本地服务，打开 http://localhost:8001（Ctrl-C 停止）
python scripts/gen_types.py        # 改了 shared/contracts 后重新生成网页类型
cd computer/web && npm run dev     # 开发时热更新，http://localhost:5173
```

网页代码结构：`src/theme/tokens.css` 是全部设计变量；`src/Layout.tsx` 拼装各块界面（`src/ui/`）；连接、按钮能不能点、摇杆换算和手柄这些逻辑在 `src/logic/`，不写在界面组件里。`src/contracts.ts` 是生成的，不手改。
