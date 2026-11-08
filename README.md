# reBot_cine

摄影机械臂系统：Mac 上编排镜头，树莓派上驱动 reBot Arm B601-DM。设计文档在 `docs/`，开发规矩在 `AGENTS.md`。

## 环境

Mac：

```bash
mamba env create -f environment.yml
mamba activate cine
pip install -e ".[computer]"
```

树莓派：在 Mac 上运行 `scripts/sync.sh`，再运行 `scripts/pi_env.sh`。

## 检查

```bash
python scripts/check_model.py                     # Mac
scripts/pi_run.sh python scripts/check_model.py   # 树莓派
```

## 运行（阶段 2：树莓派仿真）

```bash
scripts/sync.sh                    # 代码同步到树莓派
scripts/pi_service.sh start sim    # 树莓派后台启动服务，端口 8000
python scripts/pi_probe.py --traj  # Mac 上连过去试：遥控三种模式、轨迹暂停继续、失能
scripts/pi_service.sh log          # 看树莓派日志
scripts/pi_service.sh stop
```
