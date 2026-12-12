# Apex Rush / 极速山脊

3D 海岸环线街机赛车，单人对阵五名电脑车手。可选一圈快赛或三圈标准赛。支持键盘、触控、手机重力转向和本地最佳圈影车。

## 开发和发布

使用 Node.js 22.12+，先运行 `npm ci`，再用 `npm run dev` 打开 http://127.0.0.1:9142/ 。`npm run check` 执行测试和生产构建。

部署沿用 Playweft 的独立 Vite 项目和 Workers Builds。发布命令为 `npx wrangler deploy`，Wrangler 构建时执行 `npm run build`，上传目录始终为 `dist`。默认构建在根目录。线上环境设置 `BASE_PATH=/apex-rush/`，站点构建至 `dist/apex-rush/`，`_headers` 保留在上传根目录并自动加前缀。

Playweft 可导入游戏根 URL 或 `playweft.json`。通过 MessageChannel 初始化 solo 模式。声音偏好和影车数据保存在浏览器本地，禁用存储时仍可比赛。

## 结构

- `src/world.js` 通过 [Three.js r187 WebGPURenderer](https://threejs.org/docs/pages/WebGPURenderer.html) 初始化设备并管理镜头和帧循环。优先 WebGPU，由 Three.js 在初始化时自动选择 WebGL 2 后端。使用公开的材质和 TSL 接口。设备丢失时提供重新加载入口。
- `src/scenery.js` 以约 96 米为一段生成赛道、岩壁和护栏，复用可见路段的树木和路侧设施实例。远景采用环景贴图，近景与赛道共享空间坐标。材质来源见 [素材说明](docs/artwork.md)。
- `src/cars.js` 构建宽体 GT 和动态反射、车轮、转向、制动灯及氮气效果。影车只供显示。`src/effects.js` 维护滑移烟尘与胎痕的循环缓冲区。`src/audio.js` 使用 Web Audio 合成引擎、风噪、胎噪和撞击声。
- `src/track.js` 提供约 2.6 公里的闭合赛道、局部投影、曲率与按走线计算的制动目标。两个发卡弯、连续 S 弯、高速长弯和回程减速弯都有入口、弯心和出口。
- `src/vehicle-dynamics.js` 使用独立世界坐标和 120 Hz 固定步长模拟车辆，按法向速度处理护栏和车车碰撞。采用街机式抓地与侧滑模型，未模拟翻车、跳跃、独立悬挂和护栏外物体的碰撞。
- `src/physics.js` 管理单圈、排名、交通、超车和氮气策略。对手与玩家共用车辆动力学和氮气规则。每次锁定至少 25%，约 0.86 秒逐步消耗。刹车可打断推力。
- `src/motion-controls.js` 处理 2° 死区以外的转向响应，32° 达到满量程。直道中位沿切线回正，弯道保留向外的偏差。侧向速度与偏航角速度参与回正。自动油门在中位持续驶离路面 1.25 秒后收油，恢复操作即可继续。

## 手机验证

参阅 [驾驶指南](public/help.html)。传感器需要 HTTPS 和浏览器授权。跨源 iframe 需要宿主开放 accelerometer 与 gyroscope 权限。静置不会因无新数据而退出重力模式。横竖屏切换或切后台后暂停并重新校准。

回归测试包含重力转向、延迟输入、护栏脱困、五个弯区、车车接触、三圈比赛、影车和菜单。真机还需验证传感器方向、触控延迟、持续帧率和发热。
