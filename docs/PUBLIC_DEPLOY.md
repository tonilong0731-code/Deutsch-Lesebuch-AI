# 公网版部署指南（v0.2）

当前代码已经包含公网版的基础能力：

- 邮箱 + 密码注册/登录、HttpOnly 会话 Cookie、登录接口限流；
- 每个账号一个独立 SQLite 学习数据库（数据隔离）；
- 用户在浏览器里配置自己的 AI 服务商和 API Key；后端按请求临时转发，不保存 Key；
- 首次登录的隐私说明与同意；可选去标识化学习统计；
- 服务器端代理并缓存 Wikimedia 真人录音（降低中国大陆用户无法访问 Wikimedia 的问题）；
- Git 提交、Dockerfile、docker-compose、Caddy 自动 HTTPS。

> 当前公网版是**单实例 SQLite** 架构，适合早期公开测试；并行扩容或数据库迁移到 PostgreSQL 是下一阶段工作。不要在同一份数据目录上启动多个 app 实例。

## 1. 本地试跑公网版

需要 Node.js >= 22.5（当前环境 v26）。

```powershell
node server-public.js
```

然后打开 `http://127.0.0.1:8080`：

1. 注册账号；
2. 阅读并同意隐私与数据说明（可选去标识化统计）；
3. 填入你自己的 AI 服务商 API Key、选择模型；
4. 进入定级/学习。

本地数据在 `data/public/`：`auth.db`（账号、会话、同意、统计）和 `users/*.db`（每个账号的学习数据）。这些都在 `.gitignore` 中，不会提交到 Git。

公网版本不读取根目录 `API.txt`；不要把站长的 DeepSeek Key 放入公网部署环境。

## 2. 推荐服务器与准备

推荐：**新加坡或香港的轻量云服务器**，2 核 2G 起步；中国大陆用户访问延迟可接受，且不用先办 ICP 备案（如果部署在中国大陆则通常需要备案）。价格参考和地域取舍见 [V2_DEPLOYMENT_PLAN.md](V2_DEPLOYMENT_PLAN.md)。

开始前准备：

- 一台 Linux 服务器（Ubuntu 22.04/24.04 LTS 即可）；
- 一个域名，并把 `A`（以及可选 `AAAA`）记录解析到服务器公网 IP；
- 服务器安全组/防火墙开放 `80/tcp` 和 `443/tcp`；
- 安装 Docker Engine 与 Docker Compose 插件（多数云厂商镜像可在控制台一键安装 Docker；或按官方文档安装）。

## 3. 用 Docker Compose 上线

在服务器上：

```bash
git clone https://github.com/tonilong0731-code/Deutsch-Lesebuch-AI.git
cd Deutsch-Lesebuch-AI

cp .env.example .env
# 编辑 .env，把 DOMAIN=example.com 改为你的真实域名
# 公网版不需要、也不应该填写站长的 DEEPSEEK_API_KEY

docker compose up -d --build
docker compose logs -f app
```

Caddy 会自动申请 HTTPS 证书；证书签发成功后访问 `https://你的域名`。`app` 服务没有直接映射到宿主机端口，所有外部流量经过 Caddy。

常用运维命令：

```bash
docker compose ps
docker compose logs -f app
docker compose logs -f caddy
docker compose restart app
docker compose up -d --build   # 更新代码后重新构建
```

首次运行必须设置 `DOMAIN`；如果只是本机测试 Docker，可保留 `DOMAIN=localhost`（使用 Caddy 的内部证书，浏览器可能提示不受信任）。

## 4. 数据与备份

数据目录：`./data-public/`

- `auth.db`：账号、会话、同意记录、学习分析事件；
- `users/<id>.db`：每个账号独立的学习数据库；
- `audio-cache/`：从 Wikimedia 下载的真人录音缓存（可丢失，会重新下载）。

**备份（简单版，适合个人项目）**：短暂停止 app，打包整个数据目录，再启动 app。

```bash
docker compose stop app
tar -czf "backup-$(date +%F-%H%M).tar.gz" data-public
docker compose start app
```

建议保留最近 7~30 天的备份，并把备份下载到另一台机器或对象存储。不要只依赖服务器的系统盘快照。

> 当前版本没有自动备份/自动清理脚本，建议先手动执行一次并加到计划任务或云厂商的快照计划中。

## 5. 隐私与合规上线前检查

- 修改 `frontend/privacy.html` 中的运营者、联系渠道、实际服务器所在地和生效日期（当前联系渠道使用 GitHub Issues）。
- 确认首次登录时所有用户都要经过隐私说明同意；可选统计必须能由用户拒绝，并且之后可在「隐私」设置里修改。
- 会话 Cookie 在 HTTPS 下为 `Secure + HttpOnly + SameSite=Lax`；不要关闭 `COOKIE_SECURE=1`（本地 HTTP 调试除外）。
- Caddy 已关闭访问日志，减少 IP 等日志收集；如果后续启用日志，请同步更新隐私说明和保留期限。
- 中国大陆服务器通常需要 ICP 备案；部署在新加坡/香港也会涉及跨境传输，请在隐私说明中写明。
- 用户删除/导出数据的入口尚未做成自助页面；目前通过 GitHub Issues 联系处理。上线前请确认你能及时处理这类请求。

## 6. 已知限制与下一步

- **单实例 SQLite**：不支持多副本；用户增长后迁移到 PostgreSQL。
- **没有邮件验证/找回密码**：目前邮箱只作为账号标识；忘记密码只能由运营者处理。早期测试可接受，正式上线前建议补上。
- **生成是同步长请求**：文章生成 10–30 秒，用户量增长后应改为后台任务队列 + 前端轮询/SSE。
- **AI 服务商预设有默认模型，但型号会变化**：用户可以在 AI 设置里修改模型 ID；不同服务商的 JSON 模式/输出限制不同，首次使用请先用小练习测试。
- **国际 AI 服务**：如果部署在新加坡，OpenAI/Anthropic/Gemini 等通常比中国大陆/香港更容易访问；用户仍需自行遵守各服务商条款。优先测试 DeepSeek、通义千问、Kimi、智谱、SiliconFlow 等中国大陆可用服务。
- **密钥安全**：API Key 默认保存在浏览器 localStorage（可选仅本次会话），浏览器扩展、XSS 或公共电脑都可能造成泄露风险；请只使用可撤销/限额的 API Key。
- **自用版仍保留**：`node server.js` 继续使用根目录 `API.txt` 的单用户版本；当前标签 `v0.1.0` 是它的基线。
