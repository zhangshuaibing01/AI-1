# 系统架构

## 总览

```
浏览器（用户设备，仅访问）
        │ HTTPS
        ▼
Cloudflare 边缘
  ├─ Worker: ai-1  ── 认证门禁 / 管理 API / 静态资源
  ├─ D1: ai-1-db   ── 业务数据 / 会话 / 日志 / 加密凭证
  └─ Workers Secrets ── SETUP_TOKEN / CREDENTIAL_MASTER_KEY / SESSION_SECRET
        │
        ▼
外部服务（受白名单约束）：GitHub API、Cloudflare API、后续 MCP / SIF / 模型
```

## 技术选型

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 运行时 | Cloudflare Workers（TypeScript） | 无服务器、全球边缘、免费额度可起步 |
| 数据 | Cloudflare D1（SQLite） | 与 Worker 原生绑定，支持版本化迁移 |
| 前端 | 原生 HTML/CSS/JS 静态资源 | 无构建步骤，降低维护成本，由 Worker 做页面级门禁 |
| 密钥 | Workers Secrets + AES-256-GCM | 系统密钥与业务凭证分离 |
| CI | GitHub Actions | 云端类型检查、单测、审计、构建验证 |

## 请求路径

1. `/api/*` → `handleApi`（先做会话与 CSRF 校验）。
2. `/login`、`/setup`、静态资源 → 公开。
3. 其他页面 → 校验会话，未登录 302 至 `/login`；已登录由 `ASSETS` 返回。

## 认证流程

```
POST /api/auth/login
  → 限流检查(D1 auth_attempts)
  → PBKDF2 校验
  → 生成 32B 会话令牌 → HMAC+SHA256 落库 sessions
  → Set-Cookie: ai1_sid (HttpOnly/Secure/SameSite=Lax, 12h)
  → 返回 csrf_token（仅存于前端内存）
```

## 凭证生命周期

```
录入(加密) → pending → 检测通过 → verified → 启用 → active（旧 active → retired）
                                   └ 检测失败 → failed
启用后复检失败 → 自动回滚到上一 active
```

## 数据分层

- 明文非敏感配置：`integrations`、`integration_configs`、`system_settings`。
- 加密凭证：`integration_credentials`（ciphertext + nonce + key_version + mask）。
- 运行记录：`integration_checks`、`audit_logs`、`deployment_records`。
- 安全记录：`sessions`、`auth_attempts`。

## 六、MCP 客户端与凭证架构（P02-001）

### 6.1 模块划分
| 模块 | 位置 | 职责 |
| --- | --- | --- |
| MCP 协议客户端 | `src/mcp.ts` | Streamable HTTP + JSON-RPC + SSE 解析、会话头回传、握手四步、错误归一化 |
| 适配器 | `src/integrations.ts` | 地址白名单校验、调用握手、状态映射（含 `mcp` 适配器） |
| 凭证与档案 | `src/db.ts` | 加密凭证 CRUD、`integration_mcp_profiles`、D1 固定窗口限流 |
| 管理接口 | `src/api.ts` | `mcp/connect·recheck·disable·enable·tools`、状态组装、失败回写 |
| 前端面板 | `public/app.js` | 三字段表单、多账号表、阶段进度、中文诊断、工具分页 |

### 6.2 连接流程
1. 校验 URL 必须是 HTTPS 且命中 `DEFAULT_ALLOWED_HOSTS`（含 `openmcp.lingxing.com`）。
2. 请求头名称与适配器要求比对（领星必须是 `X-Mcp-Key`），不一致返回 `HEADER_MISMATCH`。
3. 有新密钥 → 新建候选凭证（`status=pending`，AES-256-GCM 加密）；否则复用指定/现有凭证。
4. D1 双限流：`mcp:min:<integration>` 60 次/分钟、`mcp:sec:<integration>` 1 次/秒（跨实例共享）。
5. 服务端内存解密后执行握手：`initialize` → `notifications/initialized` → `tools/list` → `tools/call help`（只读工具目录）。
6. 失败：写 `integration_checks`、候选凭证置 `failed`；若存在其他生效凭证则保持原状态与原因，不破坏旧连接。
7. 成功：写 `integration_mcp_profiles`（协议版本、服务端名/版本、工具 JSON、业务工具数、游标），`activateCredential` + 更新集成状态为 `connected / connected_no_tools`（原子批处理）。

