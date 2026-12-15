# ARCH-001 V1.0 执行报告

> 任务：AI-1 正式架构调整（豆包 AI 大脑 + 领星 MCP 数据源 + AI-1 运营业务管理系统）
> 执行者：豆包工作
> 日期：2026-12-15
> 状态：**架构定义完成；能力核查完成；代码与生产链路未做大规模调整**
> 生产：<https://ai-1.sorilo-uk.com/>（Worker `0.7.0`）

## 一、执行结论

本次完成了 ARCH-001 要求的架构核查、双 MCP 能力核查、文档定稿与差距分析，未执行代码重构、未改生产数据库、未删除任何产品/计划/知识库/MCP 连接。

正式结论：

1. AI-1 定位为 **AI 驱动的亚马逊智能运营管理与执行平台**，不是豆包模型替代品，也不是所有领星数据的强制代理。
2. 正式采用 **双 MCP 独立调用**：豆包直连领星 MCP 读取实时经营数据；豆包直连 AI-1 MCP 读写业务管理能力。
3. 豆包负责思考，领星 MCP 负责数据，AI-1 负责管理和落地。
4. **架构已定义，能力未闭环。** 当前豆包会话未暴露 AI-1 MCP 工具；AI-1 MCP 仍含 4 个领星上游工具；计划创建、任务 CRUD、知识规则、巡检 finding 写入等关键工具缺失；生产知识库与计划/任务为空。
5. 因此本次不宣称“双 MCP 已端到端运行”，也不把文档修改、工具注册或本地测试冒充生产成功。

## 二、GitHub 与 CI

### 2.1 最新 HEAD

本次文档共分 5 次提交写入 `main`：

| 顺序 | Commit | 内容 |
| --- | --- | --- |
| 1 | `1b5ff8b03d753051b30c8bb6993f319eca96f6c0` | 新增 `00_PROJECT/25_AI1_ARCHITECTURE_DECISION.md` |
| 2 | `4a8c5258d73d80f5cf4d1f85086bad4fd3986289` | 追加 `07_DECISIONS.md` ARCH-001 决策 |
| 3 | `3834a6b0fd6087408d1acf31eee3686d88dc9a45` | 更新 `05_PROGRESS.md` |
| 4 | `59ac7dc3c35f0c15c75cf70a3410fed869c91823` | 更新 `08_INTEGRATION_REGISTRY.md` |
| 5 | `38707abc48746cf45c020830c6449e00ef29afda` | 更新 `09_HANDOVER.md` |

> 推送方式：GitHub MCP `push_files`。此前通过 Git 直推使用 `GITHUB_TOKEN` 失败（`Invalid username or token` / 无法读取用户名），未再重复盲试；改用 GitHub MCP 完成远端写入。

**远端 `main` HEAD（报告提交前）：**

```text
38707abc48746cf45c020830c6449e00ef29afda
```

### 2.2 CI

`38707abc` 的 CI 页面：

<https://github.com/zhangshuaibing01/AI-1/commit/38707abc48746cf45c020830c6449e00ef29afda/checks>

结果：**Success**（耗时 27s）。  
包含：安装依赖、类型检查、单元测试、生产依赖安全审计、仓库密钥泄露扫描、构建验证（dry-run）、上传构建产物。  
仅有 1 条 Node.js 20 弃用警告（actions/checkout@v4、setup-node@v4、upload-artifact@v4 被强制运行在 Node.js 24），不影响结果。

> 本报告文件提交后会产生新的 HEAD 与新的 CI；以 GitHub 最终 `main` HEAD 的 checks 页面为准。

### 2.3 修改文件清单

远端已更新：

- `00_PROJECT/25_AI1_ARCHITECTURE_DECISION.md`（新增，架构决策）
- `00_PROJECT/05_PROGRESS.md`（更新进度与 ARCH-001 未闭环项）
- `00_PROJECT/07_DECISIONS.md`（追加 ARCH-001 关键决策 10 条，保留 P06-001/P06-002 历史）
- `00_PROJECT/08_INTEGRATION_REGISTRY.md`（修正领星 MCP 状态，追加双 MCP 登记、工具边界、缺口、数据边界）
- `00_PROJECT/09_HANDOVER.md`（更新交接、当前实际状态、下一阶段事项）
- `00_PROJECT/26_ARCH-001_EXECUTION_REPORT.md`（本报告）

