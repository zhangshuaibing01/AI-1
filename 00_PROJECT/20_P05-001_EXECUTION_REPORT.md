# P05-001 执行报告：产品运营管理中心

> 任务编号：P05-001 V1.0 ｜ 执行：豆包工作 ｜ 总体规划与审核：ChatGPT
> 执行日期：2026-12-14 ｜ 系统：AI-1（Cloud-Only）｜ 语言：简体中文

## 一、整体完成状态

**已完成并上线，核心验收项通过；两项数据源能力标记「待接入」。**

- A 人工品名：完成，列表首列可编辑，父 / 子 / 独立产品独立保存，同步不覆盖。
- B 运营日历：完成，年 / 月 / 周 / 日、跨多日连续条、活动 / 价格计划 / 日志 / 库存预测 / 竞品图层。
- C 竞品监控：完成，站点 + ASIN 档案、多对多关联、价格 / 评分 / 活动历史快照；真实领星竞品已采集。
- 数据库、MCP 内部工具、每日同步、云端测试、文档与截图均已完成。

## 二、GitHub / CI / 部署

| 项 | 值 |
| --- | --- |
| 仓库 | `zhangshuaibing01/AI-1`，main |
| P05 功能提交 | `5c109fe0111488cdbc284823ef0a26b10188e332` |
| 移除一次性工作流 | `a0fc689c0abbe37c643f5c896e7d5f7752978ebf` |
| 最终代码提交 | `b855a221a629941b9936fde0b39fd53d6e820629` |
| CI 运行（代码通过） | https://github.com/zhangshuaibing01/AI-1/actions/runs/49360126306 |
| Worker 生产版本 | `5c995aaa-607d-4c0a-867c-93a1f5577e9a` |
| 自定义域 | `https://ai-1.sorilo-uk.com` |
| 部署源码 | 代码提交 `b855a221a629941b9936fde0b39fd53d6e820629`（Worker 无构建产物差异；本报告为随后文档提交） |

说明：临时入场包与 `/bootstrap-p05.tar.gz` 公开前缀已在最终部署前删除；一次性 `bootstrap-p05.yml` 已删除，未保留在仓库。

## 三、新增及修改文件

### 数据库

- `05_DATA/migrations/0008_operations_center.sql`：15 张新表 + `product_catalog.display_name`。

### 后端

- `src/operations.ts`：品名、日历、价格计划、日志、库存采集 / 预测、竞品档案 / 关联 / 同步。
- `src/operations-api.ts`：`/api/operations/*` 管理员接口。
- `src/operations-mcp.ts`：18 个 `ai1_*` 内部工具。
- `src/operations-sync.ts`：每日分批同步（每次 50 行，断点续传）。
- `src/products.ts`：`display_name`、指标采集、搜索扩展、`syncBatch(limit)`。
- `src/gateway.ts`：内部工具发现 / 权限拦截 / 审计。
- `src/operations-api.ts`、`src/index.ts`、`src/types.ts`、`wrangler.jsonc`：路由、Cron、版本。

### 前端

- `public/products.html` / `products.js`：品名首列、直接编辑、搜索、运营入口。
- `public/product.html` / `product.js`：五标签产品运营页、库存图、竞品历史双线对比。
- `public/calendar.html` / `calendar.js`：四视图、跨多日 lane、筛选、事件与价格计划弹窗。
- `public/index.html`：侧栏运营日历入口。

### 测试与文档

- `tests/unit/operations.test.ts`（8 项）、`tests/fixtures/p05-demo.sql`。
- `README.md`、`CHANGELOG.md`、`00_PROJECT/02~10`、`13`、本报告与 12 张截图。

## 四、数据库增量迁移结果

| 项 | 结果 |
| --- | --- |
| local | 0001–0008 全部成功 |
| test `ai-1-test-db` | 0008 成功 |
| prod `ai-1-db` | 0008 成功，未重置、未改管理员密码、未换主密钥 |
| 新表 | 15 张（日历、价格计划、实际价格、日志 / 修订、库存快照 / 预测、竞品档案 / 关联 / 价格 / 活动 / 评分、关键词、同步任务、设置） |
| 字段 | `product_catalog.display_name` |
| 历史数据 | 原有 28 店铺 / 产品 / 标签全部保留 |

生产统计（2026-12-14）：28 店铺、1980 产品（223 父 / 1063 子 / 548 独立 / 146 待识别）；库存快照 551、实际价格观察 837、预测 482；竞品 1、关联 1、竞品价格快照 11、竞品评分快照 1。

## 五、功能实现

### 5.1 人工品名

- 产品列表首列「品名」；空值显示「填写品名」，点击输入，保存 / 取消 / Enter / Esc。
- 父体、子体、独立产品分别保存；允许重复、允许为空；不作为唯一键。
- 搜索覆盖品名、SKU、ASIN、FNSKU；搜索父体时匹配子体品名。
- 同步只更新上游字段，不触碰 `display_name` 与标签；身份变化无法确认时保留原值待人工核对。

