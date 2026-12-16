# P08-002 十二页功能全面审计矩阵

> 审计日期：2026-12-16 ｜ 基线：`main` @ `6f609eb`（生产 0.8.0）｜ 方法：源码（前端 / 后端 / API / 迁移 / 测试）+ 生产匿名探测 + 历史报告交叉核对

## 0. 审计口径

- 本审计**只依据实际源码、迁移文件、测试与实际探测**；不因页面存在、按钮存在或历史文档自称"已完成"而判定完成。
- 八维度：前端界面 / 后端逻辑 / API 接口 / 数据库结构 / 真实业务数据 / 身份及权限验证 / 自动化测试 / 生产环境验收。
- 状态取值：`未实现`、`部分实现`、`已实现但未测试`、`已通过模拟数据测试`、`已通过真实数据测试`、`已部署但未完成生产验收`、`已完成生产验收`、`因外部条件阻塞`。
- 「生产验收」本轮仅能做匿名探测（`/` `/products` 302、`/mcp` 405/401）；登录态验收需管理员会话，**未做**，一律不计为已完成生产验收。
- 完成率不计算单一百分比；如需汇总，口径为「主状态=已完成生产验收」的页面数 ÷ 12。

## 1. 十二页总览矩阵

图例：✔ 存在且完整 ｜ ◐ 部分 / 有条件 ｜ ✘ 缺失 ｜ ? 未验证

| # | 页面 | 前端 | 后端 | API | DB | 真实数据 | 身份权限 | 自动化测试 | 生产验收 | 主状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | 运营工作台 | ✔ | ◐ | ◐ | ◐ | ✘ 经营指标 | ✔ 会话 | ✘ 专用 | ✘ | 部分实现 |
| 02 | 产品运营中心 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | ◐ | 已部署但未完成生产验收 |
| 03 | 运营节奏与计划 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | ✘ | 部分实现 |
| 04 | 市场与竞品 | ◐ | ✔ | ✔ | ✔ | ◐ | ✔ | ◐ | ✘ | 部分实现 |
| 05 | 关键词与广告 | ◐ | ✔ | ✔ | ◐ | ◐ | ✔ | ◐ | ✘ | 部分实现 |
| 06 | 价格与利润 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | ✘ | 部分实现 |
| 07 | 库存与货件 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ◐ | ✘ | 部分实现 |
| 08 | 运营记录 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ◐ | ✘ | 部分实现 |
| 09 | 任务与巡检 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | ✘ | 部分实现 |
| 10 | 运营知识库 | ✔ | ✔ | ✔ | ✔ | ✘ 生产为空 | ✔ | ✔ | ✘ | 已部署但未完成生产验收 |
| 11 | AI 智能中心 | ✔ | ◐ | ◐ | ◐ | ◐ | ✔ | ✘ | ✘ | 部分实现 |
| 12 | 软件对接中心 | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | ◐ | 已部署但未完成生产验收 |

**汇总口径**：12 页中 0 页达到「已完成生产验收」；**部分实现 9 页**（01、03、04、05、06、07、08、09、11）；**已部署但未完成生产验收 3 页**（02、10、12）。

## 2. 逐页审计

### 01 运营工作台

- **已实现**：`public/index.html` + `public/app.js` 的 `renderOverview()`；`GET /api/overview`（系统运行、集成计数、检测记录、最近日志）与 `GET /api/intel/overview`（北京时间业务日、今日巡检记录数、待处理计划数、全部任务数、已发布知识数）；快捷链接到巡检 / 计划 / 任务 / 知识 / 软件对接；`workspace.js` 01 号导航。
- **已验证**：生产 `GET /` 302、`/login` 可访问（匿名）；登录后页面内容本轮未验证。
- **未完成**：销售 / 利润 / 广告 / 库存汇总（未接任何汇总查询或实时读取）；经营异常提醒（仅对接异常计数）；重点运营事项 / 待办任务列表；AI 经营诊断入口（只有跳转链接）；对其他十一页的数据汇聚与联动。
- **真实数据状态**：仅 D1 系统计数；无经营指标数据。
- **测试状态**：无专门测试（`release.test.js` / `studio.test.js` 覆盖导航与旧地址下线，不覆盖工作台内容）。
- **生产验收状态**：未完成（仅匿名层）。
- **存在问题**：页面定位仍是"系统总览 + 少量运营计数"，与"统一经营管理入口"差距最大。
- **下一步**：接入经营指标汇总（复用 `lingxing-live` 实时读取或 D1 快照）、异常提醒、待办事项、AI 诊断入口。

