# AI 开发交接上下文（Deutsch Lesebuch AI）

> 将本文件全文（或路径 `c:\antigravity project\Deutsch\HANDOFF_CONTEXT.md`）提供给新 AI，即可无缝继续开发。
> ⚠️ **安全提示**：工作区根目录 `API.txt` 存有用户的真实 DeepSeek API Key，切勿将 Key 明文粘贴到外部对话中。

---

## 0. 最新迭代（已实现，优先阅读）

本轮在上面的 MVP 基础上新增了「内容多样化 + 新题型」：

- **内容规划**：新增 `backend/src/contentPlanner.js`
  - `DOMAINS`（8 个议题领域）× `TEXT_TYPES`（对话/叙事/邮件/公告/新闻/访谈/事实短文）× 24 张场景卡 × register/交际目标。
  - `planArticle()` 服务端选择蓝图；`随机`/空主题不再原样发给模型；自动避开最近文章/体裁/场景；`buildExposureMap()` 生成“议题 × 体裁”曝光地图；`detectDiversityIssues()` 检查重复标题、开头、场景、内容词重合度、目标词旧语境。
  - 文章生成调用（`/api/articles/generate`）会传入 `recent_articles_avoid`、`recent_word_contexts`、`lexicon_hints`、`content_plan`；生成后用 `normalizeGeneratedArticle()` 校验，不合格带反馈重试一次。
- **新题型**：新增 `backend/src/exerciseValidation.js`
  - 阅读理解 `reading_comprehension`（2–3 题，细节/主旨/推断/说话人意图，evidence 必须原文可定位，选项洗牌）。
  - 两句翻译 `translation_task`（恰好 2 句，独立 mini-scene，禁止与文章句子/译文重合）。
  - 冠词题只考主格 der/die/das（拒绝 `zum ___`→`der` 这类错配）；搭配题恰好一个空、4 个不同选项，接入动词+介词词表校验。
  - 新 DeepSeek prompt 6 批改两句翻译（`/api/reader/translation-practice`）；prompt 7 只为真实文章/旧文章补题（`POST /api/articles/:id/generate-exercises`）。
  - `/api/articles/:id/complete` 新增 `comprehension_results`、`translation_result`；阅读理解只影响篇级 `quiz_accuracy`，翻译中确有目标词错误才记 `Hard`。
- **Klexikon 真实阅读**：`backend/src/klexikon.js` + `backend/src/data/klexikonArticles.json`（64 篇，CC-BY-SA-4.0，含 attribution/source_url/license）；`GET /api/klexikon/catalog`、`POST /api/articles/import-klexikon`；导入时用本地词库把命中的用户到期词接入 `target_vocab_ids`，并可选调用 DeepSeek 生成练习。
- **真人词典读音**：新增 `backend/src/pronunciation.js`（`createPronunciationService`），从 `de.wiktionary.org` 页面提取 `{{Audio|...}}` 候选并到 Wikimedia Commons 取元数据/MP3 转码；按标准读音优先、避开地区发音和例句录音。结果缓存在 `pronunciation_cache` 表；`GET /api/pronunciation?term=...` 按需查找，`/api/reader/inspect` 和 `/api/vocab/:lemmaId` 返回已缓存读音。前端阅读器词卡和词库详情页提供“播放真人读音”按钮，默认点词自动播放，可在阅读器顶栏开关；显示作者、许可、Commons 来源链接。真实 API 已实测 `Hund / Miete / spazieren gehen` 返回 CC 许可 MP3。
- **词表资产**：`backend/src/lexicon.js` + `backend/src/data/verbPrepositions.js`（A1–B2 动词+介词词表子集，来源 kessenma/gemma4-german-tutor-data，CC-BY-4.0；归属见 `backend/src/data/ATTRIBUTION.md`）。
- **数据库**：`articles` 新增 `content_plan TEXT NOT NULL DEFAULT '{}'`，`createDatabase()` 中通过 `PRAGMA table_info + ALTER TABLE` 对旧库平滑迁移。
- **前端**：学习台新增语境曝光地图、生成议题/体裁控制、Klexikon 列表；阅读器支持 speaker 对话渲染、阅读理解、两句翻译（批改+参考答案）、AI 补全练习按钮、Klexikon 署名链接。
- **UI 可用性重做（按 frontend-design / redesign-existing-projects / Vercel Web Interface Guidelines）**：
  - 学习台改为“一个主卡片 + 三个来源标签页”：AI 定制阅读 / Klexikon 真实阅读 / 粘贴自己的文本；生成选项收进“高级选项”折叠区，默认只显示清晰的“下一篇规划 + 开始生成”。
  - Klexikon 改为可搜索、按议题筛选、分页显示（每次 12 篇）的文章卡片库；已导入文章排前并可直接继续阅读。点击未导入文章先弹出预览（标题、主题、摘要、署名/许可），再选择“AI 出题并开始阅读”或“只读原文（立即）”；导入时有模态加载状态和错误提示，不再是一长串“导入并出题”按钮。
  - 曝光地图收进右侧“语境覆盖”摘要卡和“查看完整地图”模态框；点击地图格子自动回到 AI 标签并填入规划。Klexikon 导入状态由服务端 `GET /api/klexikon/catalog` 的 `imported / imported_id / read_status / excerpt` 字段提供。
  - 无障碍：skip link、可视 focus-visible、icon button aria-label、tab role/aria-selected、对话框 aria-modal + inert 背景、aria-live 结果计数/提示，prefers-reduced-motion 降级；无中文译文的 Klexikon/导入文章隐藏“查看中文对照”按钮。