本地另有 `README.md`、`AGENTS.md` 的 ARCH-001 补充草稿，**未纳入本次远端提交**；不作为已交付内容。

## 三、双 MCP 职责

| 系统 | 角色 | 负责 | 不负责 |
| --- | --- | --- | --- |
| 豆包工作 | AI 大脑 | 理解需求、多轮对话、分析经营数据、分析竞品、检索知识、制定策略/价格/广告/活动计划、创建任务、调用 MCP、回写分析结论 | 不自建模型、不接豆包模型 API、不要求 API Key、不反向调用豆包账号 |
| 领星 MCP | 实时数据源 | 店铺、产品、SKU/ASIN/FNSKU、库存、售价、销量、利润、小类排名、广告、竞品等实时经营数据 | 不保存 AI-1 业务计划，不承担 AI-1 业务管理 |
| AI-1 + AI-1 MCP | 业务管理系统 | 产品主档、人工品名/标签、知识库、运营日历、价格/活动计划、任务、巡检、日志、计划版本、权限、审计、真实写入结果 | 不做 AI 模型、不做领星数据仓库、不强制代理领星、不直接改亚马逊真实售价/广告/库存 |

**数据流：**

1. 用户提出需求。
2. 豆包按需分别调用领星 MCP（实时数据）与 AI-1 MCP（产品、知识、历史计划、日历、任务、巡检）。
3. 豆包综合分析，生成具体到日期的计划。
4. 用户预览、确认/修改/取消。
5. 确认后豆包通过 AI-1 MCP 写入计划版本、日历、价格计划、活动、任务、日志。
6. AI-1 返回真实编号与成功/失败数量；豆包以 AI-1 返回为准。

## 四、AI-1 MCP 实际工具清单

### 4.1 总数

- 内部工具：**28 个**（15 read + 13 write）。
- 上游领星元工具：**4 个**。
- 合计：**32 个**。
- 本地实际 `tools/list`：read+write 32；read-only 19；write-only 14。

### 4.2 读取 15 个

`ai1_product_search`、`ai1_product_get`、`ai1_calendar_list`、`ai1_price_plans`、`ai1_operation_logs`、`ai1_inventory_forecast`、`ai1_competitors`、`ai1_competitor_history`、`ai1_keyword_observations`、`ai1_live_product`、`ai1_task_list`、`ai1_inspection_list`、`ai1_findings`、`ai1_knowledge_search`、`ai1_plan_list`。

### 4.3 写入 13 个

`ai1_product_update_name`、`ai1_calendar_create`、`ai1_calendar_update`、`ai1_price_plan_create`、`ai1_operation_log_create`、`ai1_competitor_add`、`ai1_competitor_link`、`ai1_competitor_unlink`、`ai1_competitor_note`、`ai1_task_run`、`ai1_inspection_run`、`ai1_plan_generate`、`ai1_plan_confirm`。

### 4.4 上游 4 个

`lingxing_help`、`lingxing_search`、`lingxing_action`、`lingxing_approval_status`。

> 架构判定：上游 4 个工具是 P06-002 网关代理能力，保留代码不等于保留为豆包主路径。目标状态为 AI-1 MCP 默认不向豆包暴露；AI-1 内部页面/后台如确需读取，使用内部能力并明确场景。

## 五、能力验证

### 5.1 产品资料读取

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 生产 `ai1_product_search` | 成功 | 生产 `mcp_call_logs`，read，success |
| 生产 `ai1_inventory_forecast` | 成功 | 同上 |
| 生产 `ai1_competitors` | 成功 | 同上 |
| 本地 `ai1_product_search` | 成功 | 返回测试产品主档 |
| 本地 `ai1_product_get` | 成功 | 返回 product、tags、price_plans、forecast、competitors |

结论：**产品主档读取已实现，生产至少 3 个读工具真实调用成功。**

