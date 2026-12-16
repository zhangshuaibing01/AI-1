# 50 逐项实现矩阵（P08-UI-001）

> 本矩阵按「页面编号 → 区域编号 → 功能编号 → 数据字段 → 数据来源 → API → 后端服务 → 数据库 → 权限 → 测试 → 验收」登记。状态只能使用以下九类之一或其组合（组合表示不同维度分别达成）：
>
> `设计已定义`、`前端已实现`、`后端已实现`、`数据源已接入`、`模拟测试已通过`、`真实数据已验证`、`生产已验收`、`尚未实现`、`外部条件阻塞`。
>
> 缩写：`D` 设计已定义；`F` 前端已实现；`B` 后端已实现；`S` 数据源已接入；`T` 模拟测试已通过；`V` 真实数据已验证；`P` 生产已验收；`N` 尚未实现；`X` 外部条件阻塞。矩阵基于 38–41 号文档与当前 `feature/p08-ui-001`（叠加于 `feature/p08-005-a`）源码核对；第二轮已完成公共外壳/产品目录/上下文/页面工作区的隔离浏览器 mock 验收（`T`），但尚未进行真实数据验证与生产验收，任何页面均未达到 `P`。
>
> 权限列口径：`管理员`/`操作员` 为 AI-1 登录账号角色；未登录统一 401。`外部` 指上游 API/数据源。

## 01 运营工作台

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 01-S1 待人工处理 | 展示待审批/待处理计划条目 | plans_open、plan_id、product、status | D1 | `/api/intel/overview`、`/api/intel/plans` | `intelligence.ts` | `ai_plan_versions`、`ai_plan_items` | 登录只读 | `intelligence` 单测 + 浏览器 mock T | D+B+F+S+T；待处理计划列表已接真实接口；生产验收 P 未做 |
| 01-S2 今日待执行 | 今日待执行任务（next_run_at 落在北京时间今日且未完成/取消） | next_run_at、status | D1 | `/api/intel/tasks` | `intelligence.ts` | `ai_tasks` | 登录只读 | 单测 + 浏览器 mock T（断言 1 而非总任务 2） | D+B+F+S+T；今日口径已实现；周计划汇总 N |
| 01-S3 AI 执行中 | 今日 task-runs 中 status=running 的执行数 + AI 工作动态列表 | status、started_at、task_name、source | D1 | `/api/intel/task-runs?limit=100` | `intelligence.ts` | `ai_task_runs` | 登录只读 | 单测 + 浏览器 mock T | D+B+F+S+T；不混用模型历史调用数；实时流式执行详情 N |
| 01-S4 今日已完成 | 今日完成执行记录数（completed/success/partial） | status、finished_at/started_at | D1 | `/api/intel/task-runs?limit=100` | `intelligence.ts` | `ai_task_runs` | 登录只读 | 单测 + 浏览器 mock T | D+B+F+S+T；只统计执行记录，不把巡检天数/知识数混算 |
| 01-S5 经营异常/重点运营产品 | 今日 warning/critical 巡检发现；重点产品经营汇总 | findings.result/checked_at；重点产品跨页指标 | D1 / 跨页权威服务 | `/api/intel/findings?limit=100`；重点产品 `planned: /api/workspace/summary` | `intelligence.ts` | `inspection_findings`；重点产品无独立表 | 登录只读 | 单测 + 浏览器 mock T（异常）；重点产品无 | 经营异常 D+B+F+S+T；重点运营产品 D+N（明确显示未接入，不补 0）；完整汇总接口 N |
| 01-S6 全局入口/旧入口 | 12 项固定导航、统一外壳与旧链接兼容 | 路由映射 | 前端 | `public/page-shell.js`、`page-registry.json` | 静态 | — | 登录后可见 | 单测 + 浏览器 mock T | D+F+T（12 页统一外壳、旧路由兼容）；生产验收 P 未做 |