- **测试**：新增 `backend/test/contentPlanner.test.js`、`backend/test/exerciseValidation.test.js`、`backend/test/pronunciation.test.js`、`backend/test/aiClient.test.js`、`backend/test/publicServer.test.js`，扩展 `backend/test/api.test.js`（Klexikon、翻译批改、曝光地图、补题、目录导入状态、读音接口）；2026-12 验证时共 **38 个测试通过**。另用真实网络验证了公网版 `GET /api/pronunciation?term=Hund` 返回改写后的代理 URL，且 `/api/pronunciation/audio` 返回 200 audio/mpeg（12,246 bytes）。
  - 在受限 Windows 沙盒里 `node --test` 子进程管道可能报 `spawn EPERM`，使用 `node --test --test-isolation=none backend/test/*.test.js` 可运行全部测试。
- **真实 DeepSeek 验证（已完成一次）**：本地联网环境用真实 API 测试了 ① 对话体裁文章生成（service 领域，2 个说话人、8 段、2 道理解题、3 道冠词、2 道搭配、2 句翻译，全部通过校验，`issues=[]`，约 10 秒）；② 两句翻译批改（返回逐句修正、错误标签与 `target_word_errors`）；③ Klexikon `Erde` 原文出题（3 道理解题、3 道冠词、2 道搭配、2 句翻译，`issues=[]`）。自动化测试仍全部用 Mock，避免 CI 依赖外网。
- **Git 与 v2 规划**：仓库初始化为 `main`，自用基线提交并打标签 `v0.1.0`；`.gitignore` 排除 `API.txt`、`/data/`、`/data-public/`、`.env`、数据库与日志，已添加 `API.example.txt` 和 `.env.example`。远程仓库为 `https://github.com/tonilong0731-code/Deutsch-Lesebuch-AI`；本地 Git 身份为 `Deutsch Lesebuch AI <local@deutsch-lesebuch.local>`（仅本地配置）。下一版公网部署/多 AI/隐私方案在 `docs/V2_DEPLOYMENT_PLAN.md`，实际部署步骤在 `docs/PUBLIC_DEPLOY.md`，隐私说明草稿在 `docs/PRIVACY_NOTICE_DRAFT.md`。

### 公网版 v0.2.0（已实现代码，尚未真实服务器部署）