### 02 产品运营中心

- **已实现**：`public/products.html/.js`（店铺 → 父/子 ASIN、人工品名、标签、搜索、同步）、`public/product.html/.js`（详情 + 7 个 tab）、`GET /api/products*`、`/api/operations/product/:id`、`/api/intel/live/product`；迁移 0006/0007/0008；`src/live-identity.ts` 身份校验；产品同步调用领星只读工具。
- **已验证**：本地单测 `products.test.ts`(10)、`live-identity.test.ts`(10)、`operations.test.ts`(8)、`test-listings.test.js`(2) 通过；历史上生产有真实读成功记录（0.7.2 之前）。
- **未完成**：多 SKU 数据覆盖的真实测试连接验证；店铺 / 站点字段与归属的统一展示（`mid` 站点由实时层推导，未成为档案字段）；产品运营状态 / 生命周期（无字段）；近 30 天业绩 / 近 90 天毛利依赖点击后按需读取，未持久化；生产登录态验收。
- **真实数据状态**：产品档案来自领星 `erp_listing` 同步（历史记录 1980 条 active）；实时读取走 `src/lingxing-live.ts`（listing / performance / profit），行级身份校验（`selectLiveRow`）。
- **测试状态**：单测覆盖（模拟数据 / 本地 SQLite）；真实数据测试仅历史记录。
- **生产验收状态**：部分（历史工具调用成功；本轮未登录复核）。
- **存在问题**：`verifyTestListings` 仅测试环境可用；多 SKU 场景只取 MSKU 匹配，覆盖率未证明；`price_list` 需实测。
- **下一步**：先补 `sid/store_id`、`price_list` 与多 SKU 测试；统一产品／店铺／站点／SKU 身份模型。

### 03 运营节奏与计划

- **已实现**：`public/calendar.html/.js`（年/月/周/日、跨日、筛选、移动端）；`/api/operations/calendar`、`/api/operations/price-plans`；`/api/intel/plans`、`/plans/:id`、`/confirm`、`/recalc`；`ai_plan_versions` / `ai_plan_items` / `plan_dependencies`；AI 助手生成计划草案（七阶段）、人工确认后写日历 / 价格计划 / 内部任务；重算生成新版本、不覆盖原计划。
- **已验证**：`intelligence.test.ts`(16)、`operations.test.ts`(8)、`scenario.test.js`(4) 通过；历史记录：本地 `ai1_plan_confirm` 3/3 成功。
- **未完成**：运营目标（无目标实体 / 表）；日 / 周 / 月计划模板与周期计划对象（目前只有事件、价格计划与 AI 计划条目）；广告计划、库存计划（无独立对象）；计划审批流（仅 `confirmPlan` 人工确认，无多级审批）；计划与实际执行的偏差比较；计划回滚（只有"重算生成新版本、保留旧版"，无显式回滚接口）；计划 → 任务关联字段未回写（创建任务后未见 `task_id` 保存）；生产计划为 0 行。
- **真实数据状态**：日历 / 价格计划是 D1 内部记录；AI 计划依赖实时数据 + 已发布知识（生产知识为 0）。
- **生产验收状态**：未完成。
- **下一步**：补计划目标、广告/库存计划、偏差对比与回滚；打通计划 → 任务 → 执行结果。

### 04 市场与竞品

