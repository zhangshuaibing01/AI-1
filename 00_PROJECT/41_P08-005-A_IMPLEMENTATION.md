# P08-005-A 实施记录：正式业务开发与内置 AI 模型接入（修订版）

> 状态：**源码开发第一阶段完成，未部署、未合并、未完成真实验收**。
> 分支：`feature/p08-005-a`（从 main `350451d6b32995df3dc5764e48a9dafd91fa9f78` 创建）。
> 记录日期：2026-12-16（UTC+8）。

## 1. 范围与安全边界

- 仅操作 `zhangshuaibing01/AI-1`；未读取、未分析、未操作 AI-2。
- 开发与测试在云端临时环境（云主机 Linux）完成；未在用户个人 Windows 电脑建立工作副本。
- 未重置 `ai-1-db`、未删除生产数据、未修改 Cloudflare Secrets、未影响 `1122.sorilo-uk.com`。
- 未部署生产、未执行生产迁移、未发起任何真实付费模型调用（用户尚未提供非敏感供应商配置与测试费用上限）。
- 保留现有十二页架构、规则助手 `assistantChat` 与 P07-002 的 5 个领星代理入口拦截（`lingxing_help/search/action/approval_status`、`ai1_live_product` 隐藏 + `-32010 LINGXING_PROXY_DISABLED`）。

## 2. A00 架构决策（追加，保留历史决策）

**P08-005-A 决策：内置模型官方 API 与外部 AI 官方账号接入是两个独立能力体系**

1. AI-1 可通过**官方模型 API**接入用户授权的智能模型（模型供应商官方 HTTPS 接口 + 用户 API Key）。
2. AI-1 不自行训练、不部署大型语言模型；不通过逆向接口、Cookie 或非官方方式调用豆包账号。
3. 外部 AI 双 MCP（AI-1Read / AI-1Write）独立调用架构继续保留，外部 AI 只持有 AI-1 独立令牌。
4. 内置 AI 只调用经过授权的 AI-1 业务能力，由 AI-1 服务端执行工具并再次鉴权；不得绕过权限、业务规则与人工审批，不得访问未授权工具或直连 D1。
5. 不恢复已禁用的领星对外代理工具；内置 AI 不改变 P07-002 门禁。
6. 模型 API Key 与 MCP Token 分开管理；模型 API Key 使用 `CREDENTIAL_MASTER_KEY` 加密存 D1，在服务端内存解密，前端只显示掩码。
7. 内置模型费用与外部 AI 平台费用分开记录（`ai_model_usage`，`cost_status` 区分 `actual/estimated/unknown`）。
8. 旧规则适用范围澄清：AGENTS 七.1「模型 API Key 不是默认方案」仅适用于**外部 AI 平台账号接入**；内置模型能力按本决策走官方模型 API。P06-002 第 5 条对「豆包接入」的禁令（不得用模型 API 冒充豆包官方账号接入）继续有效——内置模型助手在界面与 API 中明确标识为「内置模型助手」，与「豆包官方账号接入」互不冒充。

## 3. 子任务实施状态

| 子任务 | 状态 | 说明 |
| --- | --- | --- |
| A00 架构决策 | 已完成（文档） | 本文件 + `07_DECISIONS.md` + `AGENTS.md` 追加决策；`10_ACCEPTANCE.md` 生产验证记录见第 7 节 |
| A01 统一身份与授权 | 源码完成（未接页面） | `src/business-identity.ts` + 0012 迁移；纯函数与单测通过 |
| A02 模型 API 接入 | 后端完成（未接第12页 UI） | `src/model-adapters.ts`、`src/models-api.ts`；`/api/models/configs` 全套配置/密钥/测试/启用/停用/默认/回滚 |
| A03 真实模型对话 | 后端完成（未接第11页 UI） | `/api/models/chat` 服务端真实调用；失败返回明确错误码，不回退规则回复 |
| A04 费用与预算 | 后端完成 | `src/model-budget.ts`；请求前预算预检、每日/每月预算、次数、并发、Token 用量、费用状态 |
| A05 真实数据标准化 | **未开始** | 待下一批开发；沿用 `src/live-identity.ts` 与 0010/0011 能力登记 |
| A06 只读业务工具接入 | **未开始** | 前置：真实模型连接与授权测试通过 |
| A07 分析与草案生成 | **未开始** | 前置：A06；不得自动写真实经营数据 |
| A08 测试与验收 | 部分完成 | 单元/类型/构建/审计通过；浏览器 UI 测试与真实供应商测试未完成 |