- **运行入口**：`server-public.js`（`npm run start:public`，默认 `PORT=8080`、`HOST=0.0.0.0`、`PUBLIC_DATA_DIR=./data/public`）；`server.js` 自用版保持不变。公网版不读取 `API.txt`。
- **账号/数据架构**：`backend/src/public/authStore.js` 管理 `auth.db`（users、sessions、consents、analytics_events）；`backend/src/public/publicServer.js` 为每个账号懒创建 `/users/<id>.db`（沿用单用户 schema + seed），因此现有路由无需 user_id 改造；同一数据目录只能单实例运行。邮箱 + 密码（scrypt、timingSafeEqual），HttpOnly/SameSite=Lax/Secure 会话 Cookie（30 天），注册/登录内存限流。
- **隐私**：首次登录必须同意 `PRIVACY_VERSION=2026-12-15`；可选统计 opt-in，`recordAnalyticsEvent` 只白名单字段且用随机 `public_id`；已埋点 `onboarding_completed / article_generated / word_lookup / exercise_submitted / article_completed / pronunciation_lookup`。公网版创建 app handler 时传 `persistUserText: false`，造句/翻译原文不写入暴露日志；统计事件保留约 12 个月（启动时清理）。错误信息/日志不输出 API Key。
- **多 AI BYOK**：`backend/src/aiClient.js` 支持 DeepSeek、通义千问、Kimi、智谱、SiliconFlow、OpenRouter、OpenAI、Anthropic、Gemini；固定 Base URL，OpenAI 兼容/Anthropic/Gemini 三种协议，JSON 解析、重试、key 脱敏、输出 token 限制。`backend/src/public/aiProxy.js` 用 AsyncLocalStorage 按请求读取 `X-AI-Provider / X-AI-API-Key / X-AI-Model` 并创建临时客户端；Key 不落库。前端 `frontend/js/aiConfig.js` 存 localStorage 或 sessionStorage；`api.js` 只对 AI 接口加这些请求头。
- **前端公网流程**：`auth.js`（登录/注册）、`privacy.js`（首次同意/隐私设置切换统计）、`aiSettings.js`（选服务商、Key、模型、是否记住）、`main.js` 增加 boot 门禁（登录 → 隐私 → AI → 定级/学习）；`header.js` 增加用户邮箱、隐私、AI 设置、退出。`frontend/privacy.html` 为正式说明页；`styles.css` 新增 public/auth/consent/ai/legal 样式。自用模式仍走 `health.authRequired=false` 的原流程。
- **音频代理**：公网版在 `publicServer.js` 把 Wikimedia 音频 URL 改写为 `/api/pronunciation/audio?target=...`，需登录+同意，服务端下载到 `data/public/audio-cache/` 后由本站提供（只允许 `upload.wikimedia.org/wikipedia/commons/` 的音频，防 SSRF/开放代理）。CSP 已允许同源 media。
- **部署文件**：`Dockerfile`（node:26-slim）、`docker-compose.yml`（app + Caddy，无 Postgres）、`deploy/Caddyfile`（自动 HTTPS、禁用访问日志）、`.dockerignore`、`.env.example` 增加公网 DOMAIN；运维/备份/已知限制见 `docs/PUBLIC_DEPLOY.md`。
- **未完成/限制**：单实例 SQLite；没有 Postgres 迁移、后台任务队列、邮箱验证/找回密码、自助导出/删除、每用户 AI 配额；国际 AI 服务地区可用性由用户自行确认。

---

## 1. 用户原始需求与产品定位

- **核心目标**：打造一款以**德语文章阅读 + 词汇习得**为核心、**语法为辅**、**不涉及语音/听力/口语**的德语学习 App。
- **AI 能力**：接入 **DeepSeek API**（`deepseek-chat`，JSON Mode），支持初次使用定级与后续动态评估，并按学习者当前水平生成定制阅读内容。
- **记忆机制**：结合**艾宾浩斯遗忘曲线（FSRS）**与**语境反复暴露（Contextual Exposure）**，帮助学习者记住德语词汇的**词性（`der/die/das`）、固定搭配、格位与使用方法**。
- **数据持久化**：所有学习痕迹（文章、查词原句、FSRS 状态、练习错题）持久化存入本地数据库，支持不断重复复习与历史回溯。

---

## 2. 架构演进与关键技术决策

1. **原本构想（路线 B）**：FastAPI + SQLModel/SQLite + `py-fsrs` + `spaCy` + React/Vite。
2. **实际落地调整**：
   - 检查本机环境发现 **未安装 Python**，但已安装 **Node.js v26.1.0**（内置 `node:sqlite`、`fetch`、`node:test`、`node:http`）且 `npm` 无法在离线沙盒中联网装包。
   - 因此当前 MVP 采用 **零外部依赖的 Node.js 26 + SQLite (`node:sqlite`) + 原生 ES Modules 前端 SPA**，双击 `start.bat` 或运行 `node server.js` 即可在 `http://127.0.0.1:3456` 立即运行。
   - 如后续需要迁回 Python FastAPI 或迁移前端到 React/Vite，可按当前模块边界平滑替换；若继续保持零依赖 Node 架构，可直接在此基础上迭代。

---

## 3. 当前项目文件清单（已实现并可运行）

工作区根目录：`c:\antigravity project\Deutsch`

