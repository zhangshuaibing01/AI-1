# 44 十二页数据需求与数据源矩阵（P08-UI-001）

> 本矩阵区分「已存在 API / 表」与「尚未实现（planned）」。标记 `planned` 的接口或对象尚未存在，不得对外宣称已实现或已接入。所有 `lingxing-live` 实时读取只按需返回，不落原始报文。

## 1. 统一数据契约（每项指标必填）

数据名称、数据定义、数据来源、供应商、API/业务工具、上游字段、内部字段、所属客户与店铺、统计对象（ASIN/SKU/MSKU/活动/搜索词等）、统计粒度、统计周期、业务时区、更新时间、分页完整性、数值单位、币种、是否真实数据、是否估算/预测/计划数据、授权范围、缺失及异常状态。

强制规则：

1. 数据归属不明时禁止返回指标；禁止默认客户/默认店铺/默认连接。
2. 禁止以 ASIN 单独作为跨店铺产品唯一身份；必须解析为 `product_id`（或明确返回 `PRODUCT_IDENTITY_MULTIPLE` / `PRODUCT_IDENTITY_CONFLICT` / `NOT_AUTHORIZED`）。
3. 禁止混合不同数据粒度（尤其店铺级广告 vs 商品级）或不同币种直接合计；跨币种必须分币种展示，汇率换算未获授权/未实现前不得换算。
4. 缺失不得转为 0；缺成本/佣金不得编造利润；分页不完整不得声称全量。
5. 禁止用模拟数据冒充真实数据；原型演示数据不得进入生产 D1。

## 2. 统一数据状态（所有页面必须使用）

| 状态码 | 中文 | 使用条件 |
| --- | --- | --- |
| `ok` | 正常 | 来源真实、身份唯一、分页完整、在有效期内 |
| `insufficient` | 数据不足 | 来源已接入但字段缺失或样本不足 |
| `not_connected` | 未接入 | 无对应数据源/工具/接口 |
| `pending_verify` | 待验证 | 配置存在但未完成真实连接/口径验证 |
| `partial` | 部分支持 | 仅部分字段、部分对象或部分分页可用 |
| `not_applicable` | 不适用 | 该对象/页面不适用此指标 |
| `incomplete` | 数据不完整 | 分页不完整、覆盖不全或对象缺失 |
| `stale` | 数据过期 | 超过约定时效 |
| `identity_conflict` | 身份冲突 | 多匹配、错店、ASIN 重复或 key 冲突 |
| `unauthorized` | 未授权 | 业务主体/店铺/站点/连接未授权 |
| `upstream_error` | 接口异常 | 上游错误、超时、限流或鉴权失败 |

前端展示规则：`ok` 才会展示正常数值；其他状态展示中文状态与原因，不得显示虚构数字；`0` 只代表真实测得的零。

## 3. 逐页数据需求与真实来源