## 4. 统一业务身份与授权（A01）

`src/business-identity.ts`：

- `resolveProductIdentity(rows, query, authorizedScopes?)`：支持 `product_id / integration_key / store_id / marketplace / asin / sku / msku / fnsku`，返回 `ok` 或明确错误：`MISSING_IDENTITY`、`PRODUCT_NOT_FOUND`、`PRODUCT_IDENTITY_MULTIPLE`、`PRODUCT_IDENTITY_CONFLICT`、`NOT_AUTHORIZED`。
- 明确规则：**ASIN 不能单独作为唯一身份**；同店铺同 ASIN 多 MSKU 返回 `PRODUCT_IDENTITY_MULTIPLE` 并给出候选；`product_id` 与店铺/ASIN 冲突返回 `PRODUCT_IDENTITY_CONFLICT`；父子体通过 `describeProductRelation` 区分 `parent/child/standalone/unknown`；已停用商品返回 `PRODUCT_NOT_FOUND`。
- `evaluateStoreAuthorization(bindings, request)`：校验业务主体存在且启用、店铺绑定属于该主体且启用、站点在授权范围内、对应连接启用；错误码 `UNMAPPED_BUSINESS_ENTITY / BUSINESS_ENTITY_DISABLED / STORE_NOT_AUTHORIZED / STORE_BINDING_DISABLED / SITE_NOT_AUTHORIZED / CONNECTION_DISABLED`。不使用默认客户、默认店铺、默认连接。
- `auditUnmappedStores(db)`：只读列出 `product_stores` 中未映射到业务主体的店铺及 `product_catalog` 商品数，不自动归属任何客户（对外接口 `GET /api/models/identity/audit`）。
- 迁移 `0012` 新增 `business_entities`、`business_entity_stores`（唯一键 `entity_id, integration_key, store_id, marketplace`）。未修改现有 MCP `can_read`/`can_write` 权限分类。

## 5. 内置模型适配层规范（A02）

`src/model-adapters.ts`：

- 供应商注册表（**仅注册官方接口，不预设用户配置**）：
  - `openai` → `openai-chat`，`api.openai.com/v1`
  - `anthropic` → `anthropic-messages`，`api.anthropic.com/v1`
  - `google-gemini` → `gemini-generate`，`generativelanguage.googleapis.com/v1beta`
  - `deepseek` → `openai-chat`，`api.deepseek.com`
  - `volcengine-ark`（火山方舟/豆包模型官方 API）→ `openai-chat`，`ark.cn-beijing.volces.com/api/v3`
- 新增供应商必须代码审查加入注册表，**不接受任意用户输入主机**。
- URL 校验：仅 HTTPS、443、无 userinfo、无 query/hash、无 `..`、主机精确匹配白名单、路径前缀匹配；请求前对 D1 中存储地址再次校验（防篡改）。
- 密钥位置：`Authorization: Bearer`（openai-chat）、`x-api-key`（anthropic-messages）、`x-goog-api-key`（gemini-generate）；**密钥不进入 URL**。
- 响应解析：解析文本内容、模型名、请求标识与 usage token 字段；缺失文本抛 `INVALID_MODEL_RESPONSE`。
- 上游状态映射：401/403→`MODEL_AUTH_FAILED`，404→`MODEL_NOT_FOUND`，429→`MODEL_RATE_LIMITED`，400/422→`MODEL_REQUEST_INVALID`，408/504→`MODEL_TIMEOUT`，其他→`MODEL_UNAVAILABLE`；**不读取/不回显上游错误正文**。
- 请求超时：可配置 `timeout_ms`（1000–60000，默认 20000）；支持客户端 abort（`MODEL_ABORTED`）。