### 6.3 数据表
- `integration_credentials` 扩展 `header_name / account_note / base_url`（每账号独立配置）。
- `integration_mcp_profiles`：以 `credential_id` 为主键的 MCP 连接档案（含工具快照）。
- `request_limits`：`scope` 主键的窗口计数，用于跨实例限流。

### 6.4 协议与安全要点
- 传输：Streamable HTTP，`Accept: application/json, text/event-stream`；同时解析 JSON 与 SSE。
- 会话：回传 `Mcp-Session-Id` 与 `Mcp-Protocol-Version`（如服务端返回）。
- 超时 9s、重试上限 2、响应体上限 512KB、`redirect: "manual"`。
- 鉴权判定：HTTP 401/403 与工具结果中的 `code=102 / success=false` 双重识别；`isError` 不可作为依据。
- 密钥永不进入 URL、日志、前端响应或错误文案；前端只存掩码。

### 6.5 命名与迁移
- 模块 ID 保持 `int-leading-mcp` 不变（无损），`key` 由 `leading-mcp` 迁移为 `lingxing-mcp`，显示名统一为「领星 MCP」。
- 迁移脚本 `05_DATA/migrations/0003_mcp_lingxing.sql` 先测试库、再生产库执行。

## 七、AI 账号与 MCP 网关架构（P03-001）

```
外部 AI（豆包 / DeepSeek / 其他）
  → POST /mcp（Bearer 令牌）
  → 身份与状态校验（ai_accounts / ai_tokens）
  → 工具白名单与 Read/Write 判定（mcp_tool_registry）
  → 限流（request_limits，跨实例）
  → 上游转发（领星 MCP，服务端内存解密凭证）
  → 审计（mcp_call_logs）
  → 标准 MCP 响应
```

- 入口：`src/gateway.ts`；数据：`src/ai-db.ts`；管理 API：`src/ai-api.ts`；界面：`public/ai.html` + `ai.js`。
- 工具命名 `lingxing_<tool>`；`action` 为 mixed（执行任何业务工具都可能改变状态），必须 Write。
- 上游失败分两类：传输/HTTP 失败返回 `-32006`；工具结果内 `code=102` 判为上游认证失败返回 `-32007`。
- 凭证：仅使用 `integration_credentials` 中当前生效的加密凭证，运行时解密；不缓存明文。
- 迁移：`05_DATA/migrations/0004_ai_gateway.sql`（账号、令牌、工具注册、调用日志）。

## 七、产品资料库架构（P04-001）

### 7.1 请求路径

- 页面：`GET /products` → `public/products.html` + `public/products.js`（需管理员会话，未登录 302 到 `/login`）。
- 接口：`/api/products/*` 挂在 `src/api.ts` 的会话、CSRF、同源校验之后，由 `src/products-api.ts` 处理。
- 同步：Worker 内按批调用上游 `erp_listing`（每批 200 行），前端循环推进 `offset`，单次请求不超 Worker 执行限制。

### 7.2 模块划分

| 文件 | 职责 |
| --- | --- |
| `src/products.ts` | 店铺刷新、Listing 拉取与分类、产品 upsert、同步任务、查询、标签 CRUD、统计 |
| `src/products-api.ts` | `/api/products` 概览、店铺、同步、产品、子体、标签接口 |
| `public/products.html` / `.js` | 产品资料库 UI（店铺导航、搜索、展开、标签、同步进度、移动端） |
| `05_DATA/migrations/0006_product_catalog.sql` | 产品库 5 张表与 5 个预设标签 |

### 7.3 数据模型

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `product_stores` | `integration_key+store_id` 唯一，`product_count/parent_count/last_synced_at/sync_status/last_error` | 店铺登记与同步状态 |
| `product_catalog` | `integration_key+store_id+record_key` 唯一，`node_type`、`parent_id`、`asin/sku/fnsku`、`is_synthetic`、`is_active` | 父/子/独立/待识别节点 |
| `product_tags` | `name` 唯一、`color`、`is_preset` | 标签定义 |
| `product_tag_assignments` | `product_id+tag_id` 唯一 | 产品与标签多对多 |
| `product_sync_jobs` | `store_id`、`status`、`offset`、`total`、`processed`、`error` | 同步任务与进度 |