### 5.2 知识库读取

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 本地 `ai1_knowledge_search` | 成功 | 命中已发布测试文档，返回 doc_id、title、version、category、updated_at |
| 生产 `knowledge_documents` | 0 | 空 |
| 生产 `knowledge_rules` | 0 | 空 |
| 生产 `knowledge_chunks` | 0 | 空 |

结论：**检索代码已实现并在本地验证；生产知识库尚未建设，当前无法形成真实知识引用。**

### 5.3 运营计划写入

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 本地 `ai1_plan_confirm` | 成功 3/3 | 计划 `plan_arch` 状态 `confirmed` |
| 写入日历 | 成功 | `pce_b19adc0dd53f2647` |
| 写入价格计划 | 成功 | `ppp_0acc8ac2221273eb`，19.99 GBP，2026-12-20 至 2026-12-25 |
| 写入任务 | 成功 | `task_4a5aad267fac405c`，`inspection` / `manual` / `pending` |
| 生产计划写入 | 未执行 | 生产 `ai_plan_versions=0`；当前会话无 AI-1 MCP 令牌 |

结论：**“确认 AI-1 已有计划 → 写 AI-1 日历/价格计划/任务”链路已在本地测试库验证；生产未执行。** 当前工具不能接收豆包生成的外部计划。

### 5.4 日历与任务

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 日历读取 | 已验证 | 本地 `ai1_calendar_list` 返回价格计划与活动 |
| 日历写入 | 已验证 | `ai1_calendar_create` 与计划确认均可写 AI-1 日历 |
| 任务读取 | 已验证 | `ai1_task_list` 返回任务及状态 |
| 任务执行 | 已实现 | `ai1_task_run`，可能读取 AI-1 内部或上游只读数据 |
| 独立任务创建 | **缺失** | 无 `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs` |
| 计划确认隐式建任务 | 已验证 | `ai1_plan_confirm` 内部创建巡检任务 |

结论：**豆包不能通过 MCP 直接创建任意任务；只能通过确认 AI-1 生成的计划间接产生巡检任务。**

### 5.5 权限验证

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 生产只读账号写调用 | 拒绝 | `ai1_product_update_name` denied，`PERMISSION_DENIED` |
| 生产开启写后同一工具 | 成功一次 | `mcp_call_logs` success；当前账号 `can_write=0` |
| 本地只读 `tools/list` | 19 个 | 不含 13 个内部写工具 |
| 本地只读 `ai1_calendar_create` | 拒绝 | `-32003`，要求 Write |
| 本地读写账号确认计划 | 成功 | 3/3 写入 |

结论：**read / write 两级权限真实生效，写入由后端校验。**

## 六、豆包定时执行能力

| 能力 | 结论 | 依据 |
| --- | --- | --- |
| 定时触发 | 支持 | 现有任务有 `next_trigger_time`；钉钉任务有成功运行记录 |
| 云端持续运行 | 支持 | 云端运行环境，任务 Active |
| 多步骤执行 | 支持 | 钉钉任务 query 含读 D1、刷钉钉表、发群消息、回填日志 |
| 自动调用领星 MCP | 部分支持/工具链已验证 | 广告巡检任务 query 指定 `lx.py`；尚未到首次运行；本次另验证 `lx.py help` 成功 |
| 自动调用 AI-1 MCP | 未验证 | 当前会话无 AI-1 MCP 工具，无令牌 |
| 执行后回写 AI-1 | 未验证 | 依赖 AI-1 MCP 可用 |
| AI 分析完成 | 能力存在，未端到端验证 | 本次未创建双 MCP 测试任务 |

现有任务：

- `18771463295490`「钉钉运营表日报同步」，cron `5 19 * * *`，最近运行 2026-12-14 19:05，成功。
- `18946463405314`「玻璃刷广告3日巡检」，RRULE 每 3 天 10:20，首次 2026-12-17，尚未运行；query 指定领星 MCP CLI 多步骤分析。

**必须区分：** AI-1 的 Cloudflare Cron（`*/15 * * * *`、`15 1 * * *`）是 AI-1 Worker 内部调度，不是豆包定时执行。

**结论：豆包定时框架可用；但“到期自动调用领星 MCP + AI-1 MCP + 分析 + 回写 AI-1”尚未完成真实端到端验证。**