| 文件路径 | 职责说明 |
| :--- | :--- |
| `API.txt` | DeepSeek API Key（`sk-...`，1 行文本，代码通过 `config.js` 读取） |
| `package.json` | ESM 配置与 `npm test` / `npm start` 脚本 |
| `server.js` | 服务启动入口：初始化 SQLite、导入种子词库、启动 HTTP 服务（默认 `127.0.0.1:3456`） |
| `start.bat` | Windows 一键启动脚本（打开浏览器 + 运行 `node server.js`） |
| `README.md` | 快速启动与功能说明 |
| `backend/src/config.js` | 读取 `API.txt` / 环境变量，提供端口与 `data/deutsch.db` 路径配置 |
| `backend/src/db.js` | `node:sqlite` Schema 定义与 CRUD 封装（5 张核心表） |
| `backend/src/seedData.js` | 预置 62 个精选 Goethe A1–B1 德语词条（含词性/复数/三态/可分标志/搭配）+ 5 题冷启动快测题库 `PLACEMENT_QUIZ` |
| `backend/src/fsrs.js` | 纯 JS 实现 FSRS v4.5/v5 调度器（`scheduleReview`, `forgettingCurve`, `computeFamiliarityLevel`） |
| `backend/src/germanNlp.js` | 段落/句子分词、形态学词干匹配、可分动词跨句双向配对（含 `plural_or_forms` 不规则变化索引）、复合名词拆解、词尾词性规律提示 |
| `backend/src/deepseek.js` | `DeepSeekClient` 封装 5 套结构化 JSON Prompt（含重试与 JSON 清洗） |
| `backend/src/app.js` | 全部 HTTP API 路由、双轨暴露结算逻辑、静态前端托管 |
| `backend/test/fsrs.test.js` | FSRS 算法单元测试 |
| `backend/test/germanNlp.test.js` | 德语分词、可分动词、过去分词、复合词拆解单元测试 |
| `backend/test/api.test.js` | 使用 Mock DeepSeek 的完整端到端 HTTP 集成测试 |
| `frontend/index.html` | 单页应用入口 |
| `frontend/styles.css` | 暖色阅读纸风格样式与 `der`(蓝)/`die`(红)/`das`(绿)/`Chunk`(紫) 视觉编码系统 |
| `frontend/js/api.js` | 前端 API 请求封装 |
| `frontend/js/state.js` | 轻量状态管理与 Toast/词性徽章工具 |
| `frontend/js/main.js` | 视图路由与键盘快捷键绑定 |
| `frontend/js/components/header.js` | 顶部导航栏、CEFR 等级胶囊、API 连接状态指示 |
| `frontend/js/components/onboarding.js` | 两段式冷启动：5 题快测 + DeepSeek 试读短文（点击标记生词）+ 诊断结果页 |
| `frontend/js/components/dashboard.js` | 今日学习台：能力指标、到期词预览、生成 i+1 文章/顽固词故事、外部德语文本导入、历史文章列表 |
| `frontend/js/components/reader.js` | 双栏阅读器：辅助/纯净模式切换、词性色点、2-click 词块连选、右侧常驻语境词卡与痕迹时间轴、微语法、冠词/搭配微练习、DeepSeek 造句批改、FSRS 结算 |
| `frontend/js/components/vocabVault.js` | 词库筛选（全部/到期/顽固词/词性弱/词块）、词条痕迹详情弹窗、极速刷词模式（键盘 `1/2/3` 选词性、`1~4` FSRS 评分） |

---

## 4. 数据库 Schema 与核心机制

### 5 张 SQLite 核心表（`backend/src/db.js`）
1. `user_profile`：保存 `onboarded`、`cefr_score`（`1.0~6.0`）、`cefr_label`、`estimated_vocab_count`、`weak_grammar_tags`、`topic_preferences`、`total_words_read`、`articles_completed`。
2. `vocab_dictionary`：全局词元词典缓存（主键 `lemma_id = "<lemma>::<pos>"`），存 `gender`、`plural_or_forms`、`is_separable`、`separable_prefix`、`separable_stem`、`cefr_level`、`freq_rank`、`meaning_zh`、`collocations`、`sample_sentences`。
3. `user_vocab_state`：用户个人 FSRS 曲线状态（`fsrs_state`, `fsrs_stability`, `fsrs_difficulty`, `reps`, `lapses`, `next_review_at`, `exposure_count`, `lookup_count`, `gender_correct/total`, `collocation_correct/total`, `is_stubborn`, `focus_reason`）。
4. `articles`：生成的文章与外部导入文本归档（`mode`: `standard` | `stubborn_story` | `imported`），存带 Token 标注的 `paragraphs`、`vocab_in_context`、`micro_grammar_notes`、`memory_anchors`、`exercises`、`settlement_summary`。
5. `exposure_logs`：细粒度学习痕迹流水表，记录每次 `CLICK_LOOKUP` / `PASSIVE_READ_GOOD` / `QUIZ_GENDER_*` / `QUIZ_COLLOC_*` / `SENTENCE_PRACTICE` / `FLASHCARD_REVIEW` / `CHUNK_SAVED` 及其当时遇到的 `context_sentence`。

