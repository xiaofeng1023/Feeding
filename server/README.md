# 小芽成长记 · Google Cloud 虚拟机自建后端迁移指南

本目录提供与微信云开发 `familyService` 100% 兼容的自建后端（Node.js 22 + 内置 SQLite + Caddy 自动 HTTPS），可直接替代微信云开发，零续费成本。

---

## 第一步：在微信云开发到期前导出 4 张表（30 秒）

打开 **微信开发者工具 → 顶部「云开发」→ 数据库**，依次点开以下 4 个集合，点击右上角 **「导出」→ 格式选 JSON**，保存到本地 `server/migration/` 目录：

1. `families.json`
2. `babies.json`
3. `care_logs.json`
4. `growth_milestones.json`

> 导入脚本同时支持微信云开发导出的 **JSON Lines（每行一条 JSON）** 和标准 JSON 数组，且支持重复运行（幂等覆盖）。

---

## 第二步：在 Google Cloud 虚拟机部署服务

### 1. 放行防火墙端口
在 GCP 控制台 → **Compute Engine → 虚拟机实例**，编辑你的实例，勾选：
- ✅ 允许 HTTP 流量（80 端口，Caddy 自动申请 SSL 证书用）
- ✅ 允许 HTTPS 流量（443 端口）

### 2. 登录 GCP 虚拟机安装 Docker 并拉取代码
```bash
# 安装 Docker（Ubuntu / Debian）
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
# 重新登录 SSH 使 docker 组生效，或执行 newgrp docker

# 拉取你的 GitHub 仓库
git clone https://github.com/xiaofeng1023/Feeding.git
cd Feeding/server
```

### 3. 配置环境变量 `.env`
```bash
cp .env.example .env
nano .env
```
填写以下关键项：
- `WX_APPID=YOUR_WECHAT_APPID`
- `WX_APPSECRET=`（在微信公众平台 → 开发管理 → 开发设置 → 开发者密码 获取）
- `JWT_SECRET=`（执行 `openssl rand -hex 32` 生成 64 位随机密钥）
- `DOMAIN=`
  - **已有已备案域名**：填如 `api.yourdomain.cn`（并把该域名的 A 记录指向 GCP 虚拟机公网 IP）
  - **暂时没有域名（免费 HTTPS 过渡）**：填 `<你的GCP公网IP>.nip.io`（例如 `34.80.12.34.nip.io`，无需购买域名，Caddy 会自动签发 Let's Encrypt HTTPS 证书！）

### 4. 一键启动服务（含自动 HTTPS）
```bash
docker compose up -d --build
```
验证健康检查：
```bash
curl https://<你的DOMAIN>/health
# 返回 {"ok":true,"service":"feeding-gcp-server",...} 即成功！
```

---

## 第三步：上传并导入微信云开发历史数据

安装 `gcloud CLI` 后，在本地 PowerShell 把导出的 4 个 JSON 上传到虚拟机：
```powershell
gcloud compute scp e:\phpstudy_pro\Feeding\server\migration\*.json <VM名称>:~/Feeding/server/migration/ --zone=<你的区域>
```
然后在虚拟机执行导入：
```bash
cd ~/Feeding/server
docker compose exec app npm run import
```
看到 `families / babies / care_logs / growth_milestones` 条数输出即完成无损迁移！

---

## 第四步：切换小程序前端连接到 GCP 虚拟机

编辑 `miniprogram/utils/api.js` 顶部两行：
```js
const USE_SELF_HOSTED_API = true;
const API_BASE_URL = "https://<你的DOMAIN>";
```
重新编译并在微信开发者工具测试即可（原 `openid` 身份完全一致，`萌萌` 的所有记录直接无缝显示）。

> **关于域名备案提示**：
> - 过渡期使用 `<IP>.nip.io` + 体验版（手机点右上角「...」→「打开调试」）可立刻正常使用；
> - 发布**正式版**时，微信要求在公众平台「开发设置 → 服务器域名 → request 合法域名」填写**已完成国内 ICP 备案**的 HTTPS 域名。
