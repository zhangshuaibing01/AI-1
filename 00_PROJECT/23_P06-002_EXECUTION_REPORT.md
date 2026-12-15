# P06-002 领星 MCP 实时数据 + AI-1 对话式助手 · 执行报告

> 执行日期：2026-12-15 ｜ 执行者：豆包工作
> 项目：AI-1 ｜ 仓库：<https://github.com/zhangshuaibing01/AI-1>
> 线上：<https://ai-1.sorilo-uk.com/>
> 版本：`0.7.0`
> 前置：P06-001 V1.0 已生产部署

## 一、交付结论

P06-002 在 P06-001 基础上完成增量建设，没有重建已有模块，没有重置生产库。

**已完成并部署**

- 领星（用户称“零星”）MCP 12 项原“待接入”数据逐项真实调查，输出 A/B/C/D 分类。
- 新增 `src/lingxing-live.ts` 实时读取层：按请求现场调用 MCP，只返回归一化字段，不落 D1/KV/R2/本地文件。
- 10 项巡检从 `pending` 转为可执行，2 项保持待接入；新增 12 条数据源能力映射。
- AI 助手从表单式改为聊天式：历史会话、多轮上下文、产品候选、工具调用 chip、知识引用、计划/任务预览与确认。
- 新增内部 MCP 只读工具 `ai1_live_product`；内部工具 28 个，总工具 32 个。
- 生产部署 `0.7.0`，`/api/health` 返回 `version=0.7.0`、`database=ok`。

**受阻，未宣称完成**

- 豆包官方账号级“AI-1 反向调用豆包智能能力”未找到受支持方式。B6 及依赖 B6 的完整对话验收标记为**受阻**。
- 生产管理员真实登录后的 UI 端到端测试未执行：管理员密码与生产 `SESSION_SECRET` 不在执行环境，未伪造会话。

**状态口径**：本报告严格区分“已实现 / 已部署 / 已验证 / 部分支持 / 待接入 / 受账号能力限制 / 未完成”，不把本地测试冒充生产测试，不把工具注册冒充真实调用，不把规则引擎冒充豆包大模型。

## 二、执行前基线

| 项 | 状态 |
| --- | --- |
| GitHub main HEAD | `5a0b6644a2f6acf491cb84b3de1f68952f2c9cc8` |
| 生产 Worker | `0.6.0`，Version `18d12a4a-dd63-420e-a6b6-cf0363bd144c` |
| 生产 D1 | 20 巡检 / 13 数据源 / 1980 产品 / 0 任务 / 0 知识文档 |
| 领星集成 | `status=connected`，`base_url=https://openmcp.lingxing.com/mcp-servers/lingxing-mcp` |
| 领星工具索引 | 1107 条；元工具 `help` / `search` / `action` / `approval_status` |
| AI-1 内部工具 | 27 个；总工具 31 个 |

检查方式：读取 GitHub `README.md`、`AGENTS.md`、`00_PROJECT/03_ARCHITECTURE.md`、`05_PROGRESS.md`、`08_INTEGRATION_REGISTRY.md`、`10_ACCEPTANCE.md`、`21_P06-001_EXECUTION_REPORT.md`、`22_P06-001_FINAL_STATE.md`；读取生产 D1 `integrations` / `integration_credentials` / `inspection_items` / `data_source_capabilities`；读取 `src/gateway.ts`、`src/intelligence.ts`、`src/intelligence-api.ts`、`src/operations-mcp.ts`、`public/intel.*`。

## 三、领星 MCP 实际工具与调用方式

领星 MCP 不是“一个业务工具对应一个 AI-1 工具”，而是 4 个元工具 + 1107 条工具索引：

- `help`：按关键词找 `toolId`，支持 offset / limit（≤50）/ query。
- `search`：按 `toolId` 取 `inputSchema`。
- `action`：传 `toolId` + `params` 执行真实工具。
- `approval_status`：查询需要审批的调用状态。

关键调用约束（真实测试得到）：

