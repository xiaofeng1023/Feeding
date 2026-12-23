# 婴幼儿成长记录小程序 — 技术架构与 UI 设计说明书

## 1. UI 视觉设计规范（Mandatory Design Specification）

```text
DESIGN SPECIFICATION
====================
0. Scene: Operate
   （高频单手育儿记录、爸妈交接班状态看板、体格趋势与时间轴查阅 —— 追求肌肉记忆与结构稳定，大触控热区、清晰层级、弱光护眼）

1. Purpose Statement:
   为 0–3 岁婴幼儿父母打造双人实时协同的成长与喂养记录小程序。界面需兼顾妈妈夜间单手弱光下的 3 秒极速盲操体验、爸爸换班接手时的一眼可读交接看板，以及宝宝成长里程碑的温润纪念质感。

2. Aesthetic Direction: Organic/natural（温润原木与暖杏植系自然主义）
   摒弃冷冰冰的医院蓝白表格与泛滥的糖果粉紫渐变，以温暖亚麻宣纸底、陶土暖杏、鼠尾草绿与胡桃木深褐营造安稳、柔和、无焦虑的家庭育儿氛围。

3. Color Palette:
   - #FAF6F0  Warm Oat Linen（暖燕麦亚麻主背景，降低夜间屏幕刺眼感）
   - #FFFDF9  Cashmere Cream（羊绒米白卡片容器面，搭配 #EFE7DC 柔边描线）
   - #D97757  Terracotta Apricot（暖杏陶土主交互色 —— 喂养记录、主操作按钮、激活态）
   - #5B8A72  Sage Botanical（鼠尾草植系绿 —— 睡眠/健康达标、家庭协同在线徽章）
   - #C88A3B  Honey Amber（琥珀暖金 —— 尿布/辅食观察与里程碑点缀）
   - #2C2520 / #75685E  Walnut Espresso & Warm Umber（高对比正文与同色系次要文字，正文字号对比度 > 8:1）

4. Typography:
   - 纪念标题与宝宝名片展示字体：'Songti SC', 'Noto Serif SC', 'STSong', Georgia, serif
   - 操作界面与正文阅读字体：'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif
   - 数值与计时规范：全局启用 font-variant-numeric: tabular-nums，确保毫升数、计时器、身高体重对齐不跳动。

5. Layout Strategy:
   - 容器尺度：小程序 750rpx 标准视口，单页面统一内容水平内边距 32rpx（有效内容宽 686rpx），最多复用 2 个高度/紧凑媒体断点（小屏高度 <= 680px 收紧抽屉内边距）。
   - 间距标尺（4px 基准映射 rpx）：8rpx / 16rpx / 24rpx / 32rpx / 48rpx / 64rpx，严禁随意魔法值。
   - 导航栏与图标规范：底部采用无图标纯文字自定义 TabBar（custom-tab-bar），消除空白图标槽；页面内所有功能图形（奶瓶、月亮、水滴、刻度尺、相机、家庭）100% 采用统一描边风格的内联 SVG 矢量图形，严禁使用任何 Emoji 充当图标。
```

---

## 2. 系统总体架构

```mermaid
flowchart TD
    MP["微信小程序客户端 (miniprogram)"]
    Tab1["今日照护 (pages/index)"]
    Tab2["成长曲线 (pages/growth)"]
    Tab3["成长时光 (pages/moments)"]
    Tab4["家庭空间 (pages/family)"]

    CF["云函数 familyService (wx-server-sdk)"]
    DB[("CloudBase NoSQL 文档数据库\nYOUR_CLOUDBASE_ENV_ID")]
    COS[("CloudBase 云存储\n里程碑照片 & 宝宝头像")]

    MP --> Tab1 & Tab2 & Tab3 & Tab4
    Tab1 & Tab2 & Tab3 & Tab4 -->|"wx.cloud.callFunction"| CF
    Tab3 & Tab4 -->|"wx.cloud.uploadFile"| COS
    CF -->|"校验 wxContext.OPENID 家庭成员权限"| DB
```

### 为什么采用「单云函数 `familyService` 统一网关 + 云存储直传」架构？
1. **解决爸妈跨微信号数据共享权限问题**：小程序端直连 `wx.cloud.database()` 默认受限于创建者 `_openid` 隔离（妈妈写的记录爸爸默认查不到，若全表开放读写又有隐私泄露风险）。通过单一聚合事件云函数 `familyService` 在服务端读取可信 `wxContext.OPENID`，校验调用者属于目标 `familyId` 的 `memberOpenids` 数组后再读写数据库，既安全又天然实现**爸妈双端实时共享**。
2. **部署极简且高内聚**：仅需部署 **1 个事件云函数** `cloudfunctions/familyService`（按 `action` 路由模块），避免拆分十几个碎片云函数带来的冷启动与运维负担。
3. **媒体资源分离**：照片与头像直接走小程序端 `wx.cloud.uploadFile()` 存入云存储，数据库只保存 `cloud://...` `fileID`，遵守云函数包体精简原则。

---

## 3. 数据库集合设计（CloudBase NoSQL）

共创建 **4 个文档集合**：

### 3.1 `families`（家庭协同空间）
```json
{
  "_id": "fam_xxx",
  "inviteCode": "839204",
  "creatorOpenid": "oXxx_mom",
  "memberOpenids": ["oXxx_mom", "oXxx_dad"],
  "members": [
    { "openid": "oXxx_mom", "role": "妈妈", "nickname": "悦悦妈妈", "joinedAt": 1764200000000 },
    { "openid": "oXxx_dad", "role": "爸爸", "nickname": "悦悦爸爸", "joinedAt": 1764203600000 }
  ],
  "currentBabyId": "baby_xxx",
  "createdAt": 1764200000000,
  "updatedAt": 1764203600000
}
```

