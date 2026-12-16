# 对接模块登记

| Key | 名称 | 适配器 | 业务级验证 | 当前状态 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `lingxing-mcp` | 领星 MCP | mcp | 是 | 已连接 | Streamable HTTP；`X-Mcp-Key`；三字段一键连接 + 工具发现；模块 ID 仍为 `int-leading-mcp`。ARCH-001 后由豆包直接读取，AI-1 不再作为强制代理 |
| `sif` | SIF | unsupported | 否 | 待适配 | 缺协议、地址、认证与字段定义 |
| `ai-models` | AI 模型 | unsupported | 否 | 待适配 | 缺供应商与模型参数 |
| `github` | GitHub | github | 是 | 未配置 | `GET /user` 校验 Token |
| `cloudflare` | Cloudflare | cloudflare | 是 | 未配置 | `GET /user/tokens/verify` 校验 Token |
| `custom` | 自定义软件 | generic | 否 | 未配置 | 仅 HTTPS 连通性检测 |

## 状态说明

- 未配置：没有生效凭证。
- 待验证：已录入凭证，尚未检测。
- 待适配：没有实现适配器，无法检测（SIF / AI 模型）。
- 已连接但无可用工具：协议握手通过但 `tools/list` 为空。
- 认证失败 / 权限不足 / 地址错误 / 协议不兼容 / 服务限流 / 连接超时：MCP 连接的分级诊断。
- 检测中：检测请求执行中。
- 已连接：真实业务级认证通过（github / cloudflare / 领星 MCP）。
- 连接异常：请求失败或服务异常。
- 凭证失效：401 / 403 等认证失败。
- 已停用：管理员主动关闭。

## 白名单域名

`api.github.com`、`api.cloudflare.com`、`api.openai.com`、`api.anthropic.com`、`openmcp.lingxing.com`、`openapi.lingxing.com`、`api.lingxing.com`、`sif-api.sorilo-uk.com`、`listing-copy-api.sorilo-uk.com`。
新增域名需在 `src/config.ts` 中登记并评审。

## AI 平台（P03-001）

| 平台 | 接入方式 | 状态 | 说明 |
| --- | --- | --- | --- |
| 豆包 | 自定义连接器（HTTP + Authorization） | 部分接入 | 领星 MCP 通过 `lingxing-mcp` CLI 可用；AI-1 MCP 需在本地客户端重新绑定（无云端连接器） |
| DeepSeek | Harness `dsh-mcp-client` | 云端受限 | 需本机/桌面端运行 |
| ChatGPT / Claude / Gemini | 官方远程 MCP | 待验证 | 未验证前不宣称支持 |

## AI-1 对外网关

`https://ai-1.sorilo-uk.com/mcp`，独立令牌鉴权；上游目前仅 `lingxing-mcp`。

## 产品数据读取（P04-001）

| 项 | 值 |
| --- | --- |
| 上游 | 领星 MCP（与 P02 同一连接、同一加密凭证） |
| 读取工具 | `amazon_marketplace_store_options`（店铺）、`erp_listing`（Listing，单页 ≤200） |
| 写入工具 | 无；产品同步与标签均不调用上游写入 |
| 数据落库 | Cloudflare D1 `ai-1-db` 的 `product_stores / product_catalog / product_tags / product_tag_assignments / product_sync_jobs` |
| 对外接口 | `/api/products/*`（管理员会话） |
| 对外页面 | `/products` |

## 产品运营数据读取（P05-001）

| 项 | 值 | 状态 |
| --- | --- | --- |
| 自身价格 | `erp_listing.listing_price` / `regular_price` / `list_price` + `listing_price_currency_code` | 已接入 |
| 自身库存 | `afn_fulfillable_quantity`（可售）、`afn_reserved_quantity`（预留）、`afn_inbound_*`（在途 / 入库）、`afn_unsellable_quantity`（不可售） | 已接入 |
| 自身销量 | `seven_volume` / `fourteen_volume` / `thirty_volume` 与对应 `average_*` | 已接入 |
| 自身评分 | `stars` / `reviews_num` | 已接入 |
| 竞品档案 | `query_erp_competitive_monitor`（只读），参数 `offset`、`length`、`search_field=asin`、`search_value` | 已接入 |
| 竞品当前价 / 币种 | `price` / `buybox_currency` | 已接入 |
| 竞品价格趋势 | `trend_data[].record_date` / `buybox_price` | 已接入（按日快照） |
| 竞品评分 / 评论 | `rating` / `review_num` | 当前值已接入；历史需逐日观察 |
| 竞品活动 | 上游无明确开始 / 结束字段 | 人工记录；未知日期留空 |
| 竞品关键词自然 / 广告排名 | 当前工具不支持 | 待接入（仅建表） |
| 上游写入 | 本阶段不调用任何亚马逊 / 领星写入工具 | 明确禁止 |

