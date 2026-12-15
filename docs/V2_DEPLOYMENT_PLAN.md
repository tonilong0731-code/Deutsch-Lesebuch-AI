# Deutsch Lesebuch AI v2 规划：公网部署、多种 AI API 与隐私友好的数据收集

> 本文是 v0.1.0（自用版）之后的路线建议，不改变当前自用版行为。
> 价格、地区可用性和政策会变化，本文中的金额与链接请在采购前到官方页面复核。
>
> **2026-12 实现进展（v0.2.0）**：公网版 MVP 已实现并采用 **单实例 + 账号数据库 + 每用户独立 SQLite 学习数据库** 的架构，而不是计划中的 PostgreSQL；Docker Compose 当前是 app + Caddy，没有 Postgres 容器。账号/会话、隐私同意、去标识化学习事件、9 家 AI 服务商 BYOK、浏览器端 API Key、服务器端音频代理缓存已实现。PostgreSQL、后台任务队列、每用户 AI 配额、邮箱验证/找回密码、自助导出/删除数据尚未实现。运维步骤见 [PUBLIC_DEPLOY.md](PUBLIC_DEPLOY.md)。

## 1. 目标

v2 面向中国大陆的德语学习者开放使用，需要同时满足：

1. **公网可访问**：便宜、部署简单、后续能平滑扩容；中国大陆用户可正常访问。
2. **用户自带 AI Key**：用户可以选择不同 AI 服务商和模型，用自己的 API Key 支付调用费用。
3. **隐私友好的数据分析**：明确、提前声明收集哪些信息；只收集与学习体验相关的、非个人化的行为与结果数据；不收集 API Key、自由输入的原文和句子。
4. **中国大陆访问体验**：降低跨境延迟，并解决 Wikimedia 音频在中国大陆可能无法直接访问的问题。

## 2. 推荐部署路线（先省心，再扩容）

### 第一选择：新加坡或香港的轻量云服务器 + Docker Compose + Caddy + PostgreSQL

适合阶段：**小规模公开测试 → 早期用户（几十到几百活跃用户）**。

- **地域**
  - 如果主要支持 DeepSeek、通义千问、Kimi、智谱、MiniMax、SiliconFlow 等中国可用的 AI 服务：**香港**延迟通常更好。
  - 如果还希望支持 OpenAI、Anthropic、Gemini 等国际服务：**新加坡**更稳，因为 OpenAI API 支持新加坡而不支持中国大陆/香港（见 [OpenAI supported countries](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories)）。服务端代理只是技术通道，用户仍需自行遵守各服务商条款。