- `action` 的参数键必须是 `params`，不是 `arguments`。
- `erp_listing` 必填 `offset`、`length`、`pvi_ids`；`pvi_ids` 空字符串也必须传。
- `ad_campaign_report` 不接受 `asin`；`sku` 过滤实际未生效；排序字段为 `spends`；首行可能是汇总空行。
- `ad_campaign_group_report` 的 `length` 最大 200；传 1000 返回 422；`asin` / `sku` 过滤未生效。
- `get_fba_shipment_list` 必填键包含 `shipment_status[]`、`seniorSearchList[]` 等带方括号键。
- `ad_campaign_search_term_report` 支持 `parent_asin[]`；首行 `query=null` 是汇总行，必须跳过。

## 四、12 项数据能力调查表

分类定义：

- **A 完整支持**：一个工具可取得巡检/分析所需核心字段。
- **B 部分支持**：有真实字段，但缺关键字段，或只能到店铺级。
- **C 可组合计算**：多个工具组合可计算，需明确公式与来源。
- **D 暂不支持**：当前账号/工具无可用字段。

| # | 项目 | 分类 | 实际工具 | 真实字段 / 结论 |
| --- | --- | --- | --- | --- |
| 1 | Buy Box | B 部分支持 | `query_erp_competitive_monitor`；`query_product_performance_asin_lists` | 有 `buybox_price`、`init_buybox_price`、`trend_data`、`fba_seller_num`、`fbm_seller_num`、`small_ranks`、`buy_box_percentage`；**没有购物车归属卖家、是否本店获得购物车、Buy Box 状态字段**。只能做价格/占比类巡检，不能判断“Buy Box 是否被本店拿到”。 |
| 2 | 利润 | A 完整支持（领星 ERP 口径） | `query_order_profit_list` | 返回 `gross_profit`、`gross_margin`、`purchase_costs`、`logistics_costs`、`fulfillment_fee`、`selling_fee`、`spend`、`ads_sp_cost/sd/sb/sbv`、`volume`、`amount`。属于领星成本口径，不称为亚马逊官方利润；窗口内无订单时返回空，显示数据不足。 |
| 3 | 小类排名 | A 完整支持 | `erp_listing` | `small_rank` 返回 ASIN 所属商品小类，例如英国 `B09MVT8LXQ` → `Tablet Stands #517`；`category_rank` 是大类排名（39641），不能替代。 |
| 4 | 库龄 | D 暂不支持（工具存在、无数据） | `business_dashboard_stock_age` | 对英国 6264、美国 6366、多个 ASIN 真实调用均返回 `data=null`；没有可用的库龄区间、长期库存、仓储费字段，保持 `pending`。 |
| 5 | 广告活动组预算 | B 部分支持（店铺级） | `ad_campaign_report` | 返回活动预算、花费、销售额、ACOS、ROAS、超预算标记；`asin` / `sku` 过滤不生效，返回店铺级 780 个活动；不能按 ASIN 隔离。 |
| 6 | 广告组诊断 | B 部分支持（店铺级） | `ad_campaign_group_report` | 返回广告组曝光、点击、花费、订单、ACOS、ROAS；`asin` / `sku` 过滤不生效，`length` 最大 200，返回 990 个广告组时只取花费前 200。 |
| 7 | 广告占比 | A 完整支持 | `query_product_performance_asin_lists` | 有 `ads_sp_cost/sd/sb/sbv`、`ad_sales_amount`、`amount`、`spend`、`acos`、`tacos`、`sessions`、`buy_box_percentage`。计算口径：`ACOS=广告花费/广告销售额`；`TACOS=广告花费/总销售额`；`广告销售占比=广告销售额/总销售额`。缺字段不输出确定结果。 |
| 8 | 搜索关键词诊断 | A 完整支持 | `ad_campaign_search_term_report` | 支持 `parent_asin[]`；返回 `query`、`targeting_text`、`match_type`、曝光、点击、花费、订单、销售额、ACOS、ROAS、`searchrank`。`searchrank` 不是自然排名，不能混用。 |
| 9 | 货件跟进 | A 完整支持 | `get_fba_shipment_list` | 返回 `shipment_id`、`shipment_status`、`is_closed`、目的仓、创建时间、预计送达起止、`item_list`、追踪号。部分货件预计送达为空，显示数据不足。 |
| 10 | QA 回复 | D 暂不支持 | 无 | 1107 条工具索引中检索 `qa` / `question` / 问答 / Q&A，没有 Amazon QA 工具；只有 `customer_review_*` 与 `aftersales_mail_*`，不能用 Review 或站内信冒充 QA。 |
| 11 | 推广词监控 | B 部分支持 | `query_erp_keyword_ranking_asin`；`query_erp_keyword_ranking_keyword` | 前者只返回 `kw_num`（监控词数量），后者只有 `asin_num`，没有逐词排名值；不能输出“关键词自然排名第 N”。 |
| 12 | 流量结构 | B 部分支持 | `query_product_performance_asin_lists` | 有 `sessions`、`sessions_total`、`page_views`、`buy_box_percentage`、广告销售额；**没有自然流量/广告流量拆分字段**，不能声称能拆分流量来源。 |

