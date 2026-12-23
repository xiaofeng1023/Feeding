# 小芽成长记（Feeding）— 婴幼儿喂养与成长记录小程序

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

一款专为新手爸妈打造的 **婴幼儿喂养与成长记录微信小程序**，采用暖燕麦植系低刺激视觉设计，支持个人主体小程序纯工具类目合规过审。

提供 **双后端部署模式**：
- **推荐：自建轻量后端（`server/`）** — Node.js 22 + 内置 SQLite（WAL 模式）+ Caddy 自动 HTTPS，1GB 内存小鸡（如 GCP `e2-micro`）实测仅占 ~50MB 内存，支持每日本地 7 天轮转备份与每月云存储自动归档；
- **可选：微信云开发（`cloudfunctions/`）** — 保留云函数版本，按需一行开关切换。

---

## 核心功能

### 1. 今日照护（单手极速记录 + 换班交接看板）
- **爸妈交接看板**：实时计算距上次喂养、睡眠、换尿布间隔，支持今日维生素 D3 / AD 一键打卡；
- **实时双计时器**：
  - **母乳亲喂计时**：支持左右侧切换、暂停拍嗝、累计时长保存与智能推荐下一次喂养侧；
  - **实时睡眠计时**：一键开始哄睡计时，醒来自动折算睡眠时长；
- **单手 3 秒极速记录（2×2 大热区）**：
  - **记喂养**：配方奶 / 瓶喂母乳（自动记忆上次奶量，`±10ml` 步进）、母乳亲喂、辅食预设类别与过敏观察；
  - **记睡眠**：实时计时或预设时长补记；
  - **换尿布**：嘘嘘 / 便便 / 嘘嘘+便便，支持便便颜色与性状记录；
  - **护理与健康**：营养补剂打卡、体温测量（`±0.1℃` 步进）、**洗香香（洗澡/洗头/抚触/游泳及宝宝状态）**；
- **跨零点自动翻天**：夜间喂奶跨过 `23:59 -> 00:00` 自动刷新日期与月龄，并支持自由补记历史日期。

### 2. 成长曲线（趋势分析 + 儿保体格 + 疫苗接种本）
- **近 7 日照护节律**：亲喂时长、瓶喂奶量、睡眠时长每日柱状对比；
- **协同守护足迹**：统计近 7 日各照护人（妈妈、爸爸等）的喂养、睡眠、尿布记录分担比例；
- **体格发育曲线（儿保参考）**：记录体重、身长/高、头围，自动生成动态 SVG 成长趋势折线图与环比增幅；
- **疫苗接种本**：内置 14 种常见一类/二类疫苗预设、剂次（第1~4剂/加强针）与接种后观察状态，自动计算接种当日月龄，并与首页「今日照护」流水 **双向联动同步与删除**。

### 3. 宝宝档案（多宝切换 + 多设备数据同步）
- 支持添加/编辑多个宝宝档案与精准月龄计算；
- 内置 **6 位数据同步码**（`crypto.randomInt` 加密随机生成），另一部手机输入同步码即可实时共享同一套宝宝喂养与成长数据；
- 支持切换当前设备的记录人身份标签（妈妈 / 爸爸 / 外婆 / 奶奶 / 爷爷 / 外公）。

---

## 目录结构

```text
.
├── miniprogram/                 # 微信小程序前端源码
│   ├── app.js / app.json        # 入口配置（3 Tab 纯工具架构）
│   ├── custom-tab-bar/          # 自定义纯文字底部导航栏
│   ├── pages/
│   │   ├── index/               # 今日照护工作台
│   │   ├── growth/              # 成长曲线与疫苗接种本
│   │   └── family/              # 宝宝档案与多设备同步码
│   └── utils/
│       ├── api.js               # 自建 HTTPS API / 云开发双模适配层（含 wx.login JWT 续期）
│       ├── baby-age.js          # 精准月龄计算与流水渲染工具
│       └── icons.js             # 全量内联单色 SVG 图标
├── server/                      # 自建轻量后端（Node.js 22 + 内置 SQLite + Caddy）
│   ├── src/
│   │   ├── index.js             # Express HTTP 服务入口
│   │   ├── auth.js              # 微信 jscode2session 登录与 JWT 鉴权
│   │   ├── db.js                # SQLite WAL 初始化与表结构/索引
│   │   └── familyService.js     # 核心业务逻辑（含跨家庭 IDOR 校验）
│   ├── scripts/
│   │   ├── setup-vm.sh          # Debian/Ubuntu 一键原生部署脚本（Node 22 + Caddy + systemd）
│   │   ├── backup-db.sh         # 每日 WAL 安全备份（保留 7 天）+ 每月 GCS 云端备份
│   │   └── import-cloudbase.js  # 微信云开发 JSON / JSONL 数据无损迁移脚本
│   ├── Dockerfile               # Docker 容器化部署
│   ├── docker-compose.yml       # App + Caddy 自动 HTTPS 编排
│   ├── Caddyfile                # 自动申请 Let's Encrypt HTTPS 证书配置
│   └── .env.example             # 环境变量模板
├── cloudfunctions/              # 可选：原微信云开发云函数源码
├── specs/baby-growth-tracker/   # 产品需求与设计文档
└── LICENSE                      # MIT 开源协议
```

---

## 快速开始

### 1. 部署自建后端（推荐）

详细步骤见 [`server/README.md`](server/README.md)，简要流程如下：

1. 准备一台带公网 IP 的 Linux 服务器（如 GCP `e2-micro` / 任意 VPS），放行 **80 / 443** 端口，并将域名 A 记录指向服务器 IP；
2. 复制环境变量模板并填写真实配置：
   ```bash
   cd server
   cp .env.example .env
   # 填写 WX_APPID、WX_APPSECRET、JWT_SECRET、DOMAIN
   ```
3. 使用 Docker Compose 启动（或参考 `server/scripts/setup-vm.sh` 原生部署）：
   ```bash
   docker compose up -d --build
   curl https://<你的域名>/health
   ```

### 2. 配置并运行小程序前端

1. 在 `project.config.json` 中将 `appid` 修改为你自己的微信小程序 AppID；
2. 在 `miniprogram/utils/api.js` 顶部填入你的自建后端 HTTPS 域名：
   ```js
   const USE_SELF_HOSTED_API = true;
   const API_BASE_URL = "https://api.your-domain.example.com";
   ```
3. 在微信公众平台 → **开发管理 → 开发设置 → 服务器域名** 中，将你的 HTTPS 域名添加到 `request` 合法域名；
4. 用微信开发者工具导入项目根目录，编译预览或上传提审即可。

### 3. 从微信云开发迁移历史数据（可选）

如果之前使用过微信云开发，可在微信开发者工具云开发控制台导出 `families.json`、`babies.json`、`care_logs.json`、`growth_milestones.json` 到 `server/migration/`，然后运行：

```bash
cd server
node scripts/import-cloudbase.js ./migration
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎自部署使用或二次开发。