## 02 产品运营中心

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 02-S1 产品目录/身份 | 产品列表、店铺筛选、父子、标签、品名、同步 | asin、store_id、local_sku、local_name、tags、sync_status | 领星 + AI-1 | `/api/products*`、`/api/products/stores/refresh`、`/api/products/sync` | `products.ts` | `product_catalog`、`product_stores`、`product_tags`、`product_tag_assignments`、`product_sync_jobs` | 登录；写需 CSRF | `products` 单测 + 浏览器 mock T | D+B+F+S+T；统一 `product-catalog.js` 已接入 02–08；真实店铺全量同步本轮未复测（V X） |
| 02-S2 产品档案/经营数据 | 档案、近 30 天业绩、listing、利润、广告 | sales、orders、price、fee、profit、ads（店铺级） | 领星实时 MCP | `/api/intel/live/product?include=…` | `lingxing-live.ts`、live-identity | 不落原始报文 | 登录；受连接授权 | `live-identity` 等价匹配/分页/身份冲突单测 T | D+B+F+T；真实连接/身份审计 V 未完成（缺真实绑定验收） |
| 02-S3 运营阶段及目标 | 当前阶段、阶段目标 | 阶段、目标值 | 03 计划引用 | `GET /api/intel/plans?product_id=` | `intelligence.ts` | `ai_plan_versions`、`ai_plan_items`、`product_calendar_events` | 登录只读 | T | 部分 D+B+F+M；独立阶段实体 N |
| 02-S4 AI 运营判断 | AI 分析结果 | 分析摘要、建议 | 11 页 | 11 页助手/会话接口 | `intelligence.ts`、`models-api.ts` | `ai_assistant_*`、`ai_model_chat_*` | 登录 | T（规则助手）；模型调用未验证 | D+B+F+T；真实模型分析 N |
| 02-S5 关联待办/过去现在未来进程 | 待办、运营进程时间轴 | task_id、calendar、log | 09/03/08 | `/api/intel/tasks`、`/api/operations/calendar`、`/api/operations/logs` | 多模块 | 各自表 | 登录 | T | D+B+F+T；独立进展视图 N |
| 02-S6 统一产品上下文 | 统一产品目录组件+授权上下文；跨 02–08 保持、切店/刷新校验清除 | product_id、scope、授权范围 | 02 + 12 | 现有 `GET /api/models/identity/audit`、`/api/products/overview`；管理绑定 API planned | `business-identity.ts` | `business_entities`、`business_entity_stores` | 登录只读 + 前端上下文校验（服务端仍逐请求鉴权） | 纯函数单测 + 浏览器 mock 跨页联动 T | 前端 D+F+T；绑定管理写 API N；服务端安全边界未变 |

## 03 运营节奏与计划

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 03-S1 产品目录 | 共用产品目录 | product_id | 领星 + D1 | 同 02 | `products.ts` | 同 02 | 登录 | 单测 + 浏览器 mock T | D+B+F+T；统一工作台页 + 共用 `product-catalog.js` 已接入；独立组件 N 已关闭 |
| 03-S2 当前主要目标/方案 | 阶段目标、方案摘要、AI 判断 | 目标、suggested_price、target_acos、reason | 03 计划版本 | `/api/intel/plans`、`/api/intel/plans/:id` | `intelligence.ts` | `ai_plan_versions`、`ai_plan_items` | 登录只读 | `intelligence` 单测 + 浏览器 mock T | D+B+F+T；专属工作区当前以价格计划与缺口状态展示，统一目标/运行方案实体 N |
| 03-S3 运营节奏图/日历 | 日历事件、价格计划 | date、event_type、price、note | D1 | `/api/operations/calendar`、`/api/operations/price-plans` | `operations.ts` | `product_calendar_events`、`product_price_plans` | 登录；写需 CSRF | `operations` 单测 T | D+B+F+T |
| 03-S4 年/月/周/日视图 | 周期视图切换 | 周期日期 | 前端 | 现有日历页 | 前端 | — | 登录 | 无专项单测 | 部分 F（日/周/月历已有）；年视图/统一周期模型 N |
| 03-S5 计划版本/确认/重算 | 版本列表、确认、重算、依赖 | version、status、plan_items、dependencies | D1 + 实时 + 知识 | `/plans`、`/:id`、`/confirm`、`/recalc`；`ai_plan_versions`、`ai_plan_items`、`plan_dependencies` | `intelligence.ts` | 同 API | 登录；写需 CSRF | T | D+B+F+S+T；历史版本锁定/显式回滚 N |
| 03-S6 近期执行安排 | 执行节点、生成任务 | due_at、action、product_id | 03 → 09 | 计划确认/重算内部创建任务 | `intelligence.ts` | `ai_tasks`、`product_calendar_events`、`product_price_plans` | 登录 | T | D+B+F+T |
| 03-S7 广告/库存计划、偏差对比 | 推广/库存计划依据 | 广告预算、库存计划 | planned | `planned` | `planned` | 无 | planned | 无 | D；N |