| 页 | 数据域 / 字段 | 数据来源（供应商/模块） | 真实 API / 工具 / 表 | 粒度 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 01 | 今日巡检数、待处理计划、任务总数、已发布知识数 | D1 | `GET /api/intel/overview`；`inspection_runs`、`ai_plan_versions`、`ai_tasks`、`knowledge_documents` | 全局汇总、业务日（Asia/Shanghai） | 已接入 |
| 01 | 系统/集成计数、检测记录、最近日志 | D1 | `GET /api/overview`；`integrations`、`integration_checks`、`audit_logs` | 全局汇总 | 已接入 |
| 01 | 销售/利润/广告/库存经营汇总、待办列表、AI 运行动态、审批追溯 | 跨页汇总 | `planned: /api/workspace/summary`（不存在）；须调用各页权威服务，不复制数据 | 全局 | 尚未实现 |
| 02 | 产品列表、店铺、父子、标签、品名、同步状态 | 领星 `erp_listing` + D1 产品档案 | `GET /api/products`、`/api/products/:id`、`/api/products/:id/children`、`/api/products/stores/refresh`、`/api/products/sync`；`product_catalog`、`product_stores`、`product_tags`、`product_parent_synthetic` | 店铺 × ASIN × MSKU/FNSKU | 已接入（历史真实；本轮未复测） |
| 02 | 近 30 天业绩、listing、利润、广告实时读取 | 领星 MCP（`src/lingxing-live.ts`） | `GET /api/intel/live/product?include=…`；`fetchListing/fetchPerformance/fetchProfit/fetchAds`；`live-identity.selectLiveRow/completeSum/usablePage` | 店铺 ASIN；广告为店铺级 | 代码已接，真实连接待验证 |
| 02 | 商品阶段/运营阶段、AI 判断、关联待办、过去/现在/未来进程 | 03/11/09 引用 | 计划：`GET /api/intel/plans?product_id=`；任务：`GET /api/intel/tasks`；AI：11 页会话/分析；阶段实体 `planned` | 产品 | 部分实现 / 尚未实现 |
| 02 | 客户/店铺/站点授权上下文 | D1 0012 | `GET /api/models/identity/audit`（只读未映射审计）；`business_entities`、`business_entity_stores`；绑定 API `planned` | 客户主体 × 连接 × 店铺 × 站点 | 后端基础已实现，绑定管理 API/UI 未实现 |
| 03 | 日历事件、价格计划 | D1 | `GET/POST/DELETE /api/operations/calendar`、`/api/operations/price-plans`；`product_calendar_events`、`product_price_plans` | 产品 / 日期 | 已接入 |
| 03 | AI 计划版本、条目、确认、重算 | D1 + 实时数据 + 知识 | `GET /api/intel/plans`、`GET /api/intel/plans/:id`、`POST /plans/:id/confirm`、`POST /plans/:id/recalc`；`ai_plan_versions`、`ai_plan_items`、`plan_dependencies` | 产品 × 计划版本 | 已接入 |
| 03 | 历史销量/排名/利润/广告/市场/库存依据 | 领星实时 + D1 快照 | `lingxing-live` + `product_inventory_snapshots` + `knowledge_*` | 产品 × 日/周期 | 部分支持 |
| 03 | 运营目标实体、年/月/周/日周期模板、广告/库存计划、审批流、显式回滚、偏差对比 | — | `planned`（无对应表/API） | 产品 × 周期 | 尚未实现 |
| 04 | 竞品档案/关联/快照/历史/活动 | D1 + 领星/人工 | `GET/POST /api/operations/competitors`、`/:id`、`/:id/history`、`/:id/sync`、`/:id/unlink`、`/:id/observations`、`/:id/activities`；`competitors`、`product_competitor_links`、`competitor_price_snapshots`、`competitor_rating_snapshots`、`competitor_activity_records` | 产品 × 竞品 ASIN × 日期 | 已接入（活动/排名部分待数据源） |
| 04 | 自身售价/销量/小类排名/评分、竞品实时 | 领星 | `GET /api/intel/live/product?include=…`；`fetchCompetitor`（按 ASIN，不代表全市场） | 商品/竞品 | 代码已接，待真实验证 |
| 04 | 全市场/类目趋势、市场需求、竞品排名、市场异常提醒 | 市场数据源（未接入） | `planned` | 市场/类目 | 未接入 |
| 05 | 关键词观察 | D1（无数据源） | `keyword_observations`（表存在，无写入数据源）；`ai1_keyword_observations` 待接入 | ASIN × 关键词 × 日期 | 未接入 |
| 05 | 关键词排名/跟踪数、搜索词 | 领星 | `fetchKeywordRanking`、`fetchSearchTerms`（巡检按需）；`GET /api/intel/live/product?include=keyword,ads` | ASIN/关键词；搜索词 | 部分支持 |
| 05 | 广告活动/广告组/花费/销售额/ACOS/ROAS/预算 | 领星 | `fetchAds`（`ad_auth_shops`→`ad_campaign_report`，**店铺级，asin 过滤不生效**）；`GET /api/intel/live/product?include=ads` | 店铺 / 活动 / 广告组 | 已接入代码，粒度受限；分页不完整→数据不足 |
| 05 | TACOS、推广计划、优化建议、效果趋势 | — | 计算/`planned` | 产品/词/活动 | 尚未实现 |
| 06 | 售价/促销价/参考价观察、价格计划 | D1 | `product_price_observations`、`product_price_plans`、`/api/operations/price-plans` | 产品 × 日期 | 已接入（价格计划） |
| 06 | 近 90 天利润（订单利润）、成本结构 | 领星 `query_order_profit_list` | `fetchProfit`；`GET /api/intel/live/product?include=profit`；`selectLiveRow` 校验 `price_list` 的 asin/sid/store_id/total_sum 一致 | 店铺 × ASIN × 周期 | 代码已接，真实 `price_list`/多 SKU 待验证 |
| 06 | 销量/销售额、竞品价格 | 领星 + 04 页 | `fetchPerformance`/`fetchCompetitor`；`/api/intel/live/product` | 商品/周期 | 部分支持 |
| 06 | 贡献利润、利润率、保本价、可接受 CPA、情景测算 | 前端/后端确定性计算 | `public/scenario-math.js`（现有）；保本/CPA 规则见 35 号文档 | 单产品、单币种 | 已实现（前端情景；不落库） |
| 06 | 利润目标、汇率换算、退款等独立成本项、真实完整成本口径 | — | `planned`；无数据时显示数据不足 | — | 未接入/未实现 |
| 07 | 库存快照、预测 | D1 | `GET /api/operations/inventory/:id`、`/history`；`product_inventory_snapshots`、`product_inventory_forecasts`；`operations.computeForecast` | 产品 × 日期 | 已接入（历史快照） |
| 07 | 实时 listing 库存、货件、库龄 | 领星 | `fetchListing`、`fetchShipments`、`fetchInventoryAge`（历史 data=null）；`GET /api/intel/live/product` | 店铺 × ASIN；货件为店铺/货件级 | 部分支持，库龄待接入 |
| 07 | 90 天预测、首次低安全库存、首次缺货、累计缺口、补货方案、最迟启动 | 确定性计算 + 03 计划 | `public/scenario-math.js`、`replenishment` 计算（现有前端情景）；`planned` 正式预测服务 | 产品 × 未来日 | 前端情景已实现，正式计划/货件来源未接 |
| 07 | 库龄与仓储成本、库龄/QA、周转/滞销、库存资金占用 | — | QA 无工具；库龄待接入；`planned` | — | 未接入/未实现 |
| 08 | 运营记录 CRUD、修订历史 | D1 | `GET/POST/PATCH/DELETE /api/operations/logs`、`GET /api/operations/logs/:id/revisions`；`product_operation_logs`、`product_operation_log_revisions` | 产品 × 操作时间 | 已接入 |
| 08 | 复盘草稿、经验候选、观察期真实经营数据、执行证据 | — | `planned`（无独立复盘/经验表）；知识候选可对接 10 页 `knowledge_documents` | 产品 × 观察期 | 尚未实现 |
| 09 | 任务 CRUD、手动执行、任务运行 | D1 + 调度 | `GET/POST /api/intel/tasks`、`PATCH/DELETE /api/intel/tasks/:id`、`POST /api/intel/tasks/:id/run`、`GET /api/intel/task-runs`；`ai_tasks`、`ai_task_runs`；Cron `*/15`、`computeNextRun`、`run_key` 幂等 | 任务/对象/计划时刻 | 已接入（生产任务 0 行） |
| 09 | 巡检项、巡检执行、发现 | D1 + 领星 | `GET/POST /api/intel/inspections`、`PATCH/DELETE /:id`、`POST /api/intel/inspections/run`、`GET /api/intel/findings`；`inspection_items`（20 项内置，18 active）、`inspection_runs`、`inspection_findings` | 巡检项 × 对象 | 已接入（部分数据源 pending） |
| 09 | 数据源能力 | D1 | `GET /api/intel/sources`；`data_source_capabilities` | 数据源/工具 | 已接入 |
| 09 | 任务优先级、负责人、失败重试、通知渠道、结果验证、独立尝试表 | — | `planned`；`ai_task_runs` 已有运行记录，独立 attempts 表未建 | — | 尚未实现 |
| 10 | 文档、版本、分块、检索、规则、冲突、发布 | D1 | `GET/POST /api/intel/knowledge`、`/search`、`/rules`、`/conflicts`、`/:id`、`POST /:id/publish`；`knowledge_documents`、`knowledge_versions`、`knowledge_chunks`、`knowledge_rules` | 文档/规则 × 站点/产品/有效期 | 已接入（生产为空） |
| 10 | 调用记录、复盘转知识、审核流 | — | `planned`；10 页调用日志暂无独立表 | — | 尚未实现 |
| 11 | 规则助手会话/消息、计划草案、任务预览/确认 | D1 + 领星实时 | `GET /api/intel/assistant/sessions`、`GET/POST /sessions/:id`、`POST /api/intel/assistant/chat`、`POST /api/intel/assistant/task/confirm`；`ai_assistant_sessions`、`ai_assistant_messages` | 会话 × 消息 | 已接入（规则引擎，非 LLM） |
| 11 | AI 账号、MCP 令牌、Read/Write、调用审计、工具注册表 | D1 | `GET/POST /api/ai/accounts`、`/accounts/:id/(token|revoke|enable|disable|logs)`、`GET /api/ai/logs`、`/api/ai/tools`、`POST /api/ai/tools/sync`、`GET /api/ai/connect-info`；`ai_accounts`、`ai_tokens`、`mcp_call_logs`、`mcp_tool_registry` | 账号/令牌/调用 | 已接入 |
| 11 | 内置模型配置状态、对话、会话、消息、用量、预算 | D1 + 官方模型 API | `GET /api/models/meta`、`/status`、`/configs`、`/usage`、`/sessions`、`/sessions/:id`、`POST /api/models/chat`；`ai_model_configs`、`ai_model_chat_sessions`、`ai_model_chat_messages`、`ai_model_usage` | 配置 × 会话 × 请求 | 后端与第 11/12 页 UI 已实现，真实模型调用未验证 |
| 11 | 专项模型分配、调用策略（超时/重试/并发/Token/费用上限/复用/轮次）、独立 AI 调用记录视图 | — | `planned`；现有预算字段在 `ai_model_configs`，无跨页策略表 | 页面/能力 | 尚未实现 |
| 12 | 软件连接、配置、凭证、检测、MCP Profile | D1 | `GET /api/integrations`、`GET/PATCH /api/integrations/:key`、`POST /:key/test`、`POST /credentials`、`POST /credentials/:id/test`、`DELETE /credentials/:id`、`POST /mcp/(connect|recheck|tools|disable|enable)`；`integrations`、`integration_configs`、`integration_credentials`、`integration_checks`、`integration_mcp_profiles` | 连接 × 凭证 | 已接入 |
| 12 | 模型配置、密钥轮换/回滚、连接测试、启用/停用/默认 | D1 + 官方模型 API | `GET/POST /api/models/configs`、`GET/PATCH /configs/:id`、`POST /configs/:id/(test|enable|disable|default|keys/rollback)`；`ai_model_configs`、`ai_model_key_history` | 配置 | 已实现，真实调用未验证 |
| 12 | 客户主体、店铺授权、未映射审计 | D1 0012 | `GET /api/models/identity/audit`；`business_entities`、`business_entity_stores`；客户/店铺/绑定管理 API `planned` | 主体 × 连接 × 店铺 × 站点 | 后端基础已实现，管理 API/UI 未实现 |
| 12 | 数据能力与映射、接口权限、连接测试运行记录 | D1 | `data_source_capabilities`（0010/0011）；`GET /api/intel/sources`；完整映射 CRUD/权限授予 `planned`；`audit_logs`、`mcp_call_logs` 已有日志 | 指标 × 来源 × 粒度 | 部分实现 |

## 4. 业务时区与刷新机制

- 默认业务时区：`Asia/Shanghai`（现有 01 页按北京时间；任务支持 IANA 时区 `computeNextRun`；店铺业务时区如后续确认需记录在店铺授权中）。
- D1 持久数据：写入即刷新，页面按需重新拉取；跨页变更通过刷新/事件重载当前产品上下文。
- 领星实时数据：每次请求按需读取，不持久化原始响应；页面提供显式刷新，禁止把上一次结果冒充实时。
- 任务调度：Cron `*/15 * * * *` 任务调度，`15 1 * * *` 每日运营同步（默认关闭）；幂等 `run_key`，30 分钟过期保留尝试后补跑。
- 超时/异常：上游超时、限流、鉴权失败统一映射为 `upstream_error`，保留错误码与时间，不显示 0。