生产真实样本：1 个竞品（US）同步得到 11 条价格趋势快照与 1 条评分快照；数据只存 D1。

## AI-1 内部运营 MCP 工具（P05-001）

- 读取（9）：`ai1_product_search`、`ai1_product_get`、`ai1_calendar_list`、`ai1_price_plans`、`ai1_operation_logs`、`ai1_inventory_forecast`、`ai1_competitors`、`ai1_competitor_history`、`ai1_keyword_observations`。
- 写入（9）：`ai1_product_update_name`、`ai1_calendar_create`、`ai1_calendar_update`、`ai1_price_plan_create`、`ai1_operation_log_create`、`ai1_competitor_add`、`ai1_competitor_link`、`ai1_competitor_unlink`、`ai1_competitor_note`。
- 工具总数：上游 4 + 内部 18 = 22；Read 账号仅见 13 个（4 上游 + 9 读）；写调用无权限返回 `-32003`。
- 全部内部工具只操作 AI-1 D1，不转发上游业务写入。

## P06-001 MCP 与数据源（2026-12-15）

### 新增内部 MCP 工具（9）

| 工具 | 类型 | 说明 |
| --- | --- | --- |
| `ai1_task_list` | 读 | 任务与下次运行 |
| `ai1_inspection_list` | 读 | 巡检项目库 |
| `ai1_findings` | 读 | 巡检发现 |
| `ai1_knowledge_search` | 读 | 已发布知识检索 |
| `ai1_plan_list` | 读 | 计划版本 |
| `ai1_task_run` | 写 | 手动执行内部任务 |
| `ai1_inspection_run` | 写 | 执行只读巡检 |
| `ai1_plan_generate` | 写 | 生成计划草案，不写日历 |
| `ai1_plan_confirm` | 写 | 确认计划写 AI-1 内部日历 |

工具总数由 22 增至 31（上游 4 + 内部 27）；只读账号仍只能看到读工具，写工具不转发上游。

### 数据源状态

- 已接入：`erp_listing`、`amazon_marketplace_store_options`、AI-1 库存快照、AI-1 日历、AI-1 知识库。
- 部分接入：竞品监控（价格 / 评分有数据；关键词排名与活动精确起止缺失）。
- 待接入：Ads API、Buy Box、关键词排名、QA、货件、流量结构、真实成本 / 佣金 / 广告费。

## P06-002 领星 MCP 实时数据（2026-12-15）

### 连接与工具

- 集成：`lingxing-mcp`，`status=connected`，端点 `https://openmcp.lingxing.com/mcp-servers/lingxing-mcp`。
- 元工具：`help`、`search`、`action`、`approval_status`。
- 工具索引：1107 条；AI-1 不逐个注册，使用 `action` 动态执行。
- 实时读取层：`src/lingxing-live.ts`，复用已保存的加密凭证，不要求用户重新输入 Key。
- 新增内部工具：`ai1_live_product`（read）；内部 28 个，总 32 个。

### 12 项能力映射

| 项目 | 状态 | 主要工具 | 备注 |
| --- | --- | --- | --- |
| Buy Box | partial | `query_erp_competitive_monitor` / `query_product_performance_asin_lists` | 无购物车归属卖家/状态；只有价格、趋势、占比 |
| 利潦 | connected | `query_order_profit_list` | 领星 ERP 成本口径；无订单时数据不足 |
| 小类排名 | connected | `erp_listing.small_rank` | ASIN 所属商品小类；不用大类/自然/广告排名 |
| 库龄 | pending | `business_dashboard_stock_age` | 真实调用 `data=null` |
| 广告活动组预算 | partial | `ad_campaign_report` | 店铺级；`asin`/`sku` 过滤不生效 |
| 广告组诊断 | partial | `ad_campaign_group_report` | 店铺级；`length` 最大 200 |
| 广告占比 | connected | `query_product_performance_asin_lists` | ACOS / TACOS / 广告销售占比口径明确 |
| 搜索关键词诊断 | connected | `ad_campaign_search_term_report` | 支持 `parent_asin[]`；首行汇总跳过 |
| 货件跟进 | connected | `get_fba_shipment_list` | 部分预计送达为空 |
| QA 回复 | pending | 无 | 无 Amazon QA 工具 |
| 推广词监控 | partial | `query_erp_keyword_ranking_asin` / `query_erp_keyword_ranking_keyword` | 只有监控词数量，无逐词排名 |
| 流量结构 | partial | `query_product_performance_asin_lists` | 无自然/广告流量拆分字段 |

### 数据不持久化

- 原始 MCP 响应不写 D1 / KV / R2 / 本地文件 / 日志 / GitHub。
- `inspection_findings.actual_data` 只存诊断摘要；`ai_task_runs.result_json` 只存关键指标与错误；`ai_assistant_messages` 只存正文、知识引用、工具元数据。
- 无 KV / R2 绑定；`src` 无 `console.log` / `console.error`。

### 豆包方向