## 04 市场与竞品

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 04-S1 产品目录/当前市场概况 | 产品目录、自身售价/销量/排名/评分 | price、sales、rank、rating | 领星 | `/api/intel/live/product` | `lingxing-live.ts` | 不落库 | 登录 | 等价匹配/分页 + 浏览器 mock T | D+B+F+T；已作为 `/products?view=competitors` 统一工作台页；市场数据源仍 N/X |
| 04-S2 竞品档案/监控/对比 | 竞品增删、关联、快照、历史、活动 | asin、price、rating、rank、activity | D1 + 领星/人工 | `/api/operations/competitors*` | `operations.ts` | `competitors`、`product_competitor_links`、`competitor_price_snapshots`、`competitor_rating_snapshots`、`competitor_activity_records` | 登录；写需 CSRF | `operations` 单测 T | D+B+F+S+T；部分字段数据源（活动记录）需人工/待接入 |
| 04-S3 竞品实时读取 | 竞品实时价格/评分 | 竞品字段 | 领星 `fetchCompetitor` | `/api/intel/live/product?include=…` | `lingxing-live.ts` | 不落库 | 登录 | T | D+B+T；按 ASIN 读取，`asin` 维度非全市场 |
| 04-S4 市场需求/趋势/预警 | 市场趋势、类目需求、市场预警 | 类目趋势、搜索量 | 市场数据源（未接入） | `planned` | `planned` | 无 | planned | 无 | D；N / X（外部市场数据源未接入） |
| 04-S5 AI 市场判断 | AI 分析/风险 | 分析摘要 | 11 页 | 11 页接口 | `intelligence.ts`/`models-api.ts` | AI 会话表 | 登录 | T（规则助手） | D+B+F+T；真实模型分析 N |

## 05 关键词与广告

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 05-S1 产品目录/广告概况 | 广告花费、销售额、ACOS/ROAS | ad_spend、ad_sales、acos、roas | 领星广告 MCP（店铺级） | `/api/intel/live/product?include=ads` | `lingxing-live.ts`（`ad_auth_shops`→`ad_campaign_report`） | `keyword_observations` 存在但无写入数据源 | 登录 | `selectLiveRow`/`completeSum`/分页 + 浏览器 mock T | D+B+F+T（独立工作台页已建）；专属工作区按未接入显示缺口；店铺级粒度受限，分页不完整→数据不足；ASIN 级广告 N；TACOS N |
| 05-S2 关键词库及推广目标 | 关键词观察、自然/广告排名、搜索量 | keyword、rank、search_volume | 领星/关键词工具 + D1 | `fetchKeywordRanking`、`fetchSearchTerms`；`keyword_observations`（无写入 API） | `lingxing-live.ts` | `keyword_observations` | 登录 | T | D+B+T；搜索量/关键词跟踪数据源未接入 N；关键词管理 API N |
| 05-S3 广告活动及广告组 | 活动/广告组列表与花费 | campaign、ad_group、spend、sales | 领星 | `fetchAds` / `/api/intel/live/product` | `lingxing-live.ts` | 不落库 | 登录 | T | D+B+F+T；活动详情/预算操作 N |
| 05-S4 搜索词及转化分析 | 搜索词明细、CTR/CVR/CPC/CPA | search_term、impressions、clicks、orders | 领星 `fetchSearchTerms` | 巡检按需；无独立搜索词 API | `lingxing-live.ts` | 不落库 | 登录 | T | D+B+T；页面搜索词明细前端 N；零成交 CPA 为空 |
| 05-S5 推广计划/待优化事项 | 推广方案草案、优化建议 | 建议、目标、预算 | 11/03 | `planned` | `planned` | 无独立表 | planned | 无 | D；N |
| 05-S6 AI 广告判断/利润约束 | AI 关键词广告判断 + 06 利润约束 | 利润、ACOS 上限 | 06/11 | 现有 profit/实时接口 + 11 页 | 多模块 | — | 登录 | T | 部分 D+B+F+T；跨页约束联动 N |