### 小类排名定义（本项目唯一口径）

**小类排名 = 该 ASIN 在其所属商品小类中的排名。**

- 数据源：`erp_listing.small_rank`，数组元素 `{ category, rank }`。
- 不使用自然排名、广告排名；不使用 `category_rank` 大类排名代替。
- 返回示例：英国 `B09MVT8LXQ` → `Tablet Stands #517`；美国 `B0H4QRZQ7Z` → `Weaving Ball Winders #19`。
- 若 `small_rank` 为空，显示数据不足，不推测。

## 五、实时读取架构与“不持久化”实现

数据流：

```
用户 / 巡检 / 定时任务
  → AI-1 后端权限校验
  → src/lingxing-live.ts callLingxing()
  → 解密 D1 中已保存的领星凭证（复用 P06-001）
  → 领星 MCP action(toolId, params)
  → 归一化为 LiveResult（只保留必要字段）
  → 当前请求内分析 / 展示
  → 请求结束释放；不写原始报文
```

实现要点：

- `src/lingxing-live.ts` 直接读取 `integrations` / `integration_credentials`，复用 `CREDENTIAL_MASTER_KEY` 解密；不要求用户重新输入 MCP Key。
- 只调用读取类工具；没有领星/亚马逊写入调用。
- `pickData` 支持 `{code:1,data:{...}}` 多层解包，遇到 `data` 为数组时停止，避免把列表继续当对象解包。
- `rowsOf` 兼容 `data.data[]`、`data.list[]`、`data.data.list[]`。
- 失败返回 `{ section, code, message }`，区分未连接、超时、权限、字段不完整、凭证解密失败。
- 不建立长期缓存；每次巡检/对话/任务执行现场调用。

不持久化边界：

| 位置 | 是否保存 MCP 原始数据 | 说明 |
| --- | --- | --- |
| D1 `inspection_findings.actual_data` | 否 | 只存诊断摘要（价格、库存、排名、缺失字段、店铺级广告汇总等），不存完整数组/报文。 |
| D1 `ai_task_runs.result_json` | 否 | `metrics.live` 只保留关键数字、排名、错误；不存完整 MCP 响应。 |
| D1 `ai_assistant_messages` | 否 | 只存回复正文、知识引用、工具名/状态元数据；`live_summary` 只在本次响应返回，不落库。 |
| D1 `ai_plan_versions` | 否 | 只存计划字段、知识引用、分析摘要；不存原始数据快照。 |
| KV / R2 | 未绑定 | `wrangler.jsonc` 没有 KV / R2 绑定；Worker 不使用文件系统。 |
| 运行日志 | 否 | `src` 中无 `console.log` / `console.error`；不打印 MCP 响应。 |
| GitHub | 否 | 代码、迁移、虚拟测试数据；无真实业务数据。 |

说明：当前生产 `inspection_findings`、`ai_task_runs`、`ai_assistant_messages`、`ai_plan_versions` 均为 0 行，无法用行内容做“已发生记录”的最终抽样；本报告以代码路径审查、表结构、0 行状态和真实 MCP 调用日志（不落库）作为证据，不宣称已做生产运行抽样。

## 六、巡检中心接入

P06-001 的 20 项巡检不重建，只做增量映射：

