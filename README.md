# Deutsch Lesebuch AI

以**德语文章阅读 + 词汇语境反复暴露 + 艾宾浩斯（FSRS）记忆曲线**为核心的本地全栈德语学习应用（不涉及语音，语法为辅），接入 **DeepSeek API**。

## 快速启动

1. 确保根目录 `API.txt` 中保存了有效的 DeepSeek API Key（`sk-...`）；也可以复制 `API.example.txt` 后填写。若想用环境变量，可复制 `.env.example` 为 `.env`，再运行 `node --env-file=.env server.js`。
2. 启动服务（需 Node.js >= 22.5，当前环境为 v26，内置 `node:sqlite`，**零第三方依赖安装**）：
   ```powershell
   node server.js
   ```
   或直接双击 `start.bat`。
3. 浏览器打开：`http://127.0.0.1:3456`

## 核心特性

- **冷启动自适应定级**：5 题快速诊断 + DeepSeek 试读校准短文（点击不认识的词）生成初始 CEFR 等级与薄弱标签。
- **语境规划式文章生成**：
  - 服务端 `contentPlanner` 按“议题领域 × 场景卡 × 体裁（对话/叙事/邮件/公告/新闻/访谈/事实短文）× 交际目的/语域”选择蓝图，自动避开最近的文章、开头、场景和体裁。
  - 传入最近的标题、开头句和目标词旧原句，强制“复习词复现但语境不复现”；生成后还会做重复度校验并带反馈重写一次。
  - 相同到期词会在新的场景和句式中再次出现；`随机`/空主题由系统实际选择未覆盖语境，不再把“随机”字面量发给模型。
- **语境曝光地图**：学习台按“议题 × 体裁”展示覆盖进度；完成阅读并结算后点亮对应格子，点击格子可直接指定下一篇的生成方向。
- **Klexikon 真实阅读**：内置 64 篇 Klexikon 简单德语百科原文（CC-BY-SA-4.0，含来源署名与许可证链接）。在学习台的「Klexikon 真实阅读」标签页里可以搜索、按议题筛选文章，先看摘要预览，再选择「只读原文」或「AI 出题并开始阅读」；导入后有明确的加载状态，已导入文章会排在前面并可直接继续阅读。导入时自动把用户当前词库中出现在原文里的到期词标为目标词，接入 FSRS 暴露结算。
- **真人词典读音**：点击文章中的任意德语单词后，词卡会从 **德语 Wiktionary / Wikimedia Commons** 查找真人录制的发音（优先 MP3 版本），显示“播放真人读音”按钮、作者与许可；默认开启“点词读音”，可在阅读器顶栏开关。查找结果会缓存在本地 SQLite，词库详情页也支持同样的播放。音频流来自 Wikimedia，词条页面随附来源与许可链接。
- **德语专项沉浸阅读器**：
  - `der`（蓝）/ `die`（红）/ `das`（绿）词性色彩系统 + 词尾规律提示 + 复合名词自动拆解。
  - 可分动词跨句识别；对话/访谈文章按 speaker 分段显示。
  - 词块连选模式：自由划存 2~4 词固定搭配并纳入曲线。
- **分层读后练习**：
  - 阅读理解 2~3 题（细节/主旨/推断/说话人意图，带原文依据句和选项洗牌）；
  - 冠词快选（只考主格 der/die/das，校验“zum ___”这类格位错配）、固定搭配与格位填空（接入人工核对的动词+介词词表校验）；
  - 一道两句翻译题（与文章相关但独立的新 mini-scene，禁止照抄文章句子/译文），DeepSeek 一次批改两句，逐句给出修正、分数、错误标签和反馈；
  - 可选微造句批改。
- **双轨暴露 FSRS 结算**：文章中未点查且练习通过的复习词自动记为 `Good` 拉长间隔；点查遗忘词记为 `Again`；词性/搭配/翻译目标词答错记为 `Hard` 并写入 `focus_reason`。阅读理解只影响篇级练习准确率，不连坐具体词。
- **外部德语文本导入**：支持粘贴任意德语新闻或 Klexikon 文本，零 API 消耗即可高亮词库并查词记录。

## 第三方内容与许可

- Klexikon 原文：**CC-BY-SA-4.0**，阅读器内显示署名和来源链接。
- 动词+介词词表：改编自 `kessenma/gemma4-german-tutor-data` 的 A1–B2 子集，**CC-BY-4.0**。
- 词典读音：运行期从德语 Wiktionary / Wikimedia Commons 按需查找，不随项目分发音频；界面显示每个录音的作者、许可和来源链接。
- 详细归属见 `backend/src/data/ATTRIBUTION.md`。

## 运行测试

```powershell
npm test
```

如果 Windows 沙盒环境限制 `node --test` 的子进程管道，可用：

```powershell
node --test --test-isolation=none backend/test/*.test.js
```

## 版本控制与下一版路线

- 当前自用版已建立 Git 仓库并打标签 `v0.1.0`；`API.txt`、`data/`、SQLite 数据库和 `.env` 已在 `.gitignore` 中排除。
- 推送到远程仓库：
  ```powershell
  git remote add origin <你的仓库地址>
  git push -u origin main --tags
  ```
- 下一版（公网多用户、自带多种 AI API、隐私友好的数据分析、经济部署方案）见 [docs/V2_DEPLOYMENT_PLAN.md](docs/V2_DEPLOYMENT_PLAN.md)。
- 上线前使用的隐私与数据收集说明草稿见 [docs/PRIVACY_NOTICE_DRAFT.md](docs/PRIVACY_NOTICE_DRAFT.md)。
