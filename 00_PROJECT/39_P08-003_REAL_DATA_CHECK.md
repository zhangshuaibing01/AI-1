# P08-003 真实数据基础检查报告

> 检查日期：2026-12-16 ｜ 基线：`main` @ `6f609eb`（生产 0.8.0）｜ 方式：源码契约核对 + 本地单测 + 生产匿名探测；**未连接 D1、未登录管理员、未调用领星 MCP**

## 1. 本轮可核实的结论

### 1.1 已有实时读取层（复用，不重复建设）

`src/lingxing-live.ts` 导出 12 个读取函数，全部通过领星 MCP（`callLingxing`）按需读取，不写入、不落原始报文：

| 数据域 | 函数 | 领星工具（源码内） | 状态 |
| --- | --- | --- | --- |
| 商品 / Listing | `fetchListing` | 列表 / listing 查询 | 已接入 |
| 近 30 天业绩 | `fetchPerformance` | 表现报表 | 已接入 |
| 近 90 天利润 | `fetchProfit` | `query_order_profit_list` | 已接入，字段含 `price_list` 一致性校验 |
| 店铺广告 | `fetchAds` | `ad_auth_shops` + `ad_campaign_report` | 已接入，**店铺级**，`asin_filter_supported: false` |
| 竞品 | `fetchCompetitor` | 竞品接口 | 已接入（仅按 ASIN，不代表全市场） |
| 货件 | `fetchShipments` | 货件接口 | 已接入（巡检调用） |
| 关键词排名 / 跟踪数 | `fetchKeywordRanking` | 关键词接口 | 已接入（仅数量） |
| 搜索词 | `fetchSearchTerms` | 搜索词接口 | 已接入（巡检调用） |
| 库龄 | `fetchInventoryAge` | 库龄接口 | 代码已接，历史记录 `data=null`，状态「待接入」 |
| QA | — | 无工具 | **未接入** |

### 1.2 身份与完整性校验（`src/live-identity.ts`）

- `selectLiveRow(rows, asin, scope)`：按 `competitor` / `listing`（含 MSKU）/ `performance`（`store_id` 与 `sid` 同查）/ `profit`（`price_list` 的 `asin` / `sid` / `store_id` 全部一致，`total_sum` 也须一致）过滤；**只有唯一匹配才返回，否则 null**（拒绝多匹配 / 错店）。
- `completeSum(...)`：任一分项缺失返回 `null`，不把缺失项当 0。
- `usablePage(data, size, limit)`：`size > limit`、`has_more=true` 或计数不一致时返回 false，**分页不完整不当作唯一结果**。
- 本地单测：`tests/unit/live-identity.test.ts` 10 项通过。

### 1.3 数据来源与数据结构

- 产品档案：`product_catalog`（1980 active，历史记录）、`product_stores`（28 店，历史记录）、`product_tags`、`product_sync_jobs`。
- 运营数据：`product_inventory_snapshots` / `product_inventory_forecasts` / `product_price_observations` / `product_price_plans` / `product_operation_logs` / `competitors*` 等（0008）。
- 巡检 / 任务 / 知识 / 计划：`inspection_items` / `inspection_findings` / `ai_tasks` / `ai_task_runs` / `knowledge_*` / `ai_plan_*`（0009）。
- 数据源能力映射：`data_source_capabilities`（0010 + 0011）。

### 1.4 已明确的口径与缺口（来自源码与 34 号报告，可信）

1. 广告报表是**店铺级**，不能按 ASIN 隔离；活动 / 广告组分页超过上限时 `usablePage` 会返回 false → 页面显示数据不足，而不是截断结果。
2. 利润：`price_list` 缺失 / 为空 / 多匹配 → `selectLiveRow` 返回 null → 不展示利润数值（不编造）。
3. 多 SKU：listing 取 `msku` 匹配；同一产品多 MSKU 的覆盖率未证明；`tests` 只有模拟数据，真实测试连接（`/api/intel/live/test-listings`，仅 `APP_ENV=test`）未配置。
4. 库龄、QA 仍缺；关键词观察表 `keyword_observations` 无数据源。
5. 客户级授权 / 连接路由缺失：`integration_key + store_id + record_key` 不能证明客户归属（29 号矩阵已指出）。
6. 币种：利润 / 广告按源币种展示，**无汇率换算**；`tACOS` 未计算。
7. 生产知识库 / 计划 / 任务为 0（05 / 09 历史记录）；双 MCP 生产端到端未执行。

