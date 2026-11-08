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
