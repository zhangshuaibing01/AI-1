# 交接说明

> 更新：2026-12-16（P08-005-A 开发中 / 自动化执行规范）｜ 线上 `0.8.0`｜ 生产发布 Commit `350451d`｜ `main` HEAD `350451d`｜ 架构基线 ARCH-001 V1.0 + V2 十二页矩阵

## 0. 自动化开发执行规范（2026-12-16 永久生效，详见 AGENTS.md 第九节）

- **分工**：用户负责确定目标、提供必要授权及重大决策；AI 负责实际操作、开发、测试、修复、提交和结果汇报。不得将 AI 降级为只提供操作说明、要求用户逐步手动执行的工具。
- **授权范围内直接执行**：读仓库/文档、建分支、改源码/文档、Git、Push、创建/更新 PR、跑测试、查 GitHub Actions、分析失败日志、修复测试失败、只读生产验证、更新进度与交接记录，均由 AI 自动连续执行，不逐项申请、不要求用户手动点按钮。
- **连续执行**：按任务路线连续推进；遇局部阻塞继续执行不受影响的任务。
- **仍需单独授权的边界**：未授权 main 合并、正式生产部署、生产数据库迁移、生产数据删除/修改、Cloudflare Secrets 修改、新增付费服务或超预算、模型 API Key 等敏感凭证配置、重大架构变更、其他不可逆或高风险操作。
- **平台强制确认**：如 GitHub / 豆包平台自身要求用户确认，必须明确说明是平台限制，不得绕过，也不得说成开发流程主动要求人工操作。

## 1. 当前系统

- 生产：<https://ai-1.sorilo-uk.com/>
- MCP：<https://ai-1.sorilo-uk.com/mcp>（POST，Bearer；GET 405）
- 健康检查：`/api/health` → `version=0.8.0`、`database=ok`
- Worker：`ai-1`；D1：`ai-1-db`（生产）/ `ai-1-test-db`（测试）；迁移：生产 `0011`（共 11 个），仓库 `05_DATA/migrations` 已新增 `0012`（未应用生产）
- GitHub：`zhangshuaibing01/AI-1`，`main`
- Cron：`*/15 * * * *`（任务调度）＋ `15 1 * * *`（每日运营同步，默认关闭）

## 1.1 0.8.0 现状（2026-12-16 核对）

- 统一十二项业务导航：`public/workspace.js`；登录后入口 `/`，旧 `/studio/N.html` 302 到正式路由，`/studio/*.js` 410，原型归档 `00_PROJECT/studio-archive`。
- V2 第一批 / 第二批已合入 `main`：`src/live-identity.ts`（`selectLiveRow` / `completeSum` / `usablePage`）；产品详情按需读取广告 / 关键词与贡献毛利、90 天库存情景（`public/scenario-math.js`）；计划重算生成新版本不覆盖旧版。
- 生产验证：CI `6f609eb` success；`Verify live ai-1 0.8.0`（`deploy/ai1-080-6f609eb` / `e2c15b3`）success；`Verify production (read-only)` Run #1（[run 49711405701](https://github.com/zhangshuaibing01/AI-1/actions/runs/49711405701)，Success，2026-12-16）已由用户手动触发通过。
- 口径：生产发布 Commit 与当前 main HEAD 分别记录；验收记录单独记录，不得用部署证据替代验收结论。
- **P08-UI-001 永久规范（最新，接手先读）**：`42`–`50`、`page-registry.json`、[51 实施报告](51_P08-UI-001_IMPLEMENTATION_REPORT.md)；开发分支 `feature/p08-ui-001`（基线 `feature/p08-005-a`），禁止未经授权合并 main/部署。
- 原接手必读：[37_P08-001 基线报告](37_P08-001_BASELINE_REPORT.md)、[38_P08-002 十二页审计矩阵](38_P08-002_12PAGE_AUDIT.md)、[39_P08-003 真实数据检查](39_P08-003_REAL_DATA_CHECK.md)、[40_P08-004 MCP 权限复核](40_P08-004_MCP_PERMISSION_CHECK.md)、[41_P08-005-A 实施记录](41_P08-005-A_IMPLEMENTATION.md)。
- 生产验证长期机制：`.github/workflows/verify-production.yml`（只读、手动触发、无密钥）已随 P08-001 分支提交；主分支仍保留 `deploy.yml` 手动部署流程。

## 1.2 P08-005-A 开发中状态（2026-12-16）

