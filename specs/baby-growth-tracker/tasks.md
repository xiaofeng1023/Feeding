# 婴幼儿成长记录小程序 — 实施任务清单（Implementation Plan）

- [x] 1. 云端后端资源准备（CloudBase `YOUR_CLOUDBASE_ENV_ID`）
  - 已创建 NoSQL 文档集合：`families`、`babies`、`care_logs`、`growth_milestones` 及高频查询复合索引
  - 已编写并部署事件云函数 `cloudfunctions/familyService`（实现家庭建档、邀请码协同加入、照护记录 CRUD、近 7 日与生长统计、里程碑管理，严守 `wxContext.OPENID` 鉴权与 `OPENID` 脱敏保护）
  - 已完成 [project.config.json](file:///e:/phpstudy_pro/Feeding/project.config.json) 与 [project.private.config.json](file:///e:/phpstudy_pro/Feeding/project.private.config.json) 校验
  - _Requirement: REQ-1, REQ-2, REQ-3, REQ-5, REQ-6_

- [x] 2. 全局设计系统、工具库与自定义纯文字 TabBar
  - 已建立 [app.wxss](file:///e:/phpstudy_pro/Feeding/miniprogram/app.wxss) 暖燕麦原木植系 CSS 变量、宋体展示与等宽数字规范
  - 已实现 `miniprogram/utils/baby-age.js`、`miniprogram/utils/icons.js`（统一内联 SVG 矢量图标）、`miniprogram/utils/api.js`
  - 已实现 `miniprogram/custom-tab-bar` 纯文字底部导航栏并更新 `miniprogram/app.json`（已清理旧演示模板目录）
  - _Requirement: REQ-1, REQ-4_

- [x] 3. 「今日照护」首页开发（妈妈 3 秒极速记录 + 爸爸交接班看板）
  - 已完成首次进入快速建档 / 6 位邀请码加入引导弹层（支持微信分享链接携带邀请码自动预填）
  - 已完成爸妈交接班实时状态卡（距上次吃奶/睡眠/尿布时长、上次亲喂侧别推荐、今日维 D3 一键打卡、实时睡眠计时器）
  - 已完成单手底部快捷记录抽屉（母乳左右计时/补记、配方奶记忆上次毫升数 ±10ml 调节、辅食过敏观察、睡眠、尿布性状、体温）与时间轴流水
  - _Requirement: REQ-1, REQ-2, REQ-3, REQ-4_

- [x] 4. 「成长曲线」与「成长时光」页面开发（宝宝生长发育与生命纪念册）
  - 已实现 `pages/growth/growth`：近 7 日奶量与睡眠柱状图、爸妈协同守护贡献卡、身高/体重/头围测量录入与动态 SVG 生长曲线
  - 已实现 `pages/moments/moments`：预设「人生第一次」里程碑徽章库、云存储多图上传、自动烙印宝宝月龄与爸妈寄语的纪念时间轴
  - _Requirement: REQ-2, REQ-5, REQ-6_

- [x] 5. 「家庭空间」页面开发（双人绑定与档案管理）
  - 已实现 `pages/family/family`：多宝切换与宝宝档案编辑（含云存储头像上传）、当前成员角色一键切换、6 位邀请码复制/刷新与微信原生转发邀请卡片
  - _Requirement: REQ-1, REQ-2_

- [x] 6. 代码质量自检、CloudBase 审查与云端联调验证
  - 全量 JS 语法检查、JSON 配置校验与 `ui-design` 自审（禁用色、禁用字体、零 Emoji 图标审计）全部通过
  - 完成 `cloudbase-code-review`（含 `SEC001`、`AUTH-WX-001~011` 成员 `OPENID` 脱敏审查）与 `familyService` 妈妈建档 + 爸爸邀请码加入 + 记录同步真机云端验证
  - _Requirement: REQ-1 ~ REQ-6_