## 七、知识库机制

目标：豆包制定计划必须优先读取 AI-1 已发布、有效、适用店铺/站点、覆盖计划日期的知识；规则冲突要展示；缺知识要说明缺什么；计划保留文档名称、版本、引用规则、适用范围、有效期。

当前：

- `ai1_knowledge_search` 只查 `published`，过滤有效期，支持站点，返回文档/版本/片段/引用。
- 结构化规则、冲突检测、规则约束已在 AI-1 内部 REST 实现，但**没有 MCP 工具**。
- 生产知识库为空（0 文档 / 0 规则 / 0 分块）。

## 八、数据持久化边界

不持久化：

- 领星 MCP 原始响应报文。
- 实时库存、售价、销量、利润、小类排名、广告、竞品实时数据的完整副本。
- 完整 MCP 请求/响应 JSON、令牌、密钥、Cookie。

允许 AI-1 保存：

- 产品主档、人工品名、人工标签、父子关系。
- 用户确认的运营计划、计划版本、未来计划价格、活动安排。
- 日历事件、任务定义/状态、执行摘要。
- 必要的操作记录、巡检结论摘要、知识引用。
- 工具调用日志必要字段：工具名、时间、状态、脱敏错误。

判定：计划保存的是“用户确认的运营安排”，不是“领星原始数据快照”。

## 九、差距分析

### P0（阻断双 MCP 闭环）

1. 当前豆包会话未暴露 AI-1 MCP 工具；需重新绑定 `https://ai-1.sorilo-uk.com/mcp` 与令牌。
2. AI-1 MCP 仍暴露 4 个 `lingxing_*` 上游工具；需默认隐藏/停用。
3. 无 `ai1_plan_create` / `ai1_plan_version_create`；豆包不能保存自己生成的计划。
4. 无 `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs`；豆包不能直接创建/管理任务。
5. 无 `ai1_plan_get` / `ai1_plan_recalc`；不能读单计划详情、不能通过 MCP 做参考价重算。

### P1（知识驱动与巡检闭环）

1. 无 `ai1_knowledge_rules` / `ai1_knowledge_conflicts` / `ai1_knowledge_doc_get`。
2. 无 `ai1_inspection_rule_get` / `ai1_inspection_finding_create`。
3. `ai1_plan_generate` 是 AI-1 规则引擎，不是豆包；应标注 legacy/demo，不能作为豆包主计划生成路径。
4. `ai1_live_product` / `ai1_inspection_run` 与双 MCP 职责重叠；保留为 AI-1 页面/后台/兼容能力。
5. 生产知识库为空；需导入并发布价格、活动、广告、库存、SOP 规则。
6. 生产计划/任务为 0；需一次真实生产 E2E。

### P2（体验与边界）

1. write-only 账号可见 `lingxing_action` 但看不到 `help/search`，实际不可用。
2. 无 `ai1_store_list`；豆包只有 `store_id`，缺店铺名映射。
3. `ai1_plan_list` 不含明细，且无 `plan_get`。
4. 任务执行可能触发上游只读；需在工具描述明确“仅限 AI-1 内部任务，不作为豆包数据入口”。

## 十、代码调整建议（本次未执行）

1. **连接层**：豆包重新绑定 AI-1 MCP；先用 read-only 令牌验证 `tools/list`、产品/知识读取；通过后再按需开启 write。
2. **计划/任务 MCP**：新增 `ai1_plan_create` / `ai1_plan_get` / `ai1_plan_recalc`；新增 `ai1_task_create` / `ai1_task_update` / `ai1_task_get` / `ai1_task_runs`；复用现有表与函数。
3. **知识/巡检 MCP**：新增规则、冲突、文档详情、巡检规则、finding 写入工具。
4. **移除旧代理路径**：给 AI-1 MCP 增加上游工具开关，默认关闭 4 个 `lingxing_*`；保留 `src/lingxing-live.ts` 与 AI-1 内部页面能力。
5. **E2E 验收**：测试库完成“豆包计划 → AI-1 写入 → 日历/任务读回”；生产只做一次小范围、可回滚的真实计划确认，不触碰亚马逊真实价格/广告/库存。