产品 ID 为 `pc_` + `sha256(integration|store|recordKey)` 前 24 位，确定性生成，保证重复同步后标签仍绑定同一记录。

### 7.4 分类规则

- `parent_asin` 为空 → `pending`（待识别，不判定独立、不丢弃）。
- `parent_asin == asin` → `standalone`（确认的独立产品）。
- 其他 → `child`，按 `parent_asin` 归组；若上游无独立父体记录，合成 `parent` 分组节点（SKU/FNSKU 为空，`is_synthetic=1`）。
- 唯一键：优先上游稳定 ID；否则店铺内 `msku`；无 `msku` 时 `asin+fnsku`。禁止以 ASIN 单独作唯一键。

### 7.5 同步与标签保护

`startSync` 建任务 → 前端分批 `syncBatch`（每批 200 行）→ `finalizeSync` 将 `last_seen_at < started_at` 的记录置 `is_active=0`、清理无子父节点、重算计数。标签表独立于产品同步，产品 ID 稳定，故重同步不丢失标签；同步失败仅记录错误，不删除旧数据。

## 八、产品运营管理中心架构（P05-001）

### 8.1 数据层

迁移 `0008_operations_center.sql` 在现有 `product_catalog` 上增加 `display_name`，并新增 15 张表：

| 表 | 用途 |
| --- | --- |
| `product_calendar_events` | 统一运营活动事件（计划 / 实际来源、类型、起止、状态） |
| `product_price_plans` | 人工价格计划（价格类型、币种、起止、状态） |
| `product_price_observations` | 实际售价快照，唯一键 `product_id + business_date + price_type + source` |
| `product_operation_logs` / `_revisions` | 运营日志与修订历史 |
| `product_inventory_snapshots` | 可售 / 预留 / 入库 / 不可售、7/14/30 销量、日均、评分、评论、价格快照 |
| `product_inventory_forecasts` | 库存预测结果（周期、日均、可售、天数、预计日期、依据） |
| `competitors` | 站点 + ASIN 全局竞品档案，唯一键 `marketplace + asin` |
| `product_competitor_links` | 自有产品与竞品多对多关联，唯一键 `product_id + competitor_id` |
| `competitor_price_snapshots` / `_rating_snapshots` / `_activity_records` | 竞品价格、评分、活动历史 |
| `keyword_observations` | 自身 / 竞品关键词每日观察扩展结构（待接入） |
| `operation_sync_jobs` / `operation_settings` | 运营同步任务与自动同步设置 |

### 8.2 服务层

- `src/operations.ts`：品名、日历、价格计划、日志、库存采集与预测、竞品档案 / 关联 / 同步、设置与任务。
- `src/operations-api.ts`：管理员会话 API，统一 CSRF / 同源 / 权限校验。
- `src/operations-mcp.ts`：18 个 `ai1_*` 内部工具；`gateway.ts` 在 `tools/list` 追加并按 Read / Write 过滤，`tools/call` 强制审计与 60 次 / 分限流。
- `src/operations-sync.ts`：每日任务，默认关闭；每次取最久未同步的 2 个店铺，分批 200 行、1.1s 间隔，刷新预测后同步竞品，失败保留历史。

### 8.3 前端

- `public/products.*`：品名首列、直接编辑、四字段搜索、标签筛选、产品运营入口。
- `public/product.*`：产品档案 / 运营日历 / 运营日志 / 库存情况 / 竞品监控五个共享上下文的标签页。
- `public/calendar.*`：年 / 月 / 周 / 日四种渲染器，跨周分段 lane，事件与价格计划弹窗，店铺 / 标签 / 类型 / 产品 / 竞品筛选。

### 8.4 数据性质与时间

- `Plan`：人工活动、价格计划；`Actual`：运营日志、实际售价、库存快照；`Forecast`：预测；`Competitor`：竞品观察。
- 云端时间戳统一 UTC；业务日期按 `business_date` 保存，展示使用对应业务时区；计划结束不自动等于已完成。

## P06-001 运营智能中枢架构

