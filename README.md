# 运程解析 · 抖音小程序

> 输入姓名与生辰，转动罗盘，查看 2027 丁未年流年解析。
> 原生抖音小程序（TTML / TTSS / JS）+ 零依赖 Node.js 后端（手机号验证）。

![状态](https://img.shields.io/badge/tests-180%20passing-brightgreen)
![包体积](https://img.shields.io/badge/小程序包-0.18%20MB-green)
![依赖](https://img.shields.io/badge/依赖-零外部依赖-blue)

---

## 功能概览

| 模块 | 说明 |
|---|---|
| 五步流程 | 首页 → 填生辰 → 转罗盘 → **手机号验证** → 查看解析 |
| 命盘计算 | 农历换算、24 节气、四柱八字、十神、十二长生、大运起运，全部本地计算 |
| 流年解析 | 2027 丁未年五大领域（财运/事业/感情/健康/人际）+ 12 个月月度趋势 |
| 罗盘动画 | Canvas 2D 四层环旋转，由内向外展开，最后归正盖印 |
| 分享卡 | Canvas 生成 620×1004 竖版卡片，可保存相册 |
| 手机号验证 | 抖音一键获取手机号，服务端 AES-256-GCM 加密存储 |
| 管理后台 | 命令行查看/导出用户，分级权限 + 审计日志 |

> **注意**：出生信息（姓名、生日、时辰）**只在小程序本地计算，从不上传**。
> 服务器只保存「加密后的手机号 + 验证状态」。

---

## 快速开始

### 前置

- [抖音开发者工具](https://developer.open-douyin.com/docs/resource/zh-CN/mini-app/develop/developer-instrument/download/developer-instrument-update-and-download)
- Node.js ≥ 18（后端用内置模块，**不需要 npm install**）

### 1. 启动后端

```bash
cd server

# 生成加密密钥（用于手机号加密，务必保存好）
node scripts/gen-key.js

# 复制配置模板
cp .env.example .env     # Windows: copy .env.example .env
```

编辑 `server/.env`，填入你的小程序凭证：

```ini
APPID=ttxxxxxxxxxxxxxxxx            # 开放平台 → 开发设置
APPSECRET=your_app_secret_here
PHONE_ENC_KEY=<上一步生成的64位密钥>
ADMIN_TOKEN=<随机字符串>
ADMIN_REVEAL_TOKEN=<另一个随机字符串，用于解密看手机号>
```

启动：

```bash
npm start
# 运程解析后端已启动 → http://127.0.0.1:3000
```

### 2. 导入小程序

1. 打开抖音开发者工具 → **导入项目** → 选择**项目根目录**（含 `project.config.json` 这一层，不是 `miniprogram` 子目录）
2. 填入你的 AppID
3. 「详情 → 本地设置」勾选 **不校验合法域名**（本地联调用）

### 3. 本地联调

`miniprogram/utils/config.js` 保持默认即可：

```js
const ENV = 'dev';   // BASE_URL = http://127.0.0.1:3000
```

---

## 页面流程

```
首页            输入页             转盘页              手机号验证          结果页
index    →     form     →     spin     →    auth-gate    →    result
              (姓名/性别/      (罗盘动画         (抖音一键            (五大领域/
               生日/时辰)       约4.2秒)          获取手机号)          命盘/大运/宜忌/
                                                                        月度/分享卡)
```

| 页面 | 路径 | 说明 |
|---|---|---|
| 首页 | `pages/index/` | 品牌展示、三步说明、隐私提示、「继续上次」 |
| 输入页 | `pages/form/` | 姓名、性别、出生日期、时间、时辰不详、真太阳时城市校正 |
| 转盘页 | `pages/spin/` | Canvas 罗盘动画 + 五步排盘进度；**未验证时不缓存结果** |
| 结果页 | `pages/result/` | 进入前先向服务端校验；总评、五域、命盘、大运、宜忌、月度、分享卡 |
| 关于页 | `pages/about/` | 隐私政策、用户协议、算法说明、FAQ、数据管理 |
| 授权组件 | `components/auth-gate/` | 手机号授权弹层（`open-type="getPhoneNumber"`） |

---

## 目录结构

```
.
├── project.config.json          ├── README.md
├── .gitignore                   └── 文档
│
├── miniprogram/                 ← 小程序源码（打包范围，0.18 MB）
│   ├── app.js / app.json / app.ttss
│   ├── sitemap.json
│   ├── pages/
│   │   ├── index/   首页
│   │   ├── form/    输入页
│   │   ├── spin/    转盘动画页
│   │   ├── result/  结果页
│   │   └── about/   关于、隐私政策、用户协议
│   ├── components/
│   │   └── auth-gate/   手机号授权弹层
│   └── utils/
│       ├── config.js    后端地址配置 ← 部署后必须改
│       ├── auth.js      token 管理、登录、手机号验证
│       ├── lunar.js     农历换算（1900–2100）+ 24 节气
│       ├── ganzhi.js    干支、五行、十神、十二长生、刑冲合害
│       ├── bazi.js      四柱排盘、五行统计、日主强弱、喜用神、大运
│       ├── fortune.js   2027 丁未流年分析引擎
│       ├── copy.js      文案库
│       ├── compass.js   罗盘 Canvas 绘制
│       ├── share.js     分享卡绘制
│       └── storage.js   本地存储（只存最近一次输入 + token）
│
├── server/                      ← 后端（零依赖，不打包进小程序）
│   ├── .env.example             配置模板（.env 不入库）
│   ├── package.json
│   ├── src/
│   │   ├── server.js            HTTP 服务 + 路由
│   │   ├── store.js             JSON 持久化（原子写）
│   │   ├── crypto-util.js       手机号 AES-256-GCM 加密 / 脱敏 / 哈希
│   │   ├── douyin.js            抖音开放平台接口
│   │   └── audit.js             审计日志（解密手机号留痕）
│   ├── scripts/
│   │   ├── gen-key.js           生成加密密钥
│   │   ├── show-db.js           本地查看数据库
│   │   └── admin.js             管理员命令行（线上查看用户手机号）
│   └── test/
│       ├── run-tests.js         后端测试
│       └── admin-tests.js       管理接口测试
│
└── dev/                         ← 开发期自测脚本（不打包）
    ├── integration-test.js      模拟 tt.* 运行时跑前端
    └── e2e-auth.js              真实 HTTP 端到端验证链路
```

---

## 技术实现

### 命盘计算（小程序本地）

| 项 | 实现 |
|---|---|
| 农历 | 1900–2100 数据表，正月初一日期已逐一核对 |
| 节气 | 太阳视黄经数值求解，误差 < 1 分钟（2027 立春 02-04 17:43 CST） |
| 四柱 | 年柱以**立春**为界、月柱以**节**为界；日柱以 1900-01-31 甲辰日推算；时柱五鼠遁 |
| 强弱 | 天干/藏干加权（月令 ×1.6），同党 vs 异党比值分档 |
| 喜用神 | 身弱喜印比、身旺喜财官、中和顺流通 |
| 大运 | 阳男阴女顺行；出生到相邻节天数 ÷ 3 = 起运年 |
| 流年 | 2027 丁未与其他大运十神叠加 + 喜忌 + 命局冲合 |
| 确定性 | 同一生日每次结果完全一致，分数无随机 |

### 手机号验证（前后端配合）

```
tt.login → code → 后端 code2session → openid + token（未验证）
用户授权 → encryptedData + iv → 后端 AES-128-CBC 解密 → 加密入库 → token 升级
之后进结果页 → GET /api/auth/session 服务端确认 → 通过才渲染
```

**安全设计：**

| 项 | 做法 |
|---|---|
| 手机号存储 | AES-256-GCM 密文，数据库无明文 |
| 同号比对 | HMAC-SHA256 哈希，不可逆 |
| `session_key` | 只在内存，绝不落盘 |
| 防绕过 | 以服务端为准，不信任本地标记；网络异常也不放行 |
| 水印校验 | 解密后校验 `watermark.appid` |
| 限流 | 登录 30 次/分/IP，验证 20 次/分/IP |
| 审计 | 每次解密手机号都写日志（谁/何时/IP/查了什么） |

---

## 测试

```bash
# 前端（91 项）：模拟 tt.* 运行时，含认证拦截、授权弹层、8 组命盘
node dev/integration-test.js

# 后端（36 项）：登录、解密、入库、异常路径、限流
node server/test/run-tests.js

# 管理接口（39 项）：权限分级、审计日志、导出
node server/test/admin-tests.js

# 端到端（14 项）：真实 HTTP 打通授权→验证→渲染
node dev/e2e-auth.js
```

**共 180 项，全部通过。**

---

## 管理员：查看用户手机号

```bash
cd server
$env:API_BASE = "https://your-domain.com"

npm run admin stats                  # 统计
npm run admin list                   # 列表（脱敏）
npm run admin list --reveal          # 列表（完整手机号，记审计日志）
npm run admin search 1381 --reveal   # 按手机号搜索
npm run admin export users.csv       # 导出 CSV
npm run admin audit                  # 谁查过手机号
npm run admin delete <openid>        # 删除用户（履行删除权）
```

两个凭证分工：

- `ADMIN_TOKEN`：能看统计、脱敏列表、审计日志
- `ADMIN_REVEAL_TOKEN`：能解密看手机号、导出 —— **单独保管**

详见 [上线后查看用户手机号.md](./上线后查看用户手机号.md)。

---

## 部署

后端需要**公网 HTTPS 域名**，并加入抖音开放平台的「request 合法域名」。

```bash
# 服务器上
cd /opt/yuncheng/server
npm i -g pm2
pm2 start src/server.js --name yuncheng
```

Nginx 反代示例及完整步骤见 [手机号验证改造说明.md](./手机号验证改造说明.md)。

部署后**必须**改 `miniprogram/utils/config.js`：

```js
const ENV = 'prod';
const CONFIG = { prod: { BASE_URL: 'https://your-domain.com' } };
```

---

## 提审前必读

### 类目与内容合规

玄学/命理属敏感类目，可能被判「封建迷信」。本项目已做：

- ✅ 文案全部中性：「流年解读」「提示」「宜忌」「发挥空间」，无「算命/预测/改运/避灾/化解」
- ✅ 免责声明两处展示（结果页底部 + 关于页）
- ✅ 不诱导付费、无外部联系方式
- ⚠️ 类目建议选「工具 → 信息查询」或「教育 → 传统文化」，避开占卜算命类

### 隐私合规

- ✅ 隐私政策明确告知收集手机号、用途、加密存储方式
- ✅ 授权前有勾选同意，未勾选点不动按钮
- ✅ 用户可拒绝授权并退出
- ✅ 首页/输入页/转盘动画**都不需要授权**，只有看结果才要
- ✅ 出生信息不上传，关于页有「清除本机记录」「退出验证状态」

### 手机号能力需申请

抖音「一键获取手机号」是需申请的能力：开放平台 → 能力 → 手机号获取。
**玄学类可能被拒**，若被拒需改用短信验证码方案。

### 其他

- `project.config.json` 的 `appid` 是 `testAppId`，导入时填真实值
- Canvas 用 `type="2d"`，建议基础库 ≥ 2.0
- `miniprogram/utils/config.js` 的 `AUTH_REQUIRED` 是应急开关，**上线后必须保持 `true`**

---

## 设计说明

**配色**：墨黑 `#14120F` / 古金 `#C8A063` / 宣纸 `#F2EBDC` / 青瓷绿 `#8FA98F`
避开大红大紫，采用「宣纸 + 暗金」的克制东方感。

**罗盘分层**（外→内，半径已做几何校验，无重叠）：

1. 二十四山（子癸丑艮…）
2. 十二长生（长生…养）
3. 流年十神（流年干支 / 大运干支循环铺满 12 格）
4. 八卦爻象 + 地支刻度
5. 太极 + 指向正北的金色指针

**动画**：约 4.2 秒转 2.4 圈，环由内向外依次出现，最后归正盖下「成」字印章，可跳过。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [下载抖音开发者工具.md](./下载抖音开发者工具.md) | 工具下载、导入步骤 |
| [上架抖音指南.md](./上架抖音指南.md) | 完整上架流程、提审材料 |
| [后端与数据库说明.md](./后端与数据库说明.md) | 后端位置、部署、数据库查看 |
| [手机号验证改造说明.md](./手机号验证改造说明.md) | 验证方案、安全设计、部署 |
| [上线后查看用户手机号.md](./上线后查看用户手机号.md) | 管理命令、审计日志 |

---

## 免责声明

本小程序依据传统命理规则生成内容，属民俗文化解读，**不构成医疗、投资、法律或人生决策建议**。
人生由自己决定，请以现实条件与专业意见为准。

---

## 版本

- **v1.1.0** — 增加手机号验证（抖音一键获取）、隐私政策、用户协议、管理后台
- v1.0.0 — 首版：2027 丁未年流年解析
