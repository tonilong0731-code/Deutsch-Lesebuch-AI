# Deutsch Lesebuch AI

以**德语文章阅读 + 词汇语境反复暴露 + FSRS 记忆曲线**为核心的德语学习应用，支持两种运行方式：

- **自用版（v0.1.0 标签）**：本地单用户，使用根目录 `API.txt` 的 DeepSeek Key。
- **公网版（v0.2.0）**：多用户注册登录、每人独立学习数据、用户自带多种 AI API Key、隐私声明的首次同意、去标识化学习统计、Docker + Caddy 部署。

> 当前公网版使用单实例 + 每用户独立 SQLite，适合早期公开测试；扩容路线见 [docs/V2_DEPLOYMENT_PLAN.md](docs/V2_DEPLOYMENT_PLAN.md)。

## 快速启动

需要 Node.js >= 22.5（当前环境 v26，内置 `node:sqlite`，**零第三方依赖安装**）。

### 本地自用版

1. 在根目录 `API.txt` 填写有效的 DeepSeek API Key（可复制 `API.example.txt`）；或使用环境变量。
2. 启动：
   ```powershell
   node server.js
   ```
   或双击 `start.bat`。
3. 打开 `http://127.0.0.1:3456`。

若想用 `.env`，先复制 `.env.example` 为 `.env`，再运行 `node --env-file=.env server.js`。

### 公网版（本地试跑）

```powershell
node server-public.js
```

打开 `http://127.0.0.1:8080`：注册账号 → 同意隐私说明 → 在「AI 设置」填写自己的 AI 服务商 API Key。公网版**不读取** `API.txt`，数据在 `data/public/`。详细部署步骤见 [docs/PUBLIC_DEPLOY.md](docs/PUBLIC_DEPLOY.md)。

### 公网版（Docker Compose 部署）

```bash
cp .env.example .env
# 把 .env 里的 DOMAIN 改成你的域名，并先把域名解析到服务器 IP
docker compose up -d --build
```

- 数据持久化在 `./data-public/`；
- Caddy 自动申请 HTTPS；
- 详见 [docs/PUBLIC_DEPLOY.md](docs/PUBLIC_DEPLOY.md)。
- 当前版本没有自动数据库备份/导出删除功能；备份方式和已知限制见部署指南。

## 公网版特性（v0.2）

- **账号与数据隔离**：邮箱 + 密码注册登录，scrypt 密码哈希，HttpOnly + SameSite 会话 Cookie；每个账号一个独立 SQLite 学习库，账号数据存于 `auth.db`。
- **用户自带 AI（BYOK）**：不再共享站长 Key；支持固定端点的 9 家服务商：
  - DeepSeek、通义千问（DashScope）、Kimi（Moonshot）、智谱 GLM、SiliconFlow、OpenRouter、OpenAI、Anthropic Claude、Google Gemini。
  - API Key、模型只保存在浏览器 `localStorage` 或 `sessionStorage`（可选仅本次会话）；只对 AI 请求附带 `X-AI-*` 请求头，由本站后端临时转发给所选服务商，不写入数据库、不在错误信息里回显。
  - 只使用服务端内置 Base URL，不接受用户任意 URL，避免 SSRF。
- **隐私优先**：
  - 首次登录必须先阅读并同意 [隐私与数据收集说明](frontend/privacy.html)；
  - 可选去标识化学习统计（默认不勾选），写入前只保留白名单字段，不包含邮箱、API Key 或自由文本；
  - 公网版不把造句/翻译原文写入暴露日志；
  - 登录后可在「隐私」设置里重新打开/关闭可选统计。
- **真人读音服务器代理**：公网版会把 Wikimedia 音频下载缓存到服务器本地，再通过本站 `/api/pronunciation/audio` 提供，避免中国大陆浏览器直接访问 Wikimedia 可能失败；音频缓存位于 `data/public/audio-cache/`，可丢弃重建。
- **部署友好**：Dockerfile + docker-compose + Caddy 自动 HTTPS；Caddy 默认关闭访问日志；账号登录接口有简单限流。
- 学习功能沿用自用版：内容规划、Klexikon、阅读理解、两句翻译、真人读音、FSRS 等。

## 自用版特性

- **冷启动自适应定级**：5 题快速诊断 + 试读校准短文（点击不认识的词）生成初始 CEFR 等级与薄弱标签。
- **语境规划式文章生成**：服务端 `contentPlanner` 按“议题领域 × 场景卡 × 体裁 × 交际目的/语域”选择蓝图，自动避开最近的文章、开头、场景和体裁；生成后带反馈校验重试。
- **语境曝光地图**：学习台按“议题 × 体裁”展示覆盖进度；点击地图格子可指定下一篇方向。
- **Klexikon 真实阅读**：内置 64 篇 Klexikon 简单德语百科原文（CC-BY-SA-4.0）；搜索、议题筛选、预览、只读导入或 AI 出题导入；自动接入命中词库的到期词。
- **真人词典读音**：点击德语单词查看真人录音（德语 Wiktionary / Wikimedia Commons，优先 MP3）、作者与许可；可在阅读器开关自动读音；词库详情页也可播放。音频元数据缓存在 SQLite。
- **德语专项阅读器**：der/die/das 词性颜色、词尾规律、复合名词拆解、可分动词识别、对话 speaker 显示、词块连选。
- **分层读后练习**：阅读理解、主格冠词、固定搭配、动词+介词、两句翻译、可选微造句批改。
- **双轨暴露 FSRS 结算**：Good/Hard/Again 调度与错误标签。
- **外部文本导入**：粘贴任意德语文本，零 API 消耗查词记录。

## 第三方内容与许可

- Klexikon 原文：**CC-BY-SA-4.0**，阅读器内显示署名和来源链接。
- 动词+介词词表：改编自 `kessenma/gemma4-german-tutor-data` 的 A1–B2 子集，**CC-BY-4.0**。
- 词典读音：运行期从德语 Wiktionary / Wikimedia Commons 获取；公网版会缓存文件并由本站代理，界面显示录音作者、许可和来源链接。音频不随仓库分发。
- 详细归属见 [backend/src/data/ATTRIBUTION.md](backend/src/data/ATTRIBUTION.md)。

## 运行测试

```powershell
npm test
```

如果 Windows 沙盒环境限制 `node --test` 的子进程管道，可用：

```powershell
node --test --test-isolation=none backend/test/*.test.js
```

## 版本控制

- 当前公网版版本号 `0.2.0`；自用版基线保存在标签 **`v0.1.0`**。
- `API.txt`、`data/`、`data-public/`、SQLite 数据库和 `.env` 已在 `.gitignore` 中排除。
- 远程仓库：https://github.com/tonilong0731-code/Deutsch-Lesebuch-AI

## 文档

- [公网版部署指南](docs/PUBLIC_DEPLOY.md)
- [v2 部署、多 AI 与隐私规划](docs/V2_DEPLOYMENT_PLAN.md)
- [隐私说明草稿](docs/PRIVACY_NOTICE_DRAFT.md)
- [开发交接上下文](HANDOFF_CONTEXT.md)