### 双轨暴露结算规则（`POST /api/articles/:id/complete`）
- 本篇目标词在阅读中 **未点击查词** 且微练习无误 → 结算为 `Rating.Good`（延长下次复习间隔）。
- 阅读中 **点击查词**（且未点“其实我认识”撤回） → 结算为 `Rating.Again`（缩短间隔，累计 `lapses >= 2` 自动标为 `is_stubborn`，后续高频复现或进入顽固词故事）。
- 未点查但 **词性/搭配练习答错** → 结算为 `Rating.Hard`，写入 `focus_reason` 提示 DeepSeek 在下次生成文章时重点展示该词的冠词或介词搭配。
- 根据点击率 `lookupRate`、练习准确率与体感评分（`too_hard` / `just_right` / `too_easy`）动态微调 `cefr_score`。

---

## 5. HTTP API 清单（`backend/src/app.js`）

- `GET /api/health`、`GET /api/dashboard`、`PUT /api/profile`
- `GET /api/onboarding/quiz`、`POST /api/onboarding/calibration`、`POST /api/onboarding/complete`
- `POST /api/articles/generate`、`POST /api/articles/import`、`GET /api/articles/:id`、`DELETE /api/articles/:id`、`POST /api/articles/:id/complete`
- `POST /api/reader/inspect`、`POST /api/reader/chunk`、`POST /api/reader/sentence-practice`
- `GET /api/vocab`、`GET /api/vocab/:lemmaId`、`POST /api/vocab/review`、`POST /api/vocab/:lemmaId/toggle-stubborn`

---

## 6. 当前测试状态与下一步待办

### 已验证状态
- `node --test backend/test/*.test.js`：**9/9 全部通过**（`fsrs.test.js` 4 项、`germanNlp.test.js` 4 项、`api.test.js` 1 项完整端到端生命周期，其中 DeepSeek 为 Mock）。
- 全部 19 个 `.js` 文件通过 `node --check` 语法检查。
- 临时数据库启动 `server.js` 冒烟测试 `/api/health`、`/api/dashboard`、`/` 均正常响应。
- ⚠️ **未测试项**：由于之前在离线沙盒内开发，尚未在真实外网环境下用 `API.txt` 实测 DeepSeek 返回稳定性与真实生成文章效果。

### 建议新 AI 接手后的优先任务
1. **真实 DeepSeek 联调与 Prompt 调优**：在本地有网环境启动 `node server.js`，走一遍 Onboarding → 生成文章 → 点词兜底 → 造句批改 → 顽固词故事，检查真实 JSON 返回字段对齐情况（如 `surface_forms_used` 与文章分词匹配率）。
2. **扩充免费开源本地德语资源底座**（此前已规划但尚未导入数据）：
   - 接入开源名词库（如 `german-nouns` 数据集 / Kaikki.org Wiktionary German 导出）批量导入高频词到 `vocab_dictionary`，消除 AI 词性/复数幻觉并实现离线查词 0 Token。
   - 导入歌德学院（Goethe A1–B1）词表与词频排名（如 DeReWo / Leipzig Corpora），按词频与考纲科学推送新词。
   - 接入 Tatoeba 德语例句库与 OpenThesaurus 同义词库，在右侧词卡与详情弹窗中展示更多真实世界例句和同义词网络。
3. **体验增强**：
   - 增加“每完成 5 篇文章自动调一次 DeepSeek 复盘 `weak_grammar_tags`”的周期评估接口。
   - 增加 Clozemaster 风格的独立语法挖空流（介词、形容词词尾变化专项训练）。
   - 修复或增强阅读器中对已有搭配词块（`Chunk`）的高亮渲染，以及支持一键编辑/修改词条中文释义。