```
浏览器 /intel
  ├─ 任务中心 ── ai_tasks / ai_task_runs
  ├─ 巡检中心 ── inspection_items / inspection_runs / inspection_findings
  ├─ AI 助手 ── ai_assistant_sessions / ai_assistant_messages
  │              └─ ai_plan_versions / ai_plan_items / plan_dependencies
  └─ 知识库 ── knowledge_documents / knowledge_versions / knowledge_chunks / knowledge_rules
                     │
Cloudflare Worker（/api/intel/*，管理员会话 + CSRF + 同源）
  ├─ src/intelligence.ts        业务编排：调度、巡检、知识、计划、重算
  ├─ src/intelligence-api.ts    P06 REST API
  ├─ src/operations.ts          P05 产品 / 日历 / 价格计划 / 竞品复用
  └─ src/operations-mcp.ts      P06 新增 9 个 ai1_* MCP 工具
                     │
D1 ai-1-db
  ├─ P05 表原样复用：product_catalog、product_inventory_snapshots、calendar_events、product_price_plans、competitors…
  ├─ P06 14 张表（0009）
  └─ data_source_capabilities（0010，13 条能力映射）
```

关键口径：

- 计划价格 = 参考价 ×（1 − 折扣）；参考价取最新 `product_price_observations.price_type='listing'`，缺失则不生成价格计划。
- 缺少成本 / 佣金 / 广告费时 `min_margin=null`，计划明确提示无法校验利润。
- 参考价重算生成新 `ai_plan_versions`，`parent_plan_id` 指向旧版本；旧版本与已确认 / 已执行事实不变。
- 计划确认调用 P05 `createPricePlan` / `createEvent` / 内部任务创建；逐项捕获错误，返回 success / failed 明细，不宣称全部成功。
- Cron：`*/15 * * * *` 检查到期任务；`15 1 * * *` 继续执行 P05 每日同步。两者互不替代。
- 数据源能力表不保存密钥；密钥仍由 P05 加密凭证体系管理。

## P06-002 实时数据与对话助手架构

```
/intel AI 助手
  → POST /api/intel/assistant/chat
  → assistantChat()
      ├─ 会话 / 多轮上下文（ai_assistant_sessions / ai_assistant_messages）
      ├─ 产品解析 / 候选 / 店铺识别
      ├─ src/lingxing-live.ts fetchLiveProduct()
      │    ├─ 读取 D1 integrations / integration_credentials
      │    ├─ CREDENTIAL_MASTER_KEY 内存解密
      │    └─ 领星 MCP action(toolId, params) 实时读取
      ├─ searchKnowledge() 已发布有效知识
      └─ 计划 / 任务预览（确认后写 AI-1）
```

关键边界：

- 实时层只返回归一化 `LiveResult`；原始响应不进入 D1 / KV / R2 / 文件 / 日志。
- `inspection_findings.actual_data`、`ai_task_runs.result_json`、`ai_plan_versions.summary` 只保存诊断摘要、关键数字、结论、引用，不保存完整报文。
- 广告活动 / 广告组为店铺级；`asin` / `sku` 过滤不生效，结果必须标注“店铺级，不能按 ASIN 隔离”。
- 小类排名取 `erp_listing.small_rank`；`category_rank` 是大类排名，不能替代。
- 定时任务执行时现场调用 MCP；不提前同步全部数据，不用旧数据冒充实时数据。
- 豆包方向仍是豆包工作 → AI-1 MCP；AI-1 → 豆包账号无官方通道，B6 受阻。


## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。


## 十二页页面架构与数据流契约（P08-UI-001）

- 永久规范入口：[42 页面架构与位置](42_P08-UI-001_PAGE_ARCHITECTURE.md)，配套 43–50 与 `page-registry.json`。
- 前端外壳：固定 12 项一级导航 + 顶部业务上下文 + 右侧主体工作区 + 右侧详情抽屉；02–08 共用可折叠产品目录，01/09/10/11/12 为全局工作区（按需选择产品）。
- 数据流：12 连接/授权/数据能力 → 02 产品身份 → 04/05/06/07 专项数据 → 11 + 10 综合分析 → 03 统一计划版本 → 09 执行巡检 → 08 记录复盘 → 10 审核知识 → 01 全局汇总；同一业务对象只有一个权威来源。
- 统一产品上下文、11 种数据状态、粒度/币种/缺失处理与验收标准以 44–49 号为准。