## 06 价格与利润

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 06-S1 产品目录/价格概况 | 售价、历史价格、促销价 | price、promo_price、observed_at | D1 + 领星 | `/api/operations/price-plans`、`/api/intel/live/product` | `operations.ts`、`lingxing-live.ts` | `product_price_observations`、`product_price_plans` | 登录 | T | D+B+F+T（历史价格观察） |
| 06-S2 利润结构/成本 | 采购、物流、FBA、佣金、广告、退款 | profit、cost、currency | 领星 `query_order_profit_list` | `fetchProfit`；`/api/intel/live/product?include=profit` | `lingxing-live.ts`；`selectLiveRow`/`usablePage` | 不落原始报文 | 登录 | 等价匹配、多 SKU 拒绝、分页 T | D+B+T；真实 `price_list` 待验证 V；退款等独立成本项 N |
| 06-S3 贡献利润/利润率/保本价/可接受 CPA | 确定性计算 | contribution、margin、breakeven、acceptable CPA | 06 实时数据 | 现有实例/情景计算 | 前端/后端计算 | — | 登录 | T | D+F+T；不编造缺成本利润 |
| 06-S4 自身与竞品价格比较 | 竞品价格、同周期趋势 | 竞品 price、自身 price | 04 页 + 领星 | `/api/operations/competitors*`、`/api/intel/live/product` | `operations.ts`、`lingxing-live.ts` | 竞品快照表 | 登录 | T | D+B+F+S+T |
| 06-S5 情景测算 | 调价/成本/广告/汇率情景 | 输入价、成本、广告占比 | 前端纯函数 + 需求 | 现有 `/api/operations/price-plans` 仅生成方案 | `public/scenario-math.js`；`/api/operations` 计划 | `product_price_plans` | 登录；写需 CSRF | `scenario-math` 单测 T（仓库测试覆盖，本轮未复跑） | D+F+T；汇率换算/独立利润目标 N；正式情景记录表 N |
| 06-S6 价格计划与风险预警 | 价格计划版本、风险提示 | price、effective_date、status | D1 | `/api/operations/price-plans`、`:id` | `operations.ts` | `product_price_plans` | 登录 | T | D+B+F+T；跨币种预警 N |

## 07 库存与货件

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 07-S1 产品目录/库存概况 | 可售、预留、不可售、在途 | afn_fulfillable、afn_reserved、afn_unsellable、afn_inbound | 领星 + D1 | `/api/intel/live/product`、`/api/operations/inventory/:id` | `lingxing-live.ts`、`operations.ts` | `product_inventory_snapshots` | 登录 | T | D+B+F+T |
| 07-S2 未来库存动态预测 | 90 天预测、首次低于安全库存/缺货、累计缺口 | daily 预测、firstLow、firstOos、cumGap | D1 快照 + 03 计划 + 人工参数 | `/api/operations/inventory/:id`、`/history`；情景计算 | `operations.ts`、`public/scenario-math.js` | `product_inventory_forecasts`、`product_inventory_snapshots` | 登录 | 计算单测 T | D+F+T；正式预测服务/与 03 计划联动 N；不结转缺口 |
| 07-S3 补货计划/最迟启动 | 补货方案、采购/运输周期、最迟启动日 | lead_time、order_qty、latest_start | 人工供应链参数/情景 | 现有 `/api/operations/inventory` 相关写入/情景；完整计划 API `planned` | `operations.ts` | `product_inventory_forecasts` | 登录 | T | 部分 D+F+T；审批/计划实体 N |
| 07-S4 货件跟踪 | 货件状态、预计到货/可售日 | shipment_id、status、eta | 领星 `fetchShipments` | `fetchShipments`；`/api/intel/live/product` | `lingxing-live.ts` | 不落库 | 登录；受连接授权 | T（巡检测试） | D+B+T；页面货件详情完整展示 N |
| 07-S5 库龄与成本 | 库龄、仓储成本、库龄/QA | inventory age、storage fee、QA | 领星 `fetchInventoryAge`（历史 data=null）；仓储费无工具 | `fetchInventoryAge`（现有）；`planned` | `lingxing-live.ts` | 无 | 登录 | T（null 显示） | D+B+T；真实库龄 V 未完成；仓储成本/QA X（无工具，未接入） |
| 07-S6 库存风险预警 | 低库存/缺货/滞销预警 | 风险码 | 07 计算 | 现有巡检 `inventory_low` 等 | `intelligence.ts` | `inspection_findings` | 登录 | T | D+B+T（巡检）；07 页面专属风险预警 N |
| 07-S7 AI 判断 | AI 库存/供应链判断 | 建议摘要 | 11 页 | 11 页接口 | `intelligence.ts` | AI 表 | 登录 | T | D+B+F+T |

