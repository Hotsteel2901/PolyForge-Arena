# REFORGED 开发记录

基线 d384385，Node 24，Chromium SwiftShader。先用独立 worktree 测量。模型统计包含手和所有子网格。before.jsonl 是 seed 17 的七轮原版数据。seed 73 在 Containment 拆弹的 chooseGoal 访问不存在的 site.pos 崩溃，未计入。

|审计范围|根因和处理方向|回归检查|
|---|---|---|
|models / main|第一人称 204–1052 面，弹匣固定，手无关节。重建截面、机械分组与握持|逐件统计及画面|
|maps / navgen|地图出生组、点位缺失，阶梯同格漏边|九图连通性与出生检查|
|physics / hitscan|倍率、散布计数、刀穿墙、旧历史|共享运动、遮挡检查|
|room / player|新增三模式缺死亡分支，FFA 超时抢先结算|七模式固定步长模拟|
|bots|全图追踪、近战退后、上层节点距离错误|视野与完整回合|
|host / net|输入乱序、断流残留|本地异常注入|
|UI / mobile / audio / mods / renderer|资源生命周期、可读性和兼容性|浏览器复测及静态检查|
