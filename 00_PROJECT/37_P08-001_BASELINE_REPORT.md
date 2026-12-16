# P08-001 项目基线检查及文档修正报告

> 执行日期：2026-12-16（北京时间）｜ 执行者：豆包工作（Windows 本地环境）｜ 仓库：`zhangshuaibing01/AI-1`（唯一范围）

## 1. 执行能力确认

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| GitHub 仓库读取 | 可用 | GitHub OAuth MCP + 匿名 tarball 下载到本地 |
| 源码修改 | 可用 | 本地编辑后经 GitHub MCP 写入开发分支 |
| Git 提交 | 部分可用 | 本机无 `git` / `gh`；通过 GitHub MCP `create_branch` / `push_files` 生成提交，无本地 commit 对象 |
| GitHub Actions 检查 | 可用 | GitHub REST API 匿名读取 run / job 结论 |
| 生产环境只读检查 | 可用 | HTTPS 匿名探测（健康检查、路由门禁、静态资源） |
| AI-1 MCP 调用 | 不可用 | 本环境无 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN`；需用户签发一次性令牌 |
| 领星 MCP 调用 | 不可用 | 本环境未配置领星 MCP 连接 |
| 本地测试环境 | 可用 | Node v22.23.2 / npm 10.9.8；`npm ci`、`typecheck`、`vitest` 可运行 |
| 生产 D1 / 管理员会话 | 不可用 | 无 Cloudflare 凭证、无管理员密码或会话 |

## 2. 基线核实（2026-12-16 10:27–10:55 北京时间）

| 项 | 实际值 | 结论 |
| --- | --- | --- |
| `main` HEAD | `6f609eb1f6fce446c35c8616b741eeee43deccd4`「Release AI-1 0.8.0 unified operations workspace (#1)」2026-12-16T01:59:45Z | 与上一轮核对一致 |
| 生产版本 | `GET /api/health` → 200 `{"service":"ai-1","version":"0.8.0","status":"ok","database":"ok"}` | 0.8.0 已上线 |
| CI（HEAD） | run 49697554708「CI」`6f609eb` success；此前 `171d90a`、`c60fbcc` 均 success | 通过 |
| 生产验证 | `deploy/ai1-080-6f609eb` 分支 `e2c15b3`「Verify live ai-1 0.8.0」success（run 49698071690）；`3d9576e` publish 失败、`330c78f` verify 失败为中间过程 | 通过，但脚本不在 `main` |
| Worker 配置 | `wrangler.jsonc`：name `ai-1`，main `src/index.ts`，assets `./public`，D1 `ai-1-db`（`6fb414f4-d9e8-4ab6-8b1d-071c8a3f3232`），routes `ai-1.sorilo-uk.com`，`APP_VERSION=0.8.0`，`APP_ENV=production` | 一致 |
| Cron | `*/15 * * * *`、`15 1 * * *` | 未变化 |
| 数据库迁移 | `05_DATA/migrations/` 共 11 个：`0001`–`0011`，最新 `0011_p06_002_live_mcp.sql`；0011 之后无新增迁移 | 与已知基线一致 |
| 十二项导航 | `public/workspace.js` 列出 12 项 + `/ai` 账号入口 | 已上线 |
| MCP 网关 | 代码 `src/gateway.ts` 隐藏 `lingxing_help` / `lingxing_search` / `lingxing_action` / `lingxing_approval_status` / `ai1_live_product`，直调返回 `-32010 LINGXING_PROXY_DISABLED`；生产匿名 `GET /mcp` 405、`POST /mcp` 401 | 门禁在代码与匿名层有效；四身份实测待令牌 |
| 其他站点 | `https://1122.sorilo-uk.com/` → 200 | 未受影响 |
| 本地复核 | `npm run typecheck` 通过；`npm test` → 15 文件 146 passed、2 skipped（`business-ui.test.js` 浏览器用例，需 Chrome） | 通过 |

### 分支与工作流

| 类型 | 现状 |
| --- | --- |
| `main` 分支 | HEAD `6f609eb`；`.github/workflows/` 仅 `ci.yml`、`deploy.yml` |
| 其他分支（不删除，仅登记） | `v2/operations-foundation`(`171d90a`)、`release/design-studio`(`b9f6638`)、`review/twelve-designs`(`35858bf`)、`check/studio-assets`(`7a8f884`)、`deploy/studio-3af94d8`(`1c2ac0f`)、`deploy/ai1-080-6f609eb`(`e2c15b3`) |
| 临时分支依赖 | `release080.yml`（「Verify live ai-1 0.8.0」）仅存在于 `deploy/ai1-080-6f609eb`，`main` 上没有对应 workflow |