- **已实现**：`/products?view=competitors` 为入口（实际需选商品进入 `/product?id=…&view=competitors`）；`public/product.js` 竞品 tab；`/api/operations/competitors*`（档案、关联、快照、历史、同步、人工观察、活动）；`lingxing-live.fetchCompetitor`；表 `competitors`、`product_competitor_links`、`competitor_price_snapshots`、`competitor_rating_snapshots`、`competitor_activity_records`。
- **已验证**：`operations.test.ts` 覆盖部分竞品逻辑；`lingxing-contract.test.js` 2 项通过。
- **未完成**：无独立全局市场页（只能在单个产品下看竞品）；全市场数据 / 类目排名 / 市场趋势未接入；竞品排名未实现；竞品异常提醒未实现；活动记录数据源待接入（前端已显示"数据源待接入"）；生产真实竞品数据仅历史少量记录。
- **真实数据状态**：竞品档案与快照部分来自领星、部分为人工观察；「单个竞品样本」明确不代表全市场。
- **生产验收状态**：未完成。
- **下一步**：补市场级视图与排名、竞品异常提醒；明确数据来源与更新时间字段。

### 05 关键词与广告

- **已实现**：`product.js` 广告 tab（点击「读取店铺广告」按需请求 `/api/intel/live/product?include=ads,keyword`）；`lingxing-live.fetchAds`（`ad_auth_shops` → `ad_campaign_report`，店铺级）、`fetchKeywordRanking`、`fetchSearchTerms`；Campaign / 广告组数据、花费、销售额、ACOS、ROAS、预算、超出预算标记；关键词仅展示"跟踪关键词数量"。
- **已验证**：`live-identity.test.ts`、`lingxing-contract.test.js` 通过；历史记录：广告 / 关键词为部分支持。
- **未完成**：独立页面（目前是产品详情 tab，且广告为**店铺级**，不能按 ASIN 隔离）；搜索词明细未在 UI 展示（`fetchSearchTerms` 仅巡检调用）；TACOS 未计算；广告优化建议未实现；广告效果历史趋势 / 预算追踪未实现；`keyword_observations` 表无数据源（`ai1_keyword_observations` 返回空并标注待接入）；广告数据不落库（按需读取）。
- **真实数据状态**：依赖领星 MCP 实时返回；本轮无 token 未能实测；`ad_campaign_group_report` 等存在部分支持。
- **生产验收状态**：未完成。
- **下一步**：补搜索词明细、TACOS、优化建议；明确店铺级口径展示；接入关键词观察数据源。

### 06 价格与利润

- **已实现**：`product.js` 利润 tab + `public/scenario-math.js`（贡献利润、广告 CPA / 保本单价、90 天库存情景）；`lingxing-live.fetchProfit` 调 `query_order_profit_list`，读取 `gross_profit`、`gross_margin`、`net_gross_margin`、`amount`、`volume`、`unit_profit`、`purchase_costs`、`logistics_costs`、`fulfillment_fee`、`selling_fee`、`ad_spend`、`total_costs`、`currency`；`price_list` 一致性校验（`selectLiveRow` profit 分支）；价格计划与价格观察表。
- **已验证**：`live-identity.test.ts`（利润 `price_list` 规则）、`scenario.test.js`(4 条公式与日期边界测试) 通过。
- **未完成**：利润目标；汇率换算（不同币种分开展示，未做换算）；`price_list` 真实覆盖率、多 SKU 汇总口径、统计周期一致性未实测；FBA 费 / 物流费 / 广告费的真实字段映射需测试连接核对；退款等成本项未见独立字段；利润数据不落库（按需读取）。
- **真实数据状态**：实时字段映射已写，但未在本轮验证；历史记录显示 0.7.x 之前未完成真实利润验证。
- **生产验收状态**：未完成。
- **下一步**：用测试连接验证 `price_list` 与利润口径；补利润目标、汇率与成本口径文档；与 03/07 联动。

### 07 库存与货件

- **已实现**：`product.js` 库存 tab（最新快照、7/14/30 天销量与预测、90 天情景图、子体明细）；`/api/operations/inventory/:id`、`/history`；`operations.computeForecast`；`lingxing-live.fetchShipments`、`fetchInventoryAge`；表 `product_inventory_snapshots`、`product_inventory_forecasts`；同步任务采集。
- **已验证**：`operations.test.ts`(8) 通过；历史记录：551 条快照 / 482 条预测。
- **未完成**：库龄数据 `data=null`（待接入）；QA 无工具；在途库存 / 货件状态 UI 未完整展示（`fetchShipments` 仅在巡检调用）；库存周转率、滞销风险、补货建议、库存资金占用未实现；90 天预测为前端情景测算，未接入真实计划与货件转可售日；货件来源未接。
- **真实数据状态**：快照与预测来自 D1 历史同步；实时货件 / 库龄部分支持。
- **生产验收状态**：未完成。
- **下一步**：补货件状态展示、库龄、周转 / 滞销与资金占用；预测接入真实计划。