**回滚原则：** 先测试库后生产；不重置 D1、不删除产品/历史计划/知识库/现有 MCP 连接；生产写入前必须可回滚。

## 十一、状态口径

### 已实现

- 产品主档、人工品名、标签、父子关系。
- 知识库文档/版本/分块/结构化规则/冲突检测（内部 REST）。
- 运营日历、价格计划、活动、日志、库存预测、竞品。
- 任务中心、巡检中心、计划版本。
- AI-1 MCP 28 个内部工具与 read/write 权限。
- 豆包 cron 框架与云端多步骤任务。

### 已部署

- Worker `ai-1` `0.7.0`，生产 `https://ai-1.sorilo-uk.com/`。
- `/mcp`、AI 账号与令牌、调用审计。
- `/intel` AI 助手、任务/巡检/知识库页面。
- 生产 D1：20 巡检（18 active / 2 pending）、25 条数据源能力、1980 条 active 产品。

### 已验证

- 生产 MCP 读 `ai1_product_search`、`ai1_inventory_forecast`、`ai1_competitors` 成功。
- 生产只读写调用 denied；开启写后 `ai1_product_update_name` 成功一次；当前账号已回到 `can_write=0`。
- 本地知识检索命中已发布文档。
- 本地 `ai1_plan_confirm` 3/3 写日历、价格计划、任务。
- 本地 read-only 19 工具、write denied；read+write 32 工具。
- 领星 `lx.py help` 只读连接成功。
- 豆包钉钉定时任务最近一次执行成功；广告巡检任务已配置领星 CLI 多步骤 query，尚未到首次运行。
- `38707abc` CI Success（类型检查、测试、安全审计、密钥扫描、dry-run 构建）。

### 待开发

- 豆包侧 AI-1 MCP 当前会话绑定。
- 外部计划创建/版本/详情/重算。
- 任务创建/更新/详情/执行记录。
- 知识规则/冲突/文档详情。
- 巡检规则读取/finding 写入。
- AI-1 MCP 上游领星工具默认关闭。
- 生产知识库内容。
- 生产双 MCP E2E。

### 受外部平台能力限制

- 豆包官方不支持 AI-1 反向调用豆包账号；不再研究该方向。
- 领星库龄、QA、逐词排名、自然/广告流量拆分等限制，继续按 P06-002 标注，不用其他数据源冒充。
- 定时任务中 AI-1 MCP 是否随会话连接可用，需实际绑定后验证。

## 十二、证据索引

| 证据 | 位置 |
| --- | --- |
| AI-1 MCP 工具定义 | `src/operations-mcp.ts` 的 `INTERNAL_TOOLS` |
| MCP 权限过滤/调用 | `src/gateway.ts` 的 `tools/list` / `tools/call` |
| 产品/知识/计划/任务函数 | `src/intelligence.ts`、`src/operations.ts` |
| 计划/任务 REST | `src/intelligence-api.ts` |
| 生产调用日志 | D1 `mcp_call_logs`：3 读 success、1 写 denied、1 写 success |
| 生产账号 | D1 `ai_accounts`：1 个豆包账号，read=1 / write=0 |
| 生产知识库 | `knowledge_documents=0`、`knowledge_rules=0`、`knowledge_chunks=0` |
| 生产产品 | `product_catalog` 1980 条 active |
| 本地 MCP 实测 | 测试库 `ai-1-test-db`；32/19/14 工具；计划 3/3 |
| 豆包定时 | `list_cron_jobs`：2 个 Active；钉钉任务 last_run 成功 |
| 生产健康 | `/api/health` → `version=0.7.0`、`database=ok` |
| 架构决策 | `00_PROJECT/25_AI1_ARCHITECTURE_DECISION.md` |

## 十三、最终声明

本次仅完成架构定义、能力核查、文档调整与差距分析。未修改生产代码、未改生产数据库、未部署新版本、未执行亚马逊真实业务写入。下一阶段代码调整须经用户确认；在 AI-1 MCP 重新绑定、计划/任务工具补齐、生产 E2E 完成前，不得宣称双 MCP 架构已端到端运行。