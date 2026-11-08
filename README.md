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

## 阶段 3：运行网页控制台

1. 启动树莓派仿真服务（Mac 上运行）：

   ```bash
   scripts/sync.sh
   scripts/pi_service.sh start sim
   ```

2. 第一次运行前，装网页依赖并打包（以后改了网页代码，重新打包即可）：

   ```bash
   cd computer/web
   npm install
   npm run build
   cd ../..
   ```

3. 启动 Mac 本地服务：

   ```bash
   mamba activate cine
   python -m computer.service
   ```

4. 用 Chrome 或 Safari 打开 http://localhost:8001 。点"获取控制权"，再点"使能"，就能用屏幕摇杆或 Xbox 手柄遥控。

5. 停止：Mac 本地服务在终端按 Ctrl-C；树莓派服务运行 `scripts/pi_service.sh stop`。

连不上树莓派时，按顺序查：

- 树莓派服务在不在跑：`scripts/pi_service.sh status`，没跑就 `start sim`，日志看 `scripts/pi_service.sh log`。
- 网络通不通：`curl http://192.168.1.101:8000/api/robot_config` 应该返回一段 JSON。
- 地址对不对：网页连的地址在 `data/computer/settings.json`（第一次启动本地服务时自动生成，默认 `192.168.1.101:8000`）。改了地址要重启本地服务，再刷新网页。
- 浏览器：用 Chrome 或 Safari。Claude 桌面应用里内置的浏览器连不到局域网地址。

其他：

- 改了 `shared/contracts/` 里的数据约定，运行 `python scripts/gen_types.py` 重新生成网页类型，再 `npm run build`。
- 开发网页时可以在 `computer/web` 里运行 `npm run dev`，打开 http://localhost:5173 ，改代码后浏览器自动刷新（本地服务要同时开着）。
