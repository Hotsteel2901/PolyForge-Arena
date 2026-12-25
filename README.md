# PolyForge Arena · REFORGED

可静态部署的 Three.js 竞技 FPS。支持离线 Bot、同设备多标签、VibeHub 与 MQTT 中继。房主浏览器运行权威模拟，房主离开会结束对局。当前为重制开发分支，验收范围见[技术记录](reports/REFORGED.md)和[变更日志](CHANGELOG.md)。

![战术简报](shots/reforged/menu.jpg)

## 运行

在仓库根目录执行 `python3 -m http.server 8072 --bind 127.0.0.1`，以支持 WebGL 2 的浏览器打开 http://127.0.0.1:8072/ 。也可直接部署到支持 ES 模块的静态站点，保留目录结构。游戏运行无需 npm 安装或编译。

- 选择模式、地图、人数与难度，点击「离线游玩」。练枪可选团队死斗和 0 个 Bot。
- 同设备联机时两个标签使用同一浏览器配置及相同来源，选择「仅同设备」。先留空房间码建房，再在另一标签填入房间码加入。
- 公网服务可用性依赖所在网络与平台授权。房间码仅用于寻址，请勿通过公共中继传输敏感信息。只加载信任的 Mod。
- WASD 移动，空格跳跃，Shift 疾跑，Ctrl 蹲伏，左右键射击和瞄准。R 换弹，数字键切槽，Q 快切，静止按住 V 检视。E 交互，B 购买，丧尸按 F 加速，Tab 记分。手机建议横屏，设置内可调整触控、准星颜色、画质与性能监视。
- 地图、武器与运动规则位于 shared，房主模拟位于 host，浏览器渲染与联机入口位于 js。Mod 清单位于 mods/manifest.json。测试时可用 `?mods=all`。

## 手机操作

左下区域按下即可移动，推满前进会疾跑。右手按住射击键时可以直接拖动瞄准，空白区域仍可转向。设置里可镜像两侧操作区，调整按键大小、高度和透明度，也能切换按住开镜与轻触开镜。小屏会限制最大尺寸，以免按钮重叠。

右上角菜单在移动、射击时也可点按。离线对局会冻结，联机时只停止自己的输入，对局继续。点「继续游戏」或面板外的背景恢复。

[横屏](shots/mobile/landscape.jpg) · [左手布局](shots/mobile/left.jpg) · [竖屏](shots/mobile/portrait.jpg) · [暂停菜单](shots/mobile/pause.jpg)

## 重现检查

使用 Node 24 和 npm ci。浏览器脚本需要另行安装 Chromium，默认使用 /usr/bin/chromium，可设置 CHROME 指定路径。请先启动上面的静态服务。截图脚本会覆盖 shots/reforged 和 shots/mobile 中的同名文件。

```sh
npm ci
npm run lint
npm test
npm run models
npm run sim -- 17 73 9 11 12 13 14 15 16
BOTS=20 npm run sim -- 17
npm run bench
npm run gallery
npm run browser
npm run layout
npm run mobile
npm run session
npm run combat
```

[AGPL-3.0](LICENSE) · [VibeHub 合作许可](VIBEHUB-COLLABORATION-LICENSE.md) · [原有修复记录](FIXES.md)