### 3.2 `babies`（宝宝档案）
```json
{
  "_id": "baby_xxx",
  "familyId": "fam_xxx",
  "name": "小糯米",
  "gender": "girl",
  "birthDate": "2026-06-15",
  "birthWeightKg": 3.25,
  "birthHeightCm": 50.0,
  "avatarFileId": "",
  "createdAt": 1764200000000,
  "updatedAt": 1764200000000
}
```

### 3.3 `care_logs`（日常照护记录：喂养 / 睡眠 / 排泄 / 健康打卡）
```json
{
  "_id": "log_xxx",
  "familyId": "fam_xxx",
  "babyId": "baby_xxx",
  "type": "feeding",
  "subType": "formula",
  "side": "",
  "amountMl": 150,
  "durationMin": 0,
  "foodName": "",
  "allergyStatus": "none",
  "diaperType": "",
  "poopColor": "",
  "supplementName": "",
  "temperatureC": null,
  "note": "喝得很专心，拍出两个大嗝",
  "recordTime": 1764205200000,
  "dateKey": "2026-11-27",
  "authorOpenid": "oXxx_dad",
  "authorRole": "爸爸",
  "createdAt": 1764205200000
}
```
- `type` 枚举：`feeding`（母乳亲喂 `breast` / 配方奶 `formula` / 瓶喂母乳 `bottle_breast` / 辅食 `solid`）、`sleep`（睡眠时长）、`diaper`（嘘嘘 `wet` / 便便 `dirty` / 混合 `both`）、`health`（维 AD/D3 打卡 `vitamin_d` / 体温 `temp`）。

### 3.4 `growth_milestones`（体格测量 & 成长里程碑）
```json
{
  "_id": "gm_xxx",
  "familyId": "fam_xxx",
  "babyId": "baby_xxx",
  "recordKind": "milestone",
  "recordDate": "2026-11-27",
  "recordTime": 1764206000000,
  "ageText": "5个月12天 · 第166天",
  "heightCm": null,
  "weightKg": null,
  "headCm": null,
  "milestoneTag": "第一次翻身",
  "title": "自己从仰卧翻成趴卧啦",
  "content": "早上在爬行垫上使劲蹬小腿，一下子翻过去了，抬头看着爸爸笑！",
  "photoFileIds": ["cloud://cloud1-xxx/milestones/..."],
  "authorOpenid": "oXxx_mom",
  "authorRole": "妈妈",
  "createdAt": 1764206000000
}
```

---

## 4. 云函数 `familyService` 接口契约

入口：`wx.cloud.callFunction({ name: "familyService", data: { action, payload } })`

| `action` | 功能说明 | 权限校验 |
|---|---|---|
| `bootstrap` | 获取当前用户所属家庭、当前宝宝档案、家庭成员角色、今日汇总及最近照护摘要 | 自动读取 `wxContext.OPENID` |
| `saveBabyAndFamily` | 首次创建家庭与宝宝档案，或修改宝宝资料 / 个人角色称呼（妈妈/爸爸/祖辈） | 首次免绑；修改需成员身份 |
| `joinFamilyByCode` | 通过 6 位家庭邀请码加入另一半创建的家庭并设置角色（如「爸爸」） | 校验邀请码有效且幂等加入 |
| `regenInviteCode` | 刷新 6 位家庭邀请码 | 家庭成员身份 |
| `addCareLog` / `deleteCareLog` | 新增或删除一条日常喂养/睡眠/排泄/健康记录 | 家庭成员身份 + 参数合法性校验 |
| `listCareLogs` | 按日期（`dateKey`）查询当日照护时间流、上次照护间隔与今日统计 | 家庭成员身份 |
| `getAnalytics` | 获取近 7 天奶量/睡眠趋势、体格发育曲线数据及爸妈协同守护统计 | 家庭成员身份 |
| `addGrowthMilestone` / `listGrowthMilestones` / `deleteGrowthMilestone` | 新增/查询/删除体格测量记录或成长里程碑相册动态 | 家庭成员身份 |

*注：同时在前端服务层内置优雅的本地缓存同步兜底机制（当云函数尚未首次部署或离线弱网时，自动提示并保障界面可完整交互体验，不白屏、不卡死）。*

---

## 5. 页面与模块结构规划（4 个主 Tab 页）

```text
miniprogram/
├── app.js / app.json / app.wxss          # 全局主题变量、云初始化、4 页路由与自定义 TabBar 声明
├── custom-tab-bar/                       # 纯文字自定义底部导航（照护 / 成长 / 时光 / 家庭）
├── utils/
│   ├── api.js                            # 云函数调用封装 + 云存储上传 + 弱网缓存兜底
│   ├── baby-age.js                       # 精准月龄/出生天数/距上次间隔格式化工具
│   └── icons.js                          # 统一暖植系 SVG Data-URI 矢量图标库（零 Emoji）
└── pages/
    ├── index/                            # 1. 今日照护（宝宝卡片 + 爸妈交接班看板 + 3秒快捷记录抽屉 + 今日流水）
    ├── growth/                           # 2. 成长曲线（近7日喂养/睡眠柱状趋势 + 身高体重头围生长折线 + 爸妈协同榜）
    ├── moments/                          # 3. 成长时光（第一次里程碑徽章选择 + 照片上传 + 月龄时光轴）
    └── family/                           # 4. 家庭空间（宝宝档案编辑 + 角色切换［妈妈/爸爸］+ 6位邀请码与微信转发邀请）
```

> 清理说明：原项目中的示例模板页面（`pages/chatBot`、`pages/foodBuy` 及 `components/agent-ui`、`components/toolCard`）为云开发初始化演示代码，将在获得确认后替换为上述完整的婴幼儿成长记录业务体系。