### 5.2 运营日历

- 年 / 月 / 周 / 日四视图；今日、上一周期、下一周期、日期跳转、日期选择。
- 点击日期新建活动；点击事件查看 / 编辑；跨多日活动按月 / 周分段连续横条，真实开始与结束日期。
- 筛选：店铺、产品、品名 / SKU / ASIN、标签、事件类型、日期范围、竞品动态开关。
- 数据性质：Plan / Actual / Forecast / Competitor 分离；计划结束不自动判定完成。
- 父体日历包含自身与子体事件，事件显示实际关联产品；不把父体事件复制成子体记录。

### 5.3 活动、价格计划、日志

- 活动：名称、产品、开始 / 结束、类型、说明、计划状态、实际状态、备注。
- 价格计划：产品、起止、价格、币种、价格类型、说明、执行状态；同 SKU / 价格类型重叠返回冲突提示。
- 实际售价：与计划分表，按观察时间保存，来源 `lingxing`；不因计划自动写入上游。
- 日志：操作时间、标题、产品、类型、说明、原因、操作前 / 后、后续观察、来源；编辑保留修订。

### 5.4 库存预测

- 口径：可售 = `afn_fulfillable_quantity`；预留、在途 / 入库、不可售分列，不计入可售。
- 默认 14 个完整自然日；可切换 7 / 14 / 30 天。
- 日均 = 周期销量 ÷ 周期天数；可售天数 = 可售 ÷ 日均；耗尽日 = 业务日 + `ceil(天数)`。
- 零库存 → 0 天、当天，`basis=out_of_stock`；零销量 → 无法预测，不宣称无限；缺数据 → 暂无数据。
- 父体只汇总子体最新快照，`scope=children`，不写父体预测行。
- 生产实测：产品 `pc_5dc4…` 可售 68、14 天日均 30.4、可售 2.24 天、预计 2026-12-17。

### 5.5 竞品监控

- 竞品 ASIN 必填；站点 + ASIN 全局唯一；同一产品多竞品、同一竞品多产品；取消关联只置 `inactive`。
- 当前领星 `query_erp_competitive_monitor` 可读 `price`、`buybox_currency`、`rating`、`review_num`、`trend_data[]`。
- 价格趋势按日保存为快照；评分 / 评论保存当前观察；活动无明确起止字段，人工记录且未知留空。
- 历史趋势图同时绘制自身售价（蓝）与竞品售价（红），并显示评分快照数与活动时间线。
- 无数据源的关键词自然 / 广告排名只建 `keyword_observations`，标记「待接入」。

## 六、当前真实可用 / 缺失数据源

| 数据 | 状态 |
| --- | --- |
| 自身售价、库存、销量、评分 / 评论 | 可用，`erp_listing` 已接入 |
| 竞品档案、当前价、Buy Box 币种、价格趋势 | 可用，`query_erp_competitive_monitor` 已接入 |
| 竞品评分 / 评论当前值 | 可用（当前值）；历史需逐日观察累积 |
| 竞品活动精确开始 / 结束 | 缺失，人工记录，未知留空 |
| 竞品关键词自然 / 广告排名 | 缺失，待接入 |
| 自身关键词排名 | 缺失，待接入 |
| 补货计划 / 在途入库时间 / 安全库存 | 本阶段未建设，后续 |

## 七、每日自动同步

- Cron：`15 1 * * *` UTC（北京 09:15）；`operation_settings.auto_sync_enabled` 默认 `0`。
- 每次只处理一个 50 行批次，保存 `auto_sync_store / offset / job` 断点，避免超出 Worker 单次限制；完成后切换到最久未同步店铺。
- 每次刷新最多 20 个产品预测，再同步全部启用竞品；失败记录原因、保留历史。
- 实际验证：临时开启后执行 1 次，43/43 行完成（17 秒），竞品 1/1，写入 `operation_sync_jobs` 完成记录；验证后已关闭自动同步。
- 未提前宣称定时成功：当前只有一次受控手动触发记录，下一次 Cron 需用户开启后才执行。

## 八、AI-1 MCP 内部工具

- 总数 22：上游领星 4 + 内部 18。
- 读（9）：`ai1_product_search`、`ai1_product_get`、`ai1_calendar_list`、`ai1_price_plans`、`ai1_operation_logs`、`ai1_inventory_forecast`、`ai1_competitors`、`ai1_competitor_history`、`ai1_keyword_observations`。
- 写（9）：`ai1_product_update_name`、`ai1_calendar_create`、`ai1_calendar_update`、`ai1_price_plan_create`、`ai1_operation_log_create`、`ai1_competitor_add`、`ai1_competitor_link`、`ai1_competitor_unlink`、`ai1_competitor_note`。
- 生产验证：`tools/list` 22；只读账号 13；只读写调用 `-32003`；写账号更新品名成功；真实读取产品、库存预测、竞品均成功。
- 权限仍只有 Read / Write；内部写工具只写 AI-1 D1，不转发领星 / 亚马逊写入。