- **服务器**：2 核 2GB 起步，能跑 Node + PostgreSQL + Caddy + 一个轻量后台任务进程。用户增长后再升到 2C4G/4C8G。
- **价格参考**
  - 腾讯云国际站轻量应用服务器香港 Linux 2C2G 套餐（40GB SSD、20Mbps 峰值、512GB/月流量）约 **6 美元/月**；其他海外地域也有 5 美元/月起套餐（以官网实时价格为准）。来源：[腾讯云轻量应用服务器价格详情](https://www.tencentcloud.com/zh/document/product/1103/47794)。
  - 阿里云海外轻量/ECS 也常有促销；开发者社区有“免备案、40 元/月起”的整理，但属于第三方信息，以阿里云官网为准：[海外服务器价格整理](https://developer.aliyun.com/article/1792559)。
  - 额外成本：域名约几十元/年，备份/对象存储约几元到几十元/月，初期总成本可以控制在 **¥50–¥120/月** 左右（不含用户自己的 AI tokens）。
- **软件栈**
  - Ubuntu LTS + Docker Compose。
  - 应用容器：Node.js 26 应用（后续迁到 PostgreSQL）。
  - 数据库容器：PostgreSQL 16，挂载持久化卷。
  - 反向代理：Caddy，自动申请和续期 HTTPS 证书。
  - 后台任务：先与 Web 同进程/同容器运行，后续独立成 worker（生成文章、出题是 10–30 秒的长请求，不能阻塞 Web 请求）。
  - 备份：每天 `pg_dump` 到本地另一个目录或对象存储，保留 7–30 天。
- **为什么推荐它**：单台服务器、一次 `docker compose up -d --build`、自动 HTTPS，成本低；后续可以把数据库单独托管或加机器，不需要一开始上 Kubernetes。
- **注意**：中国大陆服务器对外提供 Web 服务通常需要 **ICP 备案**，这是把服务器放在香港/新加坡可以暂避的主要原因；如果之后备案完成，再迁回中国大陆可显著降低延迟。备案要求以 [阿里云 ICP 备案说明](https://help.aliyun.cn/zh/icp-filing/basic-icp-service/user-guide/icp-filing-application-overview) 和云厂商最新说明为准。

### 备选路线

| 路线 | 优点 | 风险 / 说明 |
| --- | --- | --- |
| 中国大陆轻量服务器 + 域名 ICP 备案 | 国内用户延迟最低、体验最好 | 需要备案、实名等流程；个人网站备案有内容与主体要求；适合稳定后的阶段 |
| 海外 PaaS（如 Zeabur / Sealos / Railway / Render） | 部署体验傻瓜化，Git 推送即可 | 地域、价格、中国访问速度和数据库限制差异大；长 AI 请求的超时与费用需要测试；不能只看“免费” |
| Vercel / Cloudflare Workers | 开发者体验好、全球边缘节点 | 对中国大陆访问不稳定性较高；数据库/长任务和支付方式可能不友好；不建议作为主要入口 |
| 国内 Serverless（函数计算 + 托管数据库） | 免服务器运维、可弹性 | 函数超时对长 AI 生成不友好，冷启动、计费、备案和厂商绑定需要额外评估 |

### 中国大陆用户相关的两个现实问题

1. **Wikimedia 音频**：当前版本的真人读音来自 `upload.wikimedia.org`，在中国大陆可能很慢或无法访问。v2 应该由服务器（香港/新加坡）**下载并缓存音频文件**，再由自己的域名提供 `/audio/...`，同时保留文件作者、许可证和 Commons 文件页链接。不要在浏览器端直接依赖 Wikimedia 域名。
2. **国际 AI 服务**：不要假设所有用户都能访问所有 AI。建议优先内置并测试 DeepSeek、通义千问（DashScope 兼容接口）、Kimi、智谱、SiliconFlow 等；国际服务作为可选提供方，并明确提示“能否使用取决于用户所在地区和服务商条款”。

## 3. v2 应用架构建议

### 3.1 保持现有前端，先升级后端

当前前端是原生 HTML/CSS/ESM SPA，已具备完整交互，**不建议为了上公网先重写 React/Next.js**。v0.2 实际采用的增量方案：

- Node.js 26 + `node:sqlite`；**每个账号一个独立学习数据库**（复用原单用户 schema），账号/会话/隐私同意/统计在 `auth.db`。这样未改动现有业务路由，也不会发生跨用户查询遗漏。
- 认证/会话：邮箱 + 密码（scrypt 哈希、HttpOnly + Secure + SameSite Cookie），不依赖 Google 登录；登录/注册接口有内存限流。
- 每个账号的数据对外不可见；当前公网版只支持**单实例**，同一数据目录不能启动多个 app 副本。
- 服务器端音频代理：将 Wikimedia 音频下载到本地缓存后由本站提供，避免中国大陆浏览器直接访问 Wikimedia。`audio-cache/` 可丢弃。
- **尚未完成**：PostgreSQL 迁移、按用户 AI 配额/并发限流、后台任务队列（文章生成仍是同步长请求）、邮箱验证/找回密码、用户自助导出/删除。扩容前请先完成这些（尤其是队列与迁移）。

### 3.2 用户自带多种 AI API（v0.2 已实现基础版）

已实现 `backend/src/aiClient.js` 的统一适配层；Base URL 固定在内置服务商表中，不接受用户任意 URL（避免 SSRF）。当前支持 9 家：DeepSeek、通义千问、Kimi、智谱、SiliconFlow、OpenRouter、OpenAI、Anthropic、Gemini。

当前实现细节：

- 用户 Key/模型只保存在浏览器 `localStorage` 或 `sessionStorage`；只对需要 AI 的接口附加到 `X-AI-*` 请求头；
- 服务端在每次 AI 请求的内存中创建临时客户端，不保存 Key、不在错误信息里回显 Key；
- 支持 OpenAI 兼容 JSON 模式、Anthropic Messages、Gemini generateContent；会避免超出服务商输出限制；
- 尚未实现每用户 AI 并发/费用限流、自定义端点、IndexedDB/Web Crypto 加密存储；
- 公共部署时 `server-public.js` 不读取根目录 `API.txt`。

以下为后续扩展时的接口约定：

```text
ChatRequest { messages, jsonMode, temperature, maxTokens }
ChatResponse { content, raw, usage, latencyMs, model, provider }
```

首批支持：

1. **OpenAI 兼容协议**：DeepSeek、通义千问/DashScope、Kimi、智谱、SiliconFlow、OpenAI、OpenRouter 等；
2. **Anthropic Messages API**：需要单独适配 JSON 输出和 system/message 结构；
3. **Google Gemini API**：单独适配 `responseMimeType` 等参数。

关键安全设计：

- **API Key 默认不落服务端数据库**。用户在设置页填写，浏览器只在请求时通过 HTTPS 发给本站代理；服务端仅在内存中转发到所选 AI 服务商，不写日志、不出现在错误信息里。
- 如果提供“记住 Key”，使用浏览器端 `sessionStorage` 或 IndexedDB + Web Crypto 本地加密；并明确说明换设备需要重新填写。
- 不允许任意 URL 直连（避免 SSRF）。若必须支持自定义 OpenAI 兼容端点，只允许 HTTPS、拒绝内网/环回/链路本地 IP、限制跳转。
- 每个用户、每个 IP 做速率限制；AI 调用失败返回可理解的错误码，不把完整响应体（可能包含敏感信息）回显到前端。
- 公共部署时**移除当前服务器级 DeepSeek Key 的使用**：当前 `API.txt` 只适用于自用版，不能替所有用户付费。

### 3.3 扩容路径

1. **当前（v0.2）**：单台香港/新加坡 VPS，Docker Compose = app + Caddy；账号库 + 每用户 SQLite 放在 `./data-public/`；服务器端音频缓存。
2. 用户增长后：把账号库和各用户 SQLite 迁移到 PostgreSQL（按 `user_id` 共享表），app/worker 拆成独立容器；注意 `node:sqlite` 到 Async PostgreSQL 的改造。
3. 长任务队列 + 前端轮询/SSE，避免 AI 生成阻塞 Web 进程。
4. 静态资源和音频放对象存储 + CDN；数据库不需要 CDN；需要多实例时再引入 Redis 或队列；**不要一开始上 Kubernetes**。

## 4. 数据收集与隐私方案

### 4.1 原则

- **提前声明**：首次进入网站在使用前展示一页清晰的中文《隐私与数据收集说明》，并在注册/首次生成前让用户确认。
- **区分“功能必需”与“可选研究数据”**：用户拒绝可选研究数据后仍可正常使用全部学习功能；默认选择应保守，或明确让用户主动勾选。
- **分析数据不包含自由文本**：造句/翻译自由文本、完整 prompt 和自定义主题不进入分析事件；公网版造句/翻译文本不会写入暴露日志。生成/导入的文章属于学习记录，保存在个人学习区，不进入分析事件。
- **不收集密钥**：任何情况下不记录 API Key、Authorization header 或完整第三方响应。
- **最少标识符**：优先用随机匿名 ID（UUID）关联行为；若允许邮箱注册，邮箱只用于登录与找回，不进入分析事件表。
- **保留期限**：例如原始分析事件保留 12 个月，聚合统计长期保留；用户可导出/删除自己的数据。
- **合规提醒**：面向中国大陆公开运营时，需要按《个人信息保护法》和《网络数据安全管理条例》等要求评估告知、同意、跨境传输、删除权和未成年人保护；本文不是法律意见，正式上线前建议在当地咨询专业意见。参考：[网络数据安全管理条例](https://www.gov.cn/zhengce/content/202409/content_6977766.htm)。

### 4.2 建议收集的事件（只收结构和结果）

> v0.2 已实现的事件：`onboarding_completed`、`article_generated`、`word_lookup`、`exercise_submitted`、`article_completed`、`pronunciation_lookup`。下表其余事件为后续约定；`analytics_events` 只记录白名单属性和随机学习者 ID，不记录邮箱或自由文本。

| 事件 | 属性 | 不包含 |
| --- | --- | --- |
| `onboarding_completed` | 粗粒度 CEFR 等级、领域偏好标签 | 姓名、邮箱、具体自测答案原文 |
| `article_generated` | 领域、体裁、场景 key、字数、是否重试、耗时、AI 服务商/模型标识、成功/失败 | 完整 prompt、API Key |
| `word_lookup` | 标准词元 `lemma_id`、是否目标词、是否点击生词 | 所在原句、用户输入 |
| `exercise_submitted` | 题型、正确/错误、分数档、错误标签 | 用户写的句子、翻译原文 |
| `article_completed` | 篇级正确率、用时档、CEFR 变化量、是否完成 | 用户自由文本 |
| `pronunciation_played` | 词元 ID、来源、成功/失败 | — |
| `feature_error` | 错误码、阶段、耗时 | 密钥、完整请求体 |

文章生成中用户自定义主题（如“我的房东”可能包含个人信息）不作为分析事件保存；只在功能数据库中按用户要求保存/删除。

### 4.3 推荐实施顺序

1. 先上线隐私说明页和同意机制（含同意时间、版本号、撤回方式）。
2. 建 `analytics_events` 表（匿名 ID、事件名、时间、JSON 属性）；只写入上表白名单字段。
3. 提供一个用户数据导出/删除入口。
4. 分析在离线脚本或只读副本中做；不要给分析脚本直连生产写权限。

## 5. 推荐实施里程碑

> 当前状态：v0.2 里程碑中已完成账号/会话、每用户隔离、BYOK 多 AI、隐私同意与事件、Docker Compose/Caddy、音频代理。其余为后续工作。

### v0.2 — 公网小规模测试（建议优先）

- PostgreSQL 数据层 + 多用户隔离；
- 邮箱注册/登录与 Cookie 会话；
- AI Provider 适配器 + 浏览器端 API Key 代理（不落库）；
- 隐私说明 + 同意记录 + 匿名行为事件表；
- Docker Compose + Caddy + 每日 Postgres 备份；
- 部署到新加坡/香港轻量 VPS（先香港或新加坡单点）。

### v0.3 — 体验与成本优化

- 后台任务队列，长 AI 请求异步化；
- 读音音频服务端缓存/代理（解决中国大陆访问 Wikimedia 问题）；
- 学习数据导出、账号删除、改进的限流与监控；
- 管理端/离线数据分析脚本（聚合统计，不导出个人数据）。

### v1.0 — 稳定公开版

- 可选托管 PostgreSQL、对象存储 + CDN；
- 多实例部署、健康检查、错误告警；
- 正式隐私政策、用户协议、备案/合规评估（若使用大陆服务器）；
- 多个 AI 服务商的兼容性测试与字段对齐测试。

## 6. 现在（v0.1.0）可以怎么推送到远程仓库

本地 git 已初始化，当前自用版标签是 `v0.1.0`。在有远程仓库（GitHub / Gitee / 自建 Git）后：

```powershell
git remote add origin <你的仓库地址>
git push -u origin main --tags
```

`API.txt`、`data/`、SQLite 数据库和 `.env` 已加入 `.gitignore`，不要强制添加。