## 08 运营记录

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 08-S1 产品目录/历史概况 | 运营记录列表、操作人、调整前后参数 | action、before、after、operator、created_at | D1 | `/api/operations/logs`、`/:id`、`/:id/revisions` | `operations.ts` | `product_operation_logs`、`product_operation_log_revisions` | 登录；写需 CSRF | `operations` 单测 + 浏览器 mock T | D+B+F+T；已作为 `/products?view=logs` 统一工作台页；时间轴合并与复盘仍 N |
| 08-S2 运营时间轴 | 按时间轴展示历史记录 | 时间、类型 | D1 | 同 08-S1 | `operations.ts` | 同 API | 登录 | T | 部分 D+B+F+T；时间轴合并计划/任务/执行证据 N |
| 08-S3 AI 运营历史总结 | AI 总结 | 摘要 | 11 页 | 11 页接口 | `intelligence.ts`/`models-api.ts` | AI 表 | 登录 | T（规则助手） | D；页面总结 N，真实模型 N |
| 08-S4 效果复盘 | 观察期真实经营数据、证据 | 目标 vs 实际、观察期 | 领星/03 计划 | `planned`（无复盘对象） | `planned` | 无独立表 | planned | 无 | D；N |
| 08-S5 运营经验/复核待办 | 经验、复核待办、知识候选 | 经验文本、候选状态 | 08 → 10 | `planned`；候选可复用 `knowledge_documents`（草稿/审核） | `intelligence.ts` | `knowledge_documents`（可承载，但未建 08→10 流程） | planned | 无 | D；N |
| 08-S6 历史事实不可覆盖 | 记录修正走修订历史 | revision、diff | D1 | `/api/operations/logs`、`/:id/revisions` | `operations.ts` | `product_operation_log_revisions` | 登录 | T | D+B+F+T |

## 09 任务与巡检

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 09-S1 执行队列/任务配置 | 任务 CRUD、调度、时区、下次执行 | schedule、timezone、status、next_run_at | D1 + Cron | `/api/intel/tasks`、`/:id`、`/api/intel/task-runs` | `intelligence.ts`、index Scheduled | `ai_tasks`、`ai_task_runs` | 登录；写需 CSRF | 调度/时区/DST/幂等单测 + 浏览器 mock T | D+B+F+S+T（统一外壳+二级功能区已接入）；生产任务 0 行（按 38 号） |
| 09-S2 任务手动执行 | 立即执行、幂等 run_key | run_id、result、evidence | D1 + 领星 | `POST /api/intel/tasks/:id/run` | `intelligence.ts` | `ai_task_runs` | 登录 | T | D+B+F+T；真实数据验证 V 未完成 |
| 09-S3 巡检配置/巡检执行/发现 | 巡检项（20 内置 18 active）、执行、发现 | check_id、status、findings | D1 + 领星 | `/api/intel/inspections*`、`/run`、`/api/intel/findings` | `intelligence.ts` | `inspection_items`、`inspection_runs`、`inspection_findings` | 登录 | T | D+B+F+S+T；部分数据源 pending；生产数据源为 mock/pending（38 号） |
| 09-S4 AI 处理策略 | AI 策略/预览/确认 | 策略配置 | D1/11 | `/api/intel/assistant/*`、`POST /assistant/task/confirm` | `intelligence.ts` | `ai_assistant_*` | 登录 | T | 部分 D+B+F+T；页面独立策略配置 N |
| 09-S5 异常处理 | 异常发现、提醒、待审批处理 | finding、severity、状态 | D1 | `/api/intel/findings`；处理/审批 API `planned` | `intelligence.ts` | `inspection_findings` | 登录 | T | 部分 D+B+F+T；独立异常流程/通知 N |
| 09-S6 执行记录 | 运行记录、证据 | run log、error、evidence | D1 | `/api/intel/task-runs` | `intelligence.ts` | `ai_task_runs` | 登录 | T | D+B+F+T；独立尝试表/结果验证 N |
| 09-S7 数据源能力 | 数据源状态 | capability、status | D1 | `/api/intel/sources` | `intelligence.ts` | `data_source_capabilities` | 登录 | T | D+B+F+T |