### 08 运营记录

- **已实现**：`product.js` 日志 tab；`/api/operations/logs` CRUD 与 `/logs/:id/revisions`；表 `product_operation_logs`、`product_operation_log_revisions`；记录操作前后、原因、后续观察，编辑保留修订。
- **已验证**：`operations.test.ts` 部分覆盖；本地 SQLite 测试通过。
- **未完成**：价格调整 / 广告调整记录未自动写入运营日志（价格计划、AI 计划仍分散在各自表）；AI 建议记录（`ai_assistant_messages`）未与产品运营记录关联展示；人工决策记录 / 运营复盘无独立对象（V2 报告提到"复盘草稿"，但代码中未见 `review` 实体）；执行前后数据对比不完整；无执行结果验证。
- **真实数据状态**：仅人工录入；当前生产记录数量未复核。
- **生产验收状态**：未完成。
- **下一步**：统一运营事件流（价格 / 广告 / 计划 / AI 建议 / 人工决策），补复盘对象与执行结果。

### 09 任务与巡检

- **已实现**：`public/intel.html/.js` 任务中心 + 巡检 tab + 发现表；`/api/intel/tasks*`、`/task-runs`、`/inspections*`、`/findings`、`/sources`；`intelligence.ts` 任务 CRUD / 手动执行 / `runDueTasks`（Cron `*/15`）/ 幂等 `run_key` / 时区 `computeNextRun` / 巡检 20 项内置（18 active，2 pending：库龄、QA）；`data_source_capabilities`。
- **已验证**：`intelligence.test.ts`(16) 通过；历史记录：生产 20 巡检（18 active / 2 pending）；V2 第二批称已做调度去重。
- **未完成**：任务优先级字段（`ai_tasks` 未见 priority）；任务分配 / 负责人；失败重试机制未见明确实现；任务与计划的双向关联不完整；任务完成后的结果验证；异常提醒推送（无通知渠道）；生产任务 0 行。
- **真实数据状态**：巡检调用 `lingxing-live` 实时读取（部分数据源部分支持）。
- **生产验收状态**：未完成。
- **下一步**：补优先级 / 分配 / 重试 / 通知 / 结果验证；与计划、运营记录打通。

### 10 运营知识库

- **已实现**：`intel.html` 知识库 tab；`/api/intel/knowledge`、`/search`、`/rules`、`/conflicts`、`/:id`（CRUD、发布）；表 `knowledge_documents`、`knowledge_versions`、`knowledge_chunks`、`knowledge_rules`；版本、发布状态、站点/产品/有效期过滤、规则冲突、检索引用。
- **已验证**：`intelligence.test.ts` 覆盖知识逻辑；历史记录：本地知识检索命中已发布文档。
- **未完成**：**生产知识库为空（文档 0 / 规则 0 / 分块 0）**；未导入真实文档；复盘转知识机制未见实现；用户权限仅管理员（无细粒度权限）；规则审核流不完整；独立规则（无文档）审核待补。
- **真实数据状态**：无真实生产内容。
- **生产验收状态**：未完成。
- **下一步**：导入并发布真实运营知识（价格、活动、广告、库存、SOP、案例）；补复盘转知识。

### 11 AI 智能中心

