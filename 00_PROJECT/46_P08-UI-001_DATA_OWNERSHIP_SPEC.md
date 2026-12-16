# 46 数据对象及业务所有权规范（P08-UI-001）

> 同一业务对象只有一个权威管理来源（owner page）；其他页面只读引用业务对象 ID 或通过服务查询，不得在自己的表中维护第二份同名对象。

| 业务对象 | 权威页面 | 数据表 / 服务 | 其他页面使用方式 | 禁止事项 |
| --- | --- | --- | --- | --- |
| 全局汇总视图、工作入口 | 01 | `GET /api/overview`、`GET /api/intel/overview`；跨页汇总接口 `planned` | 跳转到各业务页 | 不得复制产品/计划/任务/知识对象；不得把汇总缓存当权威数据 |
| 产品身份、产品档案、人工品名、标签 | 02 | `product_catalog`、`product_stores`、`product_tags`、`product_tag_assignments`、`product_sync_jobs`；`src/products.ts`、`/api/products*` | 03–08 通过 `product_id` 引用；11 通过授权业务工具读取 | 不得以 ASIN 单独作唯一身份；不得跨店合并；标签只写 AI-1 D1 |
| 客户主体与店铺授权 | 12 | `business_entities`、`business_entity_stores`（0012）；`src/business-identity.ts` | 02–08 每次数据读取时校验授权范围 | 不得默认客户/默认店铺/默认连接；未映射店铺不得自动归属 |
| 运营目标、统一计划版本、计划条目、依赖 | 03 | `ai_plan_versions`、`ai_plan_items`、`plan_dependencies`、`product_calendar_events`、`product_price_plans`；`src/intelligence.ts`、`src/operations.ts` | 09 引用任务来源；05/06/07 读取推广/价格/库存计划依据 | 05/06/07 不得另建计划版本；不得覆盖已确认/历史版本；历史事实不可覆盖 |
| 竞品档案与竞品快照、活动 | 04 | `competitors`、`product_competitor_links`、`competitor_price_snapshots`、`competitor_rating_snapshots`、`competitor_activity_records` | 06 读取竞品价格比较；02/03 读取市场依据 | 有限竞品样本不得作为全市场统计；不得用竞品数据改写自身档案 |
| 关键词观察与推广方案 | 05 | `keyword_observations`（当前无数据源）；`lingxing-live.fetchKeywordRanking/fetchSearchTerms/fetchAds`；推广计划对象 `planned` | 03/06 读取推广目标与广告花费约束 | 不得把店铺级广告数据冒充 ASIN 级；不得跨粒度合计 |
| 价格观察、价格计划、利润分析结果 | 06 | `product_price_observations`、`product_price_plans`；利润实时读取 `fetchProfit` 不落库 | 03 读取价格计划；05 读取利润/广告成本约束；07 读取价格/成本 | 缺成本/佣金不得编造利润；无汇率不得跨币种合计；利润明细不落原始报文 |
| 库存快照、库存预测、补货方案 | 07 | `product_inventory_snapshots`、`product_inventory_forecasts`；`src/operations.ts`；货件/库龄实时读取 | 02/03/05 读取库存约束与预测 | 不得把前端情景测算当作真实预测；库龄无数据不得填 0 |
| 运营记录、运营复盘、经验候选 | 08 | `product_operation_logs`、`product_operation_log_revisions`；复盘/经验实体 `planned`（候选进入 10 页审核） | 01/02/09 引用记录与执行证据；10 接收审核通过的候选 | 历史操作事实不得被后续计划覆盖；未审核候选不得直接成为已发布知识 |
| 任务、巡检项、巡检发现、异常处理 | 09 | `ai_tasks`、`ai_task_runs`、`inspection_items`、`inspection_runs`、`inspection_findings` | 01 汇总；02/03/05/06/07/08 展示关联待办与结果；11 生成任务草案需确认 | 不得把草案/模拟执行说成已执行；写操作需校验权限与确认 |
| 知识与业务规则 | 10 | `knowledge_documents`、`knowledge_versions`、`knowledge_chunks`、`knowledge_rules` | 03/09/11 仅读取已发布且在有效期内的规则/知识 | 未发布/过期规则不得执行；不得把演示知识写入生产 |
| AI 会话、模型策略、费用与预算 | 11 | `ai_assistant_sessions/messages`、`ai_model_chat_sessions/messages`、`ai_model_usage`、`ai_accounts`、`ai_tokens`、`mcp_call_logs` | 01 汇总 AI 运行状态；02–10 接收 AI 分析/草案展示 | 第 11 页不得重复建立模型 API Key 配置系统；规则助手不得冒充内置模型或豆包官方账号 |
| 软件连接、凭证、模型配置、数据能力 | 12 | `integrations`、`integration_configs`、`integration_credentials`、`integration_checks`、`integration_mcp_profiles`、`data_source_capabilities`、`ai_model_configs`、`ai_model_key_history` | 02–11 只读取经授权连接能力与数据；模型配置状态由 `/api/models/status` 提供 | 凭证只服务端加密存储与内存解密，不回显；不得恢复五个领星代理入口；不得改 Cloudflare Secrets |

## 所有权判定规则

1. 一个对象若存在多个写入入口，必须在 12 页连接配置或统一服务层收口；副本表只能作为只读投影，不能成为第二权威来源。
2. 页面之间传递统一使用业务对象 ID（`product_id`、`plan_id`、`task_id`、`document_id`、`config_id` 等）与版本号，不传整份可变对象。
3. 修改权威对象必须通过该页 API 与权限校验；跨页联动只能调用权威服务或其只读查询。
4. 新增对象必须先登记到本规范、43 号矩阵、44 号数据矩阵与 `page-registry.json`，明确 owner page 后才可开发。