## 10 运营知识库

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10-S1 知识管理 | 文档 CRUD、分块、检索 | title、content、source、status | D1 | `/api/intel/knowledge*`、`/search` | `intelligence.ts` | `knowledge_documents`、`knowledge_chunks` | 登录；写需 CSRF | 单测 T | D+B+F+T；生产知识库为空（38 号） |
| 10-S2 规则管理/发布 | 规则、冲突检测、发布 | rule、scope、validity、status | D1 | `/api/intel/knowledge/rules`、`/conflicts`、`/:id/publish` | `intelligence.ts` | `knowledge_rules`、`knowledge_versions` | 登录 | T | D+B+F+T；调用记录/复盘转知识 N |
| 10-S3 AI 知识整理 | 候选知识生成 | 候选文档 | 11/08 | `planned` | `planned` | 无独立表（可草稿入 `knowledge_documents`） | planned | 无 | D；N |
| 10-S4 审核与版本/调用记录 | 审核流、版本历史、调用记录 | version、audit、invocations | D1 | `/:id` 版本查询；独立审核流/调用记录 `planned` | `intelligence.ts` | `knowledge_versions` | 登录 | T | 部分 D+B+F+T；审核工作流与调用记录 N |

## 11 AI 智能中心

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 11-S1 AI 对话 | 规则助手会话 + 内置模型独立助手（统一第 11 页） | 会话、消息、usage | D1 + 官方模型 API | `/api/intel/assistant/*`；`/api/models/chat`、`/sessions` | `intelligence.ts`、`models-api.ts`、`model-adapters.ts` | `ai_assistant_*`、`ai_model_chat_*`、`ai_model_usage` | 登录；模型配置需管理员 | 规则助手/模型适配器单测 + 浏览器 mock T；真实模型调用 X（缺用户供应商/地址/Key/预算授权） | D+B+F+T；统一外壳/二级功能区/内置模型助手已归位第 11 页；真实模型对话 V X |
| 11-S2 AI 接入管理 | AI 账号、令牌、启停、审计、工具注册表 | account、token、logs、tools | D1 + MCP | `/api/ai/overview`、`/accounts*`、`/logs`、`/tools`、`/connect-info` | `index.ts`、`mcp-server.ts` | `ai_accounts`、`ai_tokens`、`mcp_call_logs`、`mcp_tool_registry` | 管理员/登录 | T | D+B+F+T |
| 11-S3 AI 能力配置 | 规则助手内置模型状态、配置入口跳转 | status、enabled | 12 页 | `GET /api/models/status` | `models-api.ts` | `ai_model_configs` | 管理员 | T | D+B+F+T；专项模型分配/能力策略 N |
| 11-S4 调用策略/费用与预算 | 预算、用量、token、费用 | tokens_in/out、cost、budget | D1 + 模型 response usage | `/api/models/usage`、`/budget` | `model-budget.ts`、`models-api.ts` | `ai_model_usage`、`ai_model_configs` | 管理员 | 预算单测 T | D+B+F+T；跨页调用策略（并发/重试/Token 上限）N |
| 11-S5 调用记录 | 模型/AI 调用日志、失败原因 | usage、error、latency | D1 | `/api/models/usage`、`/api/ai/logs` | `models-api.ts`、`index.ts` | `ai_model_usage`、`mcp_call_logs`、`audit_logs`（无 AI 会话内容日志） | 管理员 | T | D+B+F+T；独立全量 AI 调用记录视图部分实现 |

## 12 软件对接中心