- 新增可执行 10 项：`buybox`、`profit`、`ranking`、`ad_budget`、`ad_group`、`ad_share`、`search_term`、`shipment`、`promotion_words`、`traffic`。
- 保持待接入 2 项：`inventory_age`、`qa`。
- 原 8 项继续保留。
- 统一五种结果：正常 / 预警 / 严重异常 / 数据不足 / 待接入。
- 实时巡检最多扫描 5 个产品；`ad_budget` / `ad_group` 只取 1 个产品作为店铺上下文，避免重复店铺级调用。
- 巡检结果展示店铺、产品、ASIN、检查时间、数据来源、完整性、结果、原因、AI 建议；不保存完整原始数据。

生产 D1 核验（2026-12-15）：

- `inspection_items=20`，`active=18`，`pending=2`。
- `data_source_capabilities=25`（P06-001 13 条 + P06-002 12 条）。
- 12 项状态：`buybox`、`profit`、`ranking`、`ad_budget`、`ad_group`、`ad_share`、`search_term`、`shipment`、`promotion_words`、`traffic` = `active`；`inventory_age`、`qa` = `pending`。

## 七、AI 助手对话能力

页面：`https://ai-1.sorilo-uk.com/intel` → “AI 助手”。

已实现：

- 新建对话、历史会话、会话标题、消息持久化。
- 自然语言输入、多轮上下文；Enter 发送，Shift+Enter 换行。
- 产品上下文：`product_id`、会话 `context_json.product_id`、ASIN 正则、产品搜索、代词“它/这个产品/该产品/刚才/同款”。
- 多产品候选：返回候选列表，用户选择后再继续，不擅自选择。
- 店铺识别：英国、美国、德国、法国、意大利、西班牙、荷兰、瑞典、波兰、比利时、爱尔兰、土耳其、阿联酋、沙特、加拿大、墨西哥、巴西、日本、澳大利亚。
- 意图识别：确认、任务、计划、库存、排名、利润、Buy Box、广告、货件、流量、推广词、经营概览。
- 实时 MCP 调用：listing、performance、profit、ads、competitor、shipments、inventory_age、keyword。
- 知识库检索：只检索已发布、当前有效、站点/产品适用的文档；展示标题与版本；冲突时展示冲突。
- 计划生成：实时参考价、七阶段计划、日期推断（黑五/圣诞/未来两周/默认 14 天草案，均标注假设）、知识依据、风险提示。
- 计划确认：用户确认后写入 AI-1 日历/价格计划，逐项返回成功/失败；不写亚马逊。
- 任务预览：识别每周/每天/每月、周几、时间、店铺、产品范围；确认后写入任务中心；确认前不写 `ai_tasks`。
- 任务执行：到达执行时间后现场调用 MCP，不提前同步全部数据；失败显示执行失败/数据不足。
- 权限：管理员会话 + CSRF + 同源；AI 业务权限仍只有读取/写入；写入必须用户确认。

## 八、豆包官方账号级接入调查

### 已确认的事实

- 现有方向是 **豆包工作 → AI-1 MCP**：豆包通过 AI-1 的 32 个工具读取/写入 AI-1 业务数据。
- 这不等于 **AI-1 → 豆包**。AI-1 内部没有调用豆包账号的官方通道。
- P06-001 的 AI 助手是规则引擎 + 知识检索；用户明确禁止把规则引擎冒充豆包大模型。

### 官方文档结论

- 豆包开放平台 MCP Server 文档：MCP Server 是“向豆包提供可调用的业务工具”，由豆包连接外部 MCP 服务、读取工具、由模型选择并调用；方向是豆包调用外部服务，不是外部 Web 应用调用豆包账号。
  <https://open.doubao.com/document/plugin-docs-center/02-mcp/01-mcp-server/introduction-and-use-cases>
- 豆包工作帮助中心“使用插件”：用户创建自定义连接器，把外部 HTTP/STDIO MCP 服务接入豆包任务；同样是豆包侧发起连接。
  <https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins>

### 结论

现有豆包账号没有官方支持的“AI-1 内部直接反向调用豆包智能能力”的方式。

因此：