- **已实现**：`intel.html` AI 助手 tab（多轮会话、产品候选、任务/计划预览、确认按钮、工具 chip）；`/api/intel/assistant/*`；`/ai` 页（AI 账号、令牌、Read/Write、调用审计）与 `/api/ai/*`；`assistantChat` 为**规则 / 意图引擎**（`detectIntent`），读取真实产品详情 + 实时快照（listing/performance/profit/competitor）+ 已发布知识检索 + 生成计划草案/任务预览；`ai_accounts`、`ai_tokens`、`mcp_call_logs`。
- **已验证**：`intelligence.test.ts`(16) 通过；历史记录：本地计划确认 3/3 成功。
- **未完成**：**无真实 LLM 模型 API 接入**（无供应商 key 配置、无模型选择、无 Token 消耗、无费用统计、无预算限制、无模型调用日志）；`ai-api.ts` 仅登记平台能力（豆包本地自定义连接器、DeepSeek 桌面端、其他待评估）；跨页面综合数据分析、经营诊断、策略建议、情景分析（仅产品页前端计算器）、知识库调用（只有已发布文档，生产为 0）；AI 操作权限与人工审批仅覆盖计划/任务确认；外部豆包云端连接受平台限制。
- **真实数据状态**：能读产品实时数据与 D1 数据；生产知识为空。
- **生产验收状态**：未完成。
- **下一步**：经用户授权后接入真实模型 API（费用与预算、调用审计），再做诊断 / 建议 / 情景分析的评测。

### 12 软件对接中心

- **已实现**：`index.html#/integrations` + `app.js`；`/api/integrations*`、`/api/integrations/:key/mcp/(connect|recheck|tools|disable|enable)`、凭证加密 / 测试 / 切换 / 回滚；`integrations.ts` 适配器、`mcp.ts` Streamable HTTP 客户端；`gateway.ts` MCP 网关（Bearer、tools/list、tools/call、审计、限流）；表 `integrations`、`integration_configs`、`integration_credentials`、`integration_checks`、`integration_mcp_profiles`、`request_limits`、`ai_accounts`、`ai_tokens`、`mcp_call_logs`。
- **已验证**：`mcp.test.ts`(28)、`gateway.test.ts`(17)、`security.test.ts`(14)、`crypto.test.ts`(10) 通过；生产匿名探测 `/mcp` 405 / POST 401；历史记录：领星 MCP connected、1 个生效账号；P07-002 四工具隔离本地矩阵通过。
- **未完成**：客户级授权与连接路由（V2 矩阵明确缺口：现有 `integration_key + store_id` 不足以证明客户归属）；多账号授权隔离未实现；真实接口分页完整性 / 数据重复/缺失未在真实连接验证；接口异常与调用日志已有（`mcp_call_logs`），但无告警；领星实时连接本轮未复核。
- **真实数据状态**：历史记录有真实连接与 38 次同步；本轮未做实时连接测试。
- **生产验收状态**：部分（匿名门禁已验证；登录态连接测试未做）。
- **下一步**：补客户授权 / 连接路由模型，再做真实分页与多账号隔离验证。

## 3. 共性问题（跨页）

1. **真实数据未闭环**：生产知识库、计划、任务均为 0；除历史记录外，本轮无法做登录态真实数据验收。
2. **身份统一**：产品、店铺、站点、SKU、MSKU 的标识散落在多处推导（`live-identity.ts` 仅做行级校验），缺少统一身份服务；客户级归属缺失。
3. **数据缺失默认处理**：`completeSum` / `selectLiveRow` 对缺失返回 null（未静默转 0），但部分 UI 仍用 `?? "数据不足"` 与 `—` 混用，需统一口径。
4. **页面形态**：04–08 实际是产品详情下的 tab（需从 `/products?view=…` 选商品进入），不是独立全局页面；导航文案会被理解为独立页面。
5. **测试**：本地 146 项单测通过，但浏览器用例 2 项跳过（需 `CHROME_BIN`）；真实数据 / 生产 E2E 缺口最大。
6. **AI**：当前 AI 助手是规则引擎，不是 LLM；不得在对外报告中称为"AI 智能决策"。

## 4. 建议的开发优先顺序（对应 P08-005，待用户确认）

- 第一批：02 产品运营中心、12 软件对接中心（身份、数据来源、权限）。
- 第二批：03 运营节奏与计划、06 价格与利润、07 库存与货件。
- 第三批：04 市场与竞品、05 关键词与广告。
- 第四批：08 运营记录、09 任务与巡检、10 运营知识库。
- 第五批：11 AI 智能中心、01 运营工作台。
- 跨页联动（P08-006）与真实数据基础（P08-003）先行。