| 区域 | 功能 | 数据字段 | 数据来源 | API | 后端服务 | 数据库 | 权限 | 测试 | 验收状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12-S1 软件接入 | 领星/内置模型/其他连接配置、启停、测试、MCP | integration_key、status、checks | D1 + 上游 | `/api/integrations*`、`/credentials*`、`/test`、`/mcp/*` | `index.ts`、`mcp-client.ts` | `integrations`、`integration_configs`、`integration_credentials`、`integration_checks`、`integration_mcp_profiles` | 管理员 | T | D+B+F+S+T；五个领星代理入口保持关闭（测试断言 T）；真实领星连接 V X |
| 12-S2 模型配置与密钥 | 内置模型配置、密钥掩码/更换/回滚、连接测试、默认 | provider、base_url、model、key_mask | D1 + 官方模型 API | `/api/models/configs*`、`/test`、`/enable`、`/disable`、`/default`、`/keys/rollback` | `models-api.ts`、`model-adapters.ts` | `ai_model_configs`、`ai_model_key_history` | 管理员 + CSRF | 单测 + 浏览器 mock T | D+B+F+T；已纳入统一工作台外壳并归位第 12 页；真实模型连接测试/调用 X |
| 12-S3 客户与店铺 | 客户主体、店铺授权、未映射审计 | entity_id、store_id、scope | D1 0012 | `GET /api/models/identity/audit`；管理 API `planned` | `business-identity.ts` | `business_entities`、`business_entity_stores` | 管理员 | 校验纯函数 T | 部分 D+B+T；管理工作台/绑定 API N |
| 12-S4 数据能力与映射 | 数据源能力登记、字段映射 | capability、granularity、fields | D1 | `/api/intel/sources`；字段映射 CRUD `planned` | `intelligence.ts` | `data_source_capabilities` | 登录/管理员 | T | 部分 D+B+F+T；完整映射 CRUD N |
| 12-S5 接口权限 | 账号角色、接口权限、MCP Read/Write | role、permission、scope | D1 | `/api/ai/accounts*`、`/api/session`、`/api/ai/logs`、`mcp_call_logs` | `index.ts` | `ai_accounts`、`ai_tokens`、`mcp_call_logs` | 管理员 | T | D+B+F+T；细致接口权限授予表 N |
| 12-S6 测试与运行记录 | 连接测试、运行日志、部署记录 | test result、log、deploy | D1/GitHub | 各 `/test`、`/api/logs`、`/api/ai/logs`；`audit_logs`、`mcp_call_logs`、`deployment_records` | `index.ts` | `integration_checks`、`audit_logs`、`mcp_call_logs`、`deployment_records` | 管理员 | T | D+B+F+S+T |

## 统计口径（第二批提交时点）

- 十二页：0 页达到「生产已验收」；02/10/12 已部署但未完成生产验收（38 号）；本分支十二页均已接入统一工作台外壳与固定业务工作区/二级功能区，但仍有多项真实业务功能未实现或用 `not_connected` 标识，不得混称已验收。
- 前端实现：`page-shell.js/css`、`product-catalog.js`、`page-workspaces.js`、`overview-workbench.js`、`product-context.js`、`data-status.js`；02–08 共用同一产品目录与产品上下文；01 工作台八区中 5 项真实计数/计划任务异常已接现有接口，重点运营产品仍明确未接入。
- 测试口径：`npm test` 23 个测试文件 196 个用例全部通过（含真实 Chromium 的隔离 mock 浏览器测试：12 页 × 6 视口 + 02–08 上下文联动 + 抽屉/移动端/模型归位）；真实领星数据、真实模型最小调用、生产环境浏览器验收未执行（`V`/`P` 未达成）。
- 「后端已实现且单测通过」覆盖主要 CRUD/计算/权限/模型网关/身份纯函数；模型真实调用、真实领星连接、库龄/仓储/QA、市场数据源、关键词搜索量数据源为未验证/未接入/外部阻塞。
- 本轮未改 main、未部署生产、未应用生产迁移、未改 Cloudflare Secrets、未触碰 AI-2/LINXING 仓库。

## 第三轮专项修正补充（2026-12-16）

- 09–12 二级工作区已按 `00_PROJECT/page-registry.json` 的 `subnav`（id/label/route/section_id/state）与 `public/page-shell.js` 镜像定义；第 12 页新增 `S6_MODEL_CONFIG`、`subnav` 状态与真实缺口标记；`delivery_status.accepted=false`（未合并 main / 未生产部署 / 未生产验收）。
- 第 11 页 AI能力配置、调用策略、费用与预算、调用记录均在 `/intel#assistant/*` 内独立渲染，不再跳转 `/model-config.html`；模型凭证管理唯一归口第 12 页模型配置，允许通过明确设置链接进入。
- 09–12 已实现工作区仅引用对应真实 API；未实现的 AI 处理策略、知识调用记录、客户绑定写接口、接口级权限矩阵、独立对接运行流水均以 `planned` 真实缺口展示，不伪造数据。
- 服务端 `resolveStoreScope` 与 `scope-auth` 已在产品/运营/情报核心店铺商品接口执行多主体授权校验；前端 `getScope` 去除 `entities[0]` 默认逻辑，增加多主体冲突/未授权/连接缺失状态与切主主体清空旧上下文。
- 验证：新增注册表一致性单测、服务端多主体守卫单测、真实 Chromium 第11/12页及09–10逐入口/多主体/移动端交互测试；全量测试、typecheck、audit、build 结果见 51 号报告第 7 节。