- P06-002 已建设对话页面与业务工具层，但**不宣称完整豆包对话已完成**。
- **B6“使用豆包本身提供的 AI 能力”标记为受阻**；依赖 B6 的 B1-B5、B7-B20 中“豆包理解/推理”部分也不能宣称全部通过。
- 未改用豆包模型 API、未要求用户提供 API Key、未购买模型 API、未抓取 Cookie、未逆向账号接口、未用其他模型或规则引擎冒充豆包。
- 页面侧栏已明确标注：“豆包账号级反向调用未获官方支持；本页为 AI-1 对话与业务工具层，豆包对话能力标记为受阻。所有写入均需确认。”

## 九、真实 MCP 调用证据

测试方式：独立 Node/tsx 脚本 + 真实领星 Key（不打印 Key），直接调用 `src/lingxing-live.ts` 的 `fetchLiveProduct`；原始报文只在进程内解析，不落库。

### 英国样本 `B09MVT8LXQ`（store 6264，mid 4，GBP，product_id 323788）

- listing：`price=19.99`、`available_qty=0`、`small_rank=[{category:"Tablet Stands",rank:517}]`、`currency=GBP`。
- performance：`amount=0`、`sessions=0`、`buybox=null`、`acos=0`、`tacos=0`（近 30 天无数据，真实结果）。
- profit：`null`（近 90 天订单利润为 0，工具返回空；不是解析失败）。
- competitor：`null`（该 ASIN 未加入竞品监控）。
- shipments：0；keyword：`tracked=false`、`keyword_count=0`。
- errors：`buybox FIELD_INCOMPLETE`、`profit FIELD_INCOMPLETE`。

### 美国样本 `B0H4QRZQ7Z`（store 6366，mid 1，USD，product_id `pc_7d404fb7de4223749ddf4812`）

- listing：`price=59.99`、`available_qty=1141`、`small_rank=[{category:"Weaving Ball Winders",rank:19}]`、`currency=USD`。
- performance：`amount=19207.91`、`sessions=1104`、`buybox=null`、`acos=0.2555`、`tacos=0.1363`。
- profit：`gross_profit=-2745.36`、`gross_margin=-0.0911`、`volume=826`、`currency=USD`。
- ads：`campaign_count=780`、`group_count=200`、`spend_total=22712.42`、`sales_total=106453.3`、`acos=0.2134`；**店铺级**，不是 ASIN 级。
- shipments：1 个；competitor：`null`（未监控）；keyword：`tracked=false`、`keyword_count=0`。
- errors：`buybox FIELD_INCOMPLETE`。

### 其他真实调用

- 搜索词：美国 profile `2976437045857719`，父 ASIN `B0H4QJG48D`，`recordsFiltered=1061`；首行 `query=null` 为汇总，已跳过。
- 广告：英国 80 个活动 / 86 个广告组；美国 780 个活动 / 990 个广告组（只取花费前 200）。
- 货件：`FBA1B10J9Y0T`，`SHIPPED`，`RDU2`，预计 2026-12-20 至 2026-12-27，追踪号为空。
- 竞品：`B0FNCXDYZQ`，美国，Buy Box 39.99，初始 29.99，小类 `Hobby RC Airplanes` 排名 2。

### 已修复的真实 bug

1. `pickData` 把 `data` 为数组的响应继续解包，导致 performance/profit/广告读取失败；已改为数组停止，并新增 `rowsOf`。
2. `ad_campaign_report` 传 `asin` 会 422；已移除，改店铺级。
3. `ad_campaign_group_report` 的 `length=1000` 会 422；已改为 200。
4. 广告活动/广告组是店铺级，已在 `LiveAds` 增加 `scope:"store"`、`asin_filter_supported:false`、`note`，巡检/对话明确提示，不冒充 ASIN 级。
5. `fetchCompetitor` 对未监控 ASIN 返回 `FIELD_INCOMPLETE`，巡检显示数据不足。

## 十、测试与部署

### 本地/云端构建

- `npx tsc --noEmit`：通过。
- `npm test -- --reporter=dot`：8 个测试文件、101 个测试全部通过。
- `npm run build`（`wrangler deploy --dry-run`）：通过，上传 405.31 KiB / gzip 93.60 KiB。
- 新增单测：`ai1_live_product` 为 `read`；只读账号可调用、写入账号不可见；实时工具描述不含部署/GitHub/Cloudflare/数据库结构/亚马逊改价/广告修改语义。

### 生产部署