## 6. 模型配置、密钥安全与预算（A02/A03/A04）

接口前缀 `/api/models`（在 `src/index.ts` 挂载，全部要求管理员会话；写操作要求 CSRF + 同源）：

- 配置：`GET/POST /configs`、`GET/PATCH /configs/:id`、`POST /configs/:id/test|enable|disable|default|keys/rollback`。
- 对话：`POST /chat`（`config_id?`、`session_id?`、`messages`、`max_output_tokens?`、`temperature?`、`source?`）；默认选用 `enabled=1 AND status='connected'` 的默认配置。
- 用量：`GET /usage?days=7&config_id=` 返回 `summary`（请求数、成功/失败、输入/输出/总 Token、估算费用、未知费用请求数、平均耗时）与最近 50 条审计。
- 会话：`GET /sessions`、`GET /sessions/:id`（`ai_model_chat_sessions` / `ai_model_chat_messages`，与规则助手会话表分离）。
- 元数据/状态：`GET /meta`、`GET /status`（`rule_assistant` 与 `builtin_model` 独立状态：`model / model_unconfigured / model_connection_failed`）。

密钥安全：

- 复用 `CREDENTIAL_MASTER_KEY` + `encryptSecret`（AES-256-GCM，`v1`）；D1 只存密文、nonce、掩码；前端只返回 `api_key_mask` / `pending_key_mask`，`publicModelConfig` 不返回密文字段。
- 替换密钥：`PATCH` 携带 `api_key` 只写入 `pending_key_*` 并记 `ai_model_key_history(status='pending')`；调用 `POST /test` 用待验证密钥做最小真实探测（`max_output_tokens=16`），成功才把 pending 提升为 active、旧密钥转 `retired`；失败返回 `MODEL_KEY_REPLACEMENT_FAILED` 且**原可用密钥与连接状态不变**。
- 回滚：`POST /keys/rollback` 将最近一把 `retired` 密钥恢复为待验证密钥，需再次连接测试。
- 错误响应、日志与 URL 均不含密钥；`ai_model_usage` 只记录审计与用量，不保存提示词正文或业务原始数据。

预算与费用：

- 请求前校验：`price_input_per_mtok`、`price_output_per_mtok`、`daily_budget`、`monthly_budget` 任一未配置 → 拒绝 `MODEL_BUDGET_NOT_CONFIGURED`。
- 预估成本 = 估算输入 Token（字符数/4 + 每消息 4）× 输入单价 + `max_output_tokens` × 输出单价；`已花费 + 预估 > 每日或每月预算` → `MODEL_BUDGET_EXCEEDED`。
- 每日调用次数上限 → `MODEL_DAILY_REQUEST_LIMIT`；并发（近 120 秒 `in_flight` 行数 ≥ `max_concurrency`）→ `MODEL_CONCURRENCY_LIMIT`。
- 实际用量写入 `ai_model_usage`；费用状态：`estimated`（按已知单价计算）、`unknown`（缺 token 或单价）；`actual` 保留给未来接入官方账单，当前不伪造。
- 连接测试为单次最小调用，不要求先配置预算，但若已配置预算仍做超限/并发检查。
- 不自动购买套餐、不充值；真实调用需用户授权测试费用上限后进行。

## 7. 生产验证记录（Run #1）

- Workflow：`Verify production (read-only)`（`.github/workflows/verify-production.yml`，只读、手动 `workflow_dispatch`、无 secrets）。
- 运行记录：https://github.com/zhangshuaibing01/AI-1/actions/runs/49711405701 ，Run #1，结果 **Success**。
- 覆盖：健康检查、版本、数据库、匿名门禁、静态资源、旧设计预览下线，六项检查通过（原文记录为四项检查组）。
- 口径区分：
  - 生产发布 Commit：0.8.0 部署对应提交（以 `deployment_records` / 部署记录为准，非本次开发分支）；
  - 当前 main HEAD：`350451d6b32995df3dc5764e48a9dafd91fa9f78`（PR #4 合并提交）；
  - 生产验收记录：本节 URL（Run #1），仅代表只读生产验证通过，不代表 P08-005-A 已部署或已验收。