- 现有：豆包工作 → AI-1 MCP（32 工具）。
- 未实现：AI-1 → 豆包账号（官方无反向调用方式）。
- 结论：B6 及完整豆包对话验收受阱；未使用模型 API / API Key / Cookie / 逆向 / 其他模型 / 规则引擎冒充。

## ARCH-001 双 MCP 架构登记（2026-12-15）

### 连接关系

| 连接 | 端点/形态 | 当前状态 | 用途 |
| --- | --- | --- | --- |
| 领星 MCP | `https://openmcp.lingxing.com/mcp-servers/lingxing-mcp` | 已连接；当前云端环境以 `lingxing-mcp` 技能 CLI 调用，`help` 只读验证成功 | 豆包直接读取实时经营数据 |
| AI-1 MCP | `https://ai-1.sorilo-uk.com/mcp` | 生产存在 1 个豆包账号（read=1 / write=0）与历史调用记录；**当前会话未暴露 AI-1 MCP 工具** | 豆包读写 AI-1 产品、知识、计划、日历、任务、巡检 |

> 重要：历史调用记录不等于当前会话已连接。豆包侧需重新绑定 AI-1 MCP 后，才能按 ARCH-001 直接读写。

### AI-1 MCP 工具边界

- 内部工具 28 个：15 read + 13 write；其中 `ai1_live_product` 自 P07-002 起不再对外暴露。
- 上游领星元工具 4 个（`lingxing_help` / `lingxing_search` / `lingxing_action` / `lingxing_approval_status`）：**自 P07-002 起全部下线**，不对外暴露、不允许直接调用。
- 对外可见数量：只读身份 **14**，读写身份 **27**（0.7.1 时代为 15 / 28）。
- 直接调用任何代理工具返回 `-32010 LINGXING_PROXY_DISABLED`，不触达领星上游。
- **架构目标已落地：** AI-1 MCP 不再向豆包暴露任何领星入口；`ai1_live_product` / `ai1_inspection_run` / `ai1_plan_generate` 中前者的对外入口已关闭，后两者仍为 AI-1 自身页面/后台/兼容能力。

### 已确认的 MCP 能力缺口

| 缺口 | 影响的流程 |
| --- | --- |
| 无 `ai1_plan_create` / `ai1_plan_version_create` | 豆包不能把自己生成的计划交给 AI-1 保存 |
| 无 `ai1_plan_get` / `ai1_plan_recalc` | 不能读单计划详情、不能通过 MCP 做参考价重算 |
| 无 `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs` | 豆包不能直接创建/管理任务 |
| 无 `ai1_knowledge_rules` / `ai1_knowledge_conflicts` / `ai1_knowledge_doc_get` | 不能读取结构化规则与冲突 |
| 无 `ai1_inspection_rule_get` / `ai1_inspection_finding_create` | 不能按规则巡检并回写结论 |

### 数据边界

- 领星实时原始数据不复制到 AI-1 D1 / KV / R2 / 本地文件 / 日志 / GitHub。
- AI-1 只保存产品主档、人工品名、标签、计划、日历、任务、日志、知识引用、巡检结论摘要。
- 所有写入必须经过 AI-1 后端权限校验；MCP 不直接修改亚马逊实际价格、广告、库存。

## P07-002 领星代理隔离与豆包连接方式（2026-12-15）

### AI-1 MCP 对外工具面（0.7.2）

| 身份 | `tools/list` 数量 | 是否可见 `lingxing_*` | 直调代理工具 |
| --- | --- | --- | --- |
| 服务只读（AI-1Read） | 14 | 否 | `-32010 LINGXING_PROXY_DISABLED` |
| 服务读写（AI-1Write） | 27 | 否 | `-32010 LINGXING_PROXY_DISABLED` |
| 普通 D1 只读 | 14 | 否 | `-32010 LINGXING_PROXY_DISABLED` |
| 普通 D1 读写 | 27 | 否 | `-32010 LINGXING_PROXY_DISABLED` |

- 拦截发生在 `callUpstream` 之前，审计写 `status=rejected`、`error_code=LINGXING_PROXY_DISABLED`、`integration_key=null`，可据此确认零上游请求。
- `initialize.instructions` 已声明：AI-1 只提供自身业务管理能力，领星经营数据由豆包直接调用自身领星 MCP。

### 豆包连接方式（受平台限制）

| 项 | 结论 |
| --- | --- |
| 云端自定义 MCP 连接器 | 官方不支持（个人版），连接器与 Header 凭证保存在本地客户端 |
| 当前可用通道 | 本地豆包客户端「工作模式 + 本地电脑」任务中的 AI-1Read / AI-1Write |
| 云端任务调用 AI-1 MCP | 不可用（云主机执行环境不加载自定义连接器） |
| 官方替代路径 | 火山方舟 Managed Agents + Vaults，需团队/企业版，不适用当前个人账号 |

## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。