- PR [#5](https://github.com/zhangshuaibing01/AI-1/pull/5)：`feature/p08-005-a` → `main`，未合并、未部署、未应用生产迁移。
- 已完成：A00 架构决策文档；A01 统一身份授权基础；A02 模型适配层（openai-chat / anthropic-messages / gemini-generate，五供应商官方白名单）；A03 配置/密钥/连接测试/启用停用/回滚 API；A04 对话/用量/预算 API；A08 部分（单元测试、TypeScript、构建、SQLite 迁移验证）。
- 前端补充（同分支后续提交，当前 head 以 GitHub 为准）：第 12 页 `public/model-config.html/js` 模型配置中心（配置/掩码密钥更换回滚/连接测试/启停/默认/用量/未映射店铺审计）；第 11 页 `public/model-chat.js` 内置模型独立助手面板（区分模式、多轮、取消、费用展示，失败不回退规则回复）；`public/ai.html` 模型配置链接改 `/model-config.html`。
- 未完成：A05 真实数据标准化、A06 内置 AI 只读业务工具、A07 分析与草案生成、第 02 页商品选择/授权身份上下文联动、真实模型最小调用、浏览器 UI 测试（缺 CHROME_BIN）、真实领星连接验收、05/06/08/10/CHANGELOG/README 等文档逐份更新。
- 阻塞：模型供应商名称 / 协议类型 / 官方 API 地址 / 模型 ID / 测试费用上限与真实调用授权均待用户提供；明文 API Key 不得进聊天，部署授权后由用户在 AI-1 后台输入。

## 2. 必须知道的架构变化（ARCH-001，经 P08-005-A 补充）

AI-1 不再是“豆包模型替代品”，也不再是所有领星数据的强制代理。正式架构：

```text
豆包（AI 大脑）
  ├── 领星 MCP：实时经营数据（豆包直接调用）
  └── AI-1 MCP：产品/知识/日历/计划/任务/巡检（读写）
```

三条原则：

1. 豆包负责思考：分析、策略、计划、对话；AI-1 不自建模型；P08-005-A 新增「AI-1 内置模型」路线，经用户配置的官方模型 API 调用，与豆包官方账号接入分离、互不冒充。
2. 领星 MCP 负责数据：豆包直接调用，不强制经过 AI-1。
3. AI-1 负责管理落地：保存业务记录、计划版本、日历、任务、知识、巡检，并通过自身 MCP 提供读写。

详见 `00_PROJECT/25_AI1_ARCHITECTURE_DECISION.md` 与 `00_PROJECT/07_DECISIONS.md`（P08-005-A 决策）。

## 3. 当前实际状态（不要误读）

### 已实现 / 已部署

- 产品资料库、人工品名、标签、父子关系。
- 知识库文档/版本/发布/检索/结构化规则/冲突检测。
- 运营日历、价格计划、活动、运营日志、库存预测、竞品监控。
- 任务中心、巡检中心、AI 助手、计划版本。
- AI 账号与令牌、read / write 权限、MCP 调用审计。
- AI-1 MCP 内部 28 工具 + 上游 4 工具；本地 read+write 32、read-only 19、write-only 14。
- 生产 0.7.0，D1 20 巡检 / 25 数据源 / 1980 产品。
- P07-002（0.7.2）：领星代理入口全身份下线，对外可见工具变为读 14 / 写 27；生产 Version `e73d7a36-b836-44be-b5b8-a479ccc91033`。
- 0.8.0 统一业务入口（生产发布 Commit `350451d`）。

### 已验证

- 生产 `ai1_product_search`、`ai1_inventory_forecast`、`ai1_competitors` 真实读成功。
- 生产只读账号写调用 denied；开启写后 `ai1_product_update_name` 成功一次；当前账号已回到 `can_write=0`。
- 本地知识检索命中已发布文档。
- 本地 `ai1_plan_confirm` 3/3 成功写日历、价格计划、任务。
- 本地只读账号 `ai1_calendar_create` 返回 `-32003`，要求 Write。
- 领星 `lx.py help` 只读连接成功。
- 豆包现有钉钉日报定时任务最近一次执行成功；广告巡检任务已配置领星 CLI 多步骤 query，首次运行 2026-12-17。
- 生产只读验证 Run #1（49711405701）：健康检查、版本、数据库、匿名门禁、静态资源、旧设计预览下线通过。

### 未实现 / 未验证（关键）

1. **豆包当前会话没有 AI-1 MCP 工具**；生产有账号和历史调用，不等于当前已连接。
2. **豆包无云端自定义 MCP 连接器**（官方个人版限制）；连接器与 Header 凭证只能留在本地客户端，「工作模式 + 本地电脑」任务可用，云主机任务不可用。
3. **AI-1 MCP 领星代理入口已全部下线**（P07-002 / 0.7.2）：`lingxing_*` 四工具与 `ai1_live_product` 不再对外暴露，直调返回 `-32010 LINGXING_PROXY_DISABLED`；豆包查领星数据直接用自己的领星 MCP。
3. **没有 `ai1_plan_create` / `ai1_plan_get` / `ai1_plan_recalc`**；豆包不能写入自己的计划。
4. **没有 `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs`**；豆包不能直接创建/管理任务。
5. **没有知识规则/冲突/文档详情、巡检规则/finding 写入工具**。
6. **生产知识库为空**（文档 0 / 规则 0 / 分块 0）。
7. **生产计划/任务为 0**（`ai_plan_versions=0`、`ai_tasks=0`）；双 MCP 生产 E2E 未执行。
8. **豆包定时任务自动调用 AI-1 MCP 并回写未验证**；不能宣称已实现自动 AI 分析闭环。
9. **P08-005-A 未部署、未迁移生产**；第 02/11/12 页前端未接内置模型 API；未进行任何真实模型供应商调用。

## 4. 生产注意事项

- 不要重置 `ai-1-db`。
- 不要删除产品、历史计划、知识库、MCP 连接。
- 不要改管理员密码、`SESSION_SECRET`、`ENCRYPTION_KEY`、Cloudflare 变量。
- 不要影响 `1122.sorilo-uk.com` 及其他项目。
- 不要把真实业务数据提交到公开 GitHub。
- MCP 写入只写 AI-1，不触发亚马逊改价/广告/库存写入。
- 工具调用日志只保留工具名、时间、状态、脱敏错误；不保存完整 MCP 报文。

## 5. 部署与回滚

### 部署

```bash
cd /path/to/AI-1
npm ci
npm run typecheck
npm test
npx wrangler deploy
curl -s https://ai-1.sorilo-uk.com/api/health
```

### 回滚

1. Cloudflare Dashboard → Workers → `ai-1` → Deployments。
2. 选择上一个成功版本 → Rollback。
3. 复查 `/api/health` 与 `/mcp`。
4. D1 迁移不可自动回滚；结构变更前必须先备份并在 `ai-1-test-db` 验证。

## 6. 测试数据库初始化

```bash
npx wrangler d1 migrations apply ai-1-test-db --local
npx wrangler dev --local --port 8788
```

注意：`wrangler dev --local` 使用本地 SQLite；生产凭据不会自动注入。测试账号与测试产品不得写入生产。

## 7. 日常验证

| 检查 | 命令/位置 | 期望 |
| --- | --- | --- |
| 健康 | `GET /api/health` | 200，database=ok |
| 登录保护 | `GET /intel` 未登录 | 302 |
| MCP 方法限制 | `GET /mcp` | 405 |
| MCP 鉴权 | `POST /mcp` 无令牌 | 401 |
| 产品同步 | 后台“产品资料库” | 最近同步时间、条数 |
| 巡检 | `/intel` 巡检页 | 最新执行与发现 |
| 任务 | `/intel` 任务页 | 下次运行、最近结果 |

## 8. 常见故障

| 现象 | 处理 |
| --- | --- |
| 登录 1102 / CPU 超时 | 确认 PBKDF2 迭代为 20,000；免费计划勿调高 |
| MCP 401 | 检查 Bearer 令牌、状态、过期时间；重新签发 |
| MCP 403 / -32003 | 账号无 Write；在 AI 账号中心开启并重新测试 |
| MCP -32010 | 调用的是已下线领星代理工具；领星数据改用豆包自己的领星 MCP |
| 上游 -32006 | 领星 MCP 未连接或凭证失效；到对接中心重新检测 |
| 产品同步 0 条 | 检查领星连接、店铺选择、`erp_listing` 权限 |
| 知识检索为空 | 检查文档是否 `published`、有效期、站点；生产当前本来为 0 |
| 页面 302 | 正常未登录跳转；先登录 |

## 9. ARCH-001 交接事项

### 用户/管理员需要完成

1. 在豆包连接器重新绑定 `https://ai-1.sorilo-uk.com/mcp`，先用 read-only 令牌验证 `tools/list` 与产品/知识读取。
2. 验证通过后，按需开启 write；建议单独令牌、最小权限。
3. 导入并发布真实知识文档/规则（价格、活动、广告、库存、SOP），否则计划没有知识依据。
4. 提供一次生产 E2E 授权：真实产品 → 豆包计划预览 → 用户确认 → AI-1 写日历/任务 → 读回。

### 下一阶段开发（待确认，不在本次范围）

1. `ai1_plan_create` / `ai1_plan_get` / `ai1_plan_recalc`。
2. `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs`。
3. `ai1_knowledge_rules` / `ai1_knowledge_conflicts` / `ai1_knowledge_doc_get`。
4. `ai1_inspection_rule_get` / `ai1_inspection_finding_create`。
5. AI-1 MCP 上游 4 个 `lingxing_*` 工具默认关闭。**（P07-002 已完成：全身份下线 + 直调拦截）**
6. 生产双 MCP E2E 与定时任务回写验证。

### 不要做

- 不要为了“让豆包能调用”而接入豆包模型 API / API Key / Cookie / 逆向。**（P08-005-A 修订：内置模型走用户配置的官方模型 API，与豆包官方账号接入分离、互不冒充）**
- 不要把 AI-1 重新做成领星数据仓库。
- 不要删除 P06-002 的 `src/lingxing-live.ts`；先保留，仅从豆包日常强制路径移除。
- 不要把工具注册、任务创建、计划草案说成已执行/已写入。

## 10. 历史阶段入口

- P06-002 执行报告：`00_PROJECT/23_P06-002_EXECUTION_REPORT.md`
- P06-002 最终状态：`00_PROJECT/24_P06-002_FINAL_STATE.md`
- P06-001 执行报告：`00_PROJECT/21_P06-001_EXECUTION_REPORT.md`
- P06-001 最终状态：`00_PROJECT/22_P06-001_FINAL_STATE.md`
- 验收清单：`00_PROJECT/10_ACCEPTANCE.md`
- ARCH-001 决策：`00_PROJECT/25_AI1_ARCHITECTURE_DECISION.md`
- P07-001 执行报告：`00_PROJECT/27_P07-001_EXECUTION_REPORT.md`
- P07-002 执行报告：`00_PROJECT/28_P07-002_EXECUTION_REPORT.md`

## 11. P07-002 交接要点

### 已生效的行为变化

1. AI-1 MCP 不再暴露任何领星入口：`lingxing_help` / `lingxing_search` / `lingxing_action` / `lingxing_approval_status` 与 `ai1_live_product` 对全部身份隐藏。
2. 直调上述工具返回 `-32010`，`data.code=LINGXING_PROXY_DISABLED`，审计 `integration_key=null`，不触达领星上游。
3. 对外可见工具：只读身份 14 个、读写身份 27 个（原 15 / 28）。豆包侧连接器详情页操作数应同步变化，可作为界面实证。
4. `initialize.instructions` 已写明：领星经营数据由豆包直接调用自身领星 MCP，AI-1 只负责自身业务管理能力。

### 未完成项与原因

1. 豆包云端连接器：官方不支持（个人版），连接器与凭证仍在本地客户端 → 属**平台限制**，不是代码缺陷。
2. 生产四身份 MCP 实测：`MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 明文创建后不可回捞，管理员密码在用户侧，`SESSION_SECRET` 不可读取 → 需用户签发一次性测试令牌或提供一次管理员会话。
3. 生产包体已核验含拦截代码；但「生产环境直调被拒」的最强证据仍需一次持有有效令牌的调用，建议在补测时一并完成。

### 不要做

- 不要因为「云端迁移未完成」而撤销本地 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN`；那会直接切断当前唯一可用通道。
- 不要把本地四身份矩阵写成生产验证结果。
- 不要重新把 `lingxing_*` 加回对外工具面；如需内部使用，走 `src/lingxing-live.ts` 直连而非 MCP。
- 不要改 `SESSION_SECRET` / `CREDENTIAL_MASTER_KEY`，不要重置生产 D1。

## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。


## V2 第二批 · 78134fc

从 local/ai1-matching 的代码提交 78134fc 接续。PR #1 远端仍为 4bcc2ea。未发布或操作生产数据。不要将本地测试结果视作远端 CI。 详见 [执行报告](34_V2_EXECUTION_REPORT.md)。


## 领星 MCP · b0b3f9f

旧生产对接记录为 connected，1 个生效账号，历史同步完成 38 次。正式站访问未获放行，未验证实时连接。沿用原服务端凭证，不迁移或导出。


## 0.8.0 统一业务入口

正式入口为 /，旧 /studio/N.html 只作跳转。原型已移至 00_PROJECT/studio-archive，禁止重新发布演示资源。


## P08-005-A · 自动化执行规范生效（2026-12-16）

永远区分：已实现（工作区源码/测试）≠ 已提交 PR ≠ CI 通过 ≠ 已合并 main ≠ 已部署生产 ≠ 已验收。后续 AI 接手直接按 AGENTS.md 第九节连续执行，直到完成或遇到需单独授权的边界。