- Worker：`ai-1`，`APP_VERSION=0.7.0`。
- 生产 Version ID：`235f586c-a66f-4f9c-ac82-af0423171fa7`（最终部署见 `24_P06-002_FINAL_STATE.md`；每次重新部署会更新）。
- `/api/health`：`{"success":true,"service":"ai-1","version":"0.7.0","status":"ok","database":"ok"}`。
- `/intel`、`/products`、`/calendar` 未登录 302；`/mcp` GET 405；`https://1122.sorilo-uk.com/` 200。
- 未登录访问 `/api/intel/live/product` 返回 401 `UNAUTHENTICATED`。

### 界面截图

本地交付截图（未随代码提交入库，最终回复以图片卡片展示）：

- `00_PROJECT/screenshots/P06-002-AI助手-实时查询.png`
- `00_PROJECT/screenshots/P06-002-AI助手-对话.png`
- `00_PROJECT/screenshots/P06-002-移动端-AI助手.png`

说明：截图为本地构建页面 + 演示数据，用于展示对话布局、工具 chip、知识引用、计划卡片与移动端适配；**不是生产管理员登录后的真实业务截图**，不冒充生产验收。

## 十一、权限与安全

- AI 业务权限仍只有读取 / 写入两种。
- `ai1_live_product` 为 `read`；只读账号可见，写入账号不额外获得。
- 所有 `/api/intel/*` 要求管理员会话、CSRF、同源校验。
- AI 助手没有编辑 AI-1 程序、GitHub、Cloudflare、Worker、数据库结构、权限、MCP 配置的工具。
- 没有调用亚马逊改价、广告、库存写入。
- 生产库未重置、未改管理员密码、未改主密钥、未要求重配 Cloudflare 变量、未影响 1122。
- 未将真实业务数据提交公开 GitHub；未购买第三方数据、未接入其他数据源。

## 十二、未完成事项与原因

| 项 | 状态 | 原因 |
| --- | --- | --- |
| 生产管理员 UI 真实登录 E2E | 未完成 | 管理员密码与生产 `SESSION_SECRET` 不在执行环境；未伪造会话。 |
| 生产对话/计划/任务写入实测 | 未完成 | 同上；本地已完成逻辑与单测，生产仅验证健康、鉴权、页面 302。 |
| D1/KV/R2/本地/日志“无原始数据”运行抽样 | 部分完成 | 表结构、代码路径、0 行状态已核验；生产无运行记录可抽样。 |
| 豆包账号级反向调用 | 受阻 | 官方仅支持“豆包调用外部 MCP”，不支持外部 Web 应用反向调用豆包账号。 |
| 库龄 | 待接入 | 工具存在，真实调用 `data=null`。 |
| QA | 待接入 | 领星 MCP 无 Amazon QA 工具。 |
| Buy Box 归属/状态 | 部分支持 | 无购物车卖家/状态字段，只有价格/趋势/占比。 |
| 推广词逐词排名 | 部分支持 | 只有监控词数量，无逐词排名值。 |
| 流量自然/广告拆分 | 部分支持 | 只有会话/浏览量/广告销售额，无来源拆分字段。 |
| 广告活动/广告组 ASIN 级 | 部分支持 | 报表只支持店铺级，`asin`/`sku` 过滤不生效。 |
| 生产凭证解密验证 | 未完成 | 本地 `.dev.vars` 主密钥与生产不同，解密失败；生产沿用 P06-001 已验证的凭证路径，未输出密钥。 |

## 十三、结论

P06-002 的“领星 MCP 实时数据读取”已完成可执行增量：10 项接入、2 项待接入、5 项部分支持、1 项完整支持利润、1 项完整支持广告占比、1 项完整支持搜索词、1 项完整支持货件、1 项完整支持小类排名；原始数据不落持久化存储。

“AI-1 内部对话式助手”已完成页面、多轮上下文、MCP 调用、知识检索、计划/任务预览与确认写入 AI-1 的业务工具层；但**豆包官方账号级反向调用受阻**，不能宣称“AI-1 已能直接使用豆包大模型对话”。该结论不改变技术路线，等待用户确认下一步官方接入方式或接受“AI-1 业务工具助手 + 豆包工作单向调用”的现状。