## 8. 第 02 / 11 / 12 页实际功能变化

- **后续补充（同分支 85a34a6 及以前提交，2026-12-16 修订口径）**：原记录“第 02/11/12 页无前端 UI 改动”已过时。实际已新增第 12 页 `public/model-config.html` / `public/model-config.js`（内置模型配置中心、密钥掩码更换/回滚、连接测试、启停/默认、用量预算、未映射店铺审计）、第 11 页 `public/model-chat.js` 并挂载进 `public/intel.html`（独立内置模型助手面板，与规则助手模式区分，多轮/取消/费用展示，失败不回退规则回复）、`public/ai.html` 模型配置链接改为 `/model-config.html`。第 02 页商品选择身份传递尚未实现。
- 现有 12 页架构、导航、规则助手、产品资料库与软件对接模块全部保留未删除。
- 三个页面可用的后端能力已就绪：`/api/models/*`（第 12 页配置、第 11 页对话/用量）、`/api/models/identity/audit`（第 02/12 页归属检查）。

## 9. 自动化测试与构建结果（云端临时环境）

环境：云主机 Linux，Node v22.23.4，npm 10.9.9。

| 项目 | 结果 |
| --- | --- |
| `npm ci` | 通过 |
| `npm run typecheck` | 通过（0 错误） |
| `npm test` | 18 passed / 1 skipped 文件；178 passed / 2 skipped 用例（跳过项为既有浏览器 UI 测试，缺 `CHROME_BIN`） |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npm run build`（wrangler deploy --dry-run） | 通过，20 个静态资源，485.04 KiB |
| 迁移 SQL 校验 | SQLite 内存库按序执行 0001–0012 全部成功 |
| 新增测试文件 | `tests/unit/model-adapters.test.ts`（12）、`tests/unit/model-identity-budget.test.ts`（17）、`tests/unit/models-api.test.ts`（3） |

本轮未执行：浏览器 UI 测试、真实供应商 API 测试（无供应商配置与费用授权）、生产四身份 MCP 实测、真实领星测试连接。

## 10. 未完成事项与下一阶段

- A05 真实数据标准化（正常/数据不足/未接入/不适用/不完整/身份冲突/未授权/接口异常/数据过期；0 不替代缺失；店铺级广告不冒充 ASIN 级；币种不直加）。
- A06 内置 AI 只读业务工具（服务端执行 + 再次鉴权 + 不直连 D1 + 不泄露密钥 + 不绕过 P07-002）。
- A07 分析/策略/计划草案/任务草案（结构化契约、人工确认、不自动写真实经营数据）。
- 第 02 页商品选择/授权身份上下文前端联动与移动端适配、浏览器 UI 回归测试。
- A08 真实供应商最小调用测试（需用户提供：供应商名称、官方 API 协议类型、API 地址、模型 ID、测试费用上限；**不要提供明文 Key 到聊天窗口**）。
- 生产部署授权（本轮不自动部署、不执行生产迁移）。
- 需要用户提供最低权限测试配置：领星只读测试连接（`sid/store_id`、`price_list`、分页样本）、生产四身份 MCP 测试令牌（测试用独立令牌，非管理员密码/完整生产 Token）。

## 11. 下一阶段验收标准

1. 在 AI-1 后台第 12 页录入真实模型配置与 API Key，连接测试通过并启用。
2. 第 11 页内置模型助手完成一次真实最小对话，记录实际响应、模型 ID、usage 字段与费用状态。
3. 预算超限、并发超限、限流、超时、无效响应、密钥错误等场景均有自动化测试与可复现证据。
4. 第 02/11/12 页三页联动与权限隔离测试通过；PR 审查通过后合并，再经授权执行生产迁移与部署。