## 九、云端测试结果

| 测试 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过 |
| `npx vitest run` | 88 / 88 通过（7 个文件） |
| GitHub Actions | 通过（run #32，31 秒，88 项测试） |
| 人工品名 | 父 / 子编辑、刷新保留、搜索、重复品名通过 |
| 日历 | 四视图、跨月 / 跨年、多日条、筛选、时区、计划 / 实际分离通过 |
| 库存 | 正常、零库存、零销量、缺数据、7/14/30、父体汇总通过 |
| 竞品 | 添加、多对多、站点隔离、取消关联、历史快照、未知日期、采集失败通过 |
| AI 调用 | 生产 22 工具、读写权限、拒绝写入、真实读取通过 |
| 安全 | 未登录 302、`/mcp` 401、日志脱敏、密钥未入库、其他项目未受影响 |

## 十、验收截图（脱敏演示数据）

- `screenshots/P05-人工品名.png`
- `screenshots/P05-运营日历-年视图.png`
- `screenshots/P05-运营日历-月视图.png`
- `screenshots/P05-运营日历-周视图.png`
- `screenshots/P05-运营日历-日视图.png`
- `screenshots/P05-多日活动计划.png`
- `screenshots/P05-价格计划.png`
- `screenshots/P05-运营日志.png`
- `screenshots/P05-库存预测.png`
- `screenshots/P05-竞品添加.png`
- `screenshots/P05-竞品价格与评分历史.png`
- `screenshots/P05-移动端-运营日历.png`

截图全部来自本地虚拟 demo（假店铺 9001 / 9002、假 SKU / ASIN），不含生产真实店铺、ASIN、价格与经营记录。

## 十一、兼容性与安全

- `/api/health` 200，`version=0.5.0`，`database=ok`。
- `/products` 未登录 302 `/login`；`/mcp` 未带令牌 401。
- 原有领星 4 个网关工具未改；豆包现有连接不受影响。
- 1122 站点 200；未改 `1122-*` Worker、`1122-core` 等资源。
- 未重置生产库、未改管理员密码、未更换 `CREDENTIAL_MASTER_KEY`、未购买付费服务。
- 无本地运行依赖；所有开发、迁移、构建、测试、部署均在云端 / 云端工作区完成。

## 十二、未完成事项与原因

| 事项 | 状态 | 原因 |
| --- | --- | --- |
| 竞品关键词自然 / 广告排名 | 待接入数据源 | 领星当前 MCP 无对应工具，仅建扩展表 |
| 自身关键词排名 | 待接入数据源 | 同上 |
| 竞品活动精确开始 / 结束 | 未提供 | 上游无字段，人工记录，未知留空 |
| 竞品评分历史连续性 | 待累积 | 当前只有当前值，需每日观察形成历史 |
| 自动同步次日 Cron 实跑 | 未验证 | 验收后已关闭，需用户确认额度后开启 |
| 生产管理员 UI 全流程复测 | 未验证 | 管理员密码不在执行环境；以本地生产快照 + 生产 API / MCP 验证 |

## 十三、下一阶段建议

1. 用户确认后开启每日自动同步，观察 3 天任务记录与额度。
2. 接入正式竞品关键词数据源（SIF 或其他授权来源），启用 `keyword_observations`。
3. 增加补货计划、在途入库时间、安全库存，完善库存预测。
4. 在用户授权下建设运营计划到上游执行的审批链，仍保持「计划 ≠ 执行」。
5. 补充利润、广告、销售报表，与运营日历时间线关联。

## 十四、文档与交接

已更新：`README.md`、`CHANGELOG.md`、`00_PROJECT/02_REQUIREMENTS.md`、`03_ARCHITECTURE.md`、`04_ROADMAP.md`、`05_PROGRESS.md`、`06_TASKS.md`、`07_DECISIONS.md`、`08_INTEGRATION_REGISTRY.md`、`09_HANDOVER.md`、`10_ACCEPTANCE.md`、`13_RESOURCE_REGISTRY.md`、本报告。

交接入口：产品列表 `/products`、产品运营页 `/product?id=`、运营日历 `/calendar`、AI 账号 `/ai`、MCP `/mcp`。

---

**执行结论：P05-001 核心功能完成并上线；真实库存 / 价格 / 竞品快照已落库；MCP 读写与权限已在生产验证；关键词排名与竞品活动精确起止明确标记待接入，未编造数据。**