### 生产验证工作流审查

- 原 `release080.yml` 只做只读 HTTP 校验（`/api/health` 版本与 D1、旧 `/studio/N.html` 302、`/studio/*.js` 410、登录页与静态资源），无 secrets、无写入、无部署动作，安全性可接受。
- 问题：它依赖临时分支 `deploy/ai1-080-6f609eb`，主分支合入/删除该分支后就会失效；且 `main` 的 `ci.yml` 只验证构建，不验证生产。
- 处理：在开发分支新增 `.github/workflows/verify-production.yml`，仅 `workflow_dispatch` 手动触发，`permissions: contents: read`，`if: github.repository == 'zhangshuaibing01/AI-1'`，输入 `expected_version`（默认 `0.8.0`）；只做匿名只读校验（health、302/405/401 门禁、静态资源、12 个旧 studio 页面下线），不包含任何 secrets 或写操作。后续由用户审阅 PR 后决定是否合入。
- 未删除任何历史分支；未触发生产部署。

## 3. 文档一致性检查与修正

| 文档 | 发现的不一致 | 已做的修正 |
| --- | --- | --- |
| `README.md` | 顶部写「当前版本 0.6.0」「当前阶段 P06-001」；「当前未完成」仍写管理员密码需 `SETUP_TOKEN`、领先 MCP 未适配等旧状态；MCP 段仍写「外部 AI 不保存领星密钥，统一由 AI-1 转发」 | 版本改为 `0.8.0`（HEAD `6f609eb`）；新增「当前状态（0.8.0）」；重写「当前未完成（2026-12-16 核对）」；MCP 段改为 P07-002 后领星代理已下线，补充十二页审计与基线文档入口 |
| `00_PROJECT/05_PROGRESS.md` | 头部仍为「2026-12-15（P07-002）／当前线上版本 0.7.2」；总体状态 H 行写 0.7.2；已完成功能写「MCP 32 工具」「101 项单测」；在线验证仍为 2026-12-15 的 0.7.0 数据 | 头部改为 2026-12-16 / 0.8.0 / `6f609eb`；H 行改 0.8.0；工具数改为只读 14 / 读写 27 并注明下线的 5 个工具；新增「线上验证（2026-12-16）」与「P08-001」章节（含本地复核结果与口径） |
| `00_PROJECT/09_HANDOVER.md` | 头部与 §1 仍为 0.7.2；无 0.8.0 入口说明与 P08 文档入口 | 头部与 §1 改为 0.8.0 / `6f609eb` / 迁移 0011 / Cron；新增 §1.1「0.8.0 现状（2026-12-16 核对）」；补充 P08 文档入口与 verify-production 说明 |
| `CHANGELOG.md` | 顶部从 0.6.0 起排，0.8.0 只在文末有一条两行短记；无正式 0.8.0 条目 | 顶部新增 `## [0.8.0] - 2026-12-16` 正式条目（新增 / 变更 / 已知限制）；未删除任何历史记录 |

其余文档（`29_V2_IMPLEMENTATION_PLAN.md`、`34_V2_EXECUTION_REPORT.md`、`35_V2_SCENARIOS.md`、`36_DESIGN_STUDIO.md`）为阶段性记录，保留历史原文，仅在 `05` / `09` 中补充入口与现状说明，未改动其历史结论。

## 4. 本轮变更

- 修改：`README.md`、`00_PROJECT/05_PROGRESS.md`、`00_PROJECT/09_HANDOVER.md`、`CHANGELOG.md`
- 新增：`00_PROJECT/37_P08-001_BASELINE_REPORT.md`、`38_P08-002_12PAGE_AUDIT.md`、`39_P08-003_REAL_DATA_CHECK.md`、`40_P08-004_MCP_PERMISSION_CHECK.md`、`.github/workflows/verify-production.yml`
- 提交：开发分支 `docs/p08-001-baseline-audit`，PR 见最终汇报
- 测试：本地 `npm run typecheck` 通过；`npm test` 146 passed / 2 skipped

## 5. 未完成项（如实记录）

1. 生产登录态验收与 D1 业务计数复核：本环境无管理员密码 / 会话，无法读取 `/api/overview`、产品数、知识库、计划、任务行数。
2. 生产四身份 MCP 实测：无 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 与管理员会话。
3. 豆包客户端连接器的真实读写调用本轮未复测。
4. 上一轮未决的 `28_P07-002`（GitHub 有、本地缺）与 `29_P07-003`（本地有、远端 404）归档差异不在本轮范围，未处理。