## 2. 本轮无法核实（需要授权，单独列出）

| 需要核实的项 | 缺失条件 | 建议操作 |
| --- | --- | --- |
| 生产 D1 实际行数（产品 / 店铺 / 库存 / 竞品 / 知识 / 计划 / 任务） | 无 Cloudflare 凭证或 D1 只读令牌 | 由用户在 Cloudflare 只读查看，或下一轮提供只读方式 |
| 真实领星余额：`sid/store_id` 归属、`price_list`、多 SKU 覆盖率、分页 | 无领星 MCP 连接 / 测试环境 | 在 `APP_ENV=test` 配置测试专用领星连接后跑 `/api/intel/live/test-listings` |
| 登录态页面数据（各页真实数字） | 无管理员会话 | 用户登录后人工核对，或授权提供一次性会话 |
| 生产 MCP 四身份矩阵 | 无 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` | 见 40 号文档 |
| 广告 / 利润 / 货件实时返回样本 | 无领星 MCP 调用 | 同上 |

### 可用于下一轮的只读 SQL（不改数据）

```sql
SELECT 'product_catalog' t, COUNT(*) n FROM product_catalog WHERE is_active=1
UNION ALL SELECT 'product_stores', COUNT(*) FROM product_stores
UNION ALL SELECT 'inventory_snapshot', COUNT(*) FROM product_inventory_snapshots
UNION ALL SELECT 'knowledge_documents', COUNT(*) FROM knowledge_documents WHERE status='published'
UNION ALL SELECT 'knowledge_rules', COUNT(*) FROM knowledge_rules WHERE enabled=1
UNION ALL SELECT 'ai_plan_versions', COUNT(*) FROM ai_plan_versions
UNION ALL SELECT 'ai_tasks', COUNT(*) FROM ai_tasks
UNION ALL SELECT 'mcp_call_logs_today', COUNT(*) FROM mcp_call_logs WHERE created_at >= date('now','-1 day');
```

## 3. 本轮是否修复了问题

**未修改任何业务源码 / 数据 / 配置**：本环境无登录会话与测试连接，任何真实数据口径的修复都无法完成回归验证。按安全红线"不得擅自重构正常运行的核心功能""不得将未测试说成已修复"，本轮只登记问题，不改代码。

### 建议在 P08-005 第一批（02 / 12）修复的清单

1. **统一产品身份**：产品 → 店铺 → 站点 → SKU / MSKU / ASIN 的单一身份解析（一个模块供 12 页引用），先在测试环境验证。
2. **多 SKU 覆盖**：明确同一 ASIN 多 MSKU 的聚合口径（求和 / 主推 SKU / 全部列出），并补测试。
3. **店铺级广告口径**：页面明确标注"店铺级"，并增加按 ASIN 的搜索词 / 关键词维度可用性判断。
4. **客户授权 / 连接路由**：按 29 矩阵补客户归属映射，未映射禁止默认客户。
5. **缺失值统一**：所有页面统一"数据不足 / 未接入 / 不适用"三态，禁止 0 替代缺失。
6. **站点与币种**：产品档案增加 `marketplace` / `mid` 字段来源说明；利润增加币种口径说明（无汇率不得合计）。

## 4. 结论

- 实时读取层与身份校验的**代码基础是合格的**：行级归属校验、分页完整性、缺失不补零都有测试。
- 真实数据基础的**验收**尚未完成：生产 D1、真实领星连接、多 SKU / `price_list`、登录态验收全部需要外部授权或会话。
- 在 P08-003 验收前，不得将 02–07 页的利润、广告、库存数字标注为"已通过真实数据测试"。