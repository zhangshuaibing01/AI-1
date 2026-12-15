# P06-002 最终状态

> 更新时间：2026-12-15 ｜ 版本：`0.7.0`
> 线上：<https://ai-1.sorilo-uk.com/>
> 仓库：<https://github.com/zhangshuaibing01/AI-1>

## 一、当前可用状态

| 模块 | 状态 | 入口/证据 |
| --- | --- | --- |
| 任务中心 | 已部署，沿用 P06-001 | `/intel` → 任务中心 |
| 巡检中心 20 项 | 已部署，18 项可执行 / 2 项待接入 | `/intel` → 任务巡检 |
| AI 助手对话页 | 已部署 | `/intel` → AI 助手 |
| 领星 MCP 实时读取层 | 已实现、已部署；真实 MCP 调用已验证 | `src/lingxing-live.ts`、`ai1_live_product` |
| 知识库 | 沿用 P06-001 | `/intel` → 知识库 |
| 运营计划 / 版本 / 日历写入 | 已实现；本地逻辑验证，生产登录态待复测 | `ai_plan_versions`、`calendar_events` |
| 任务预览 / 确认创建 | 已实现；本地逻辑验证，生产登录态待复测 | `ai_tasks` |
| 豆包账号级反向调用 | **受阻** | 官方无外部 Web 应用反向调用豆包账号的方式 |

## 二、生产部署

- Worker：`ai-1`
- `APP_VERSION`：`0.7.0`
- 当前生产 Version ID：`235f586c-a66f-4f9c-ac82-af0423171fa7`
- `/api/health`：`{"success":true,"service":"ai-1","version":"0.7.0","status":"ok","database":"ok"}`
- `/intel`、`/products`、`/calendar` 未登录 302；`/mcp` GET 405
- 1122 站点：`https://1122.sorilo-uk.com/` 200

## 三、生产 D1 当前计数

| 表 | 行数 |
| --- | --- |
| `inspection_items` | 20（active 18 / pending 2） |
| `data_source_capabilities` | 25（P06-001 13 + P06-002 12） |
| `inspection_runs` | 0 |
| `inspection_findings` | 0 |
| `ai_tasks` | 0 |
| `ai_task_runs` | 0 |
| `ai_assistant_sessions` | 0 |
| `ai_assistant_messages` | 0 |
| `ai_plan_versions` | 0 |

产品、库存快照、价格观察、竞品等 P05/P06-001 数据未重置、未删除。

## 四、12 项数据能力最终状态

| 项目 | 分类 | 巡检状态 | 说明 |
| --- | --- | --- | --- |
| Buy Box | B 部分支持 | active | 有价格/趋势/占比；无购物车归属卖家与状态 |
| 利润 | A 完整支持 | active | 领星 ERP 成本口径；无订单时数据不足 |
| 小类排名 | A 完整支持 | active | `erp_listing.small_rank`，ASIN 所属小类 |
| 库龄 | D 暂不支持 | pending | 工具存在，真实调用 `data=null` |
| 广告活动组预算 | B 部分支持 | active | 店铺级；不能按 ASIN 隔离 |
| 广告组诊断 | B 部分支持 | active | 店铺级；`length` 最大 200 |
| 广告占比 | A 完整支持 | active | ACOS / TACOS / 广告销售占比口径明确 |
| 搜索关键词诊断 | A 完整支持 | active | 支持 `parent_asin[]`；首行汇总跳过 |
| 货件跟进 | A 完整支持 | active | 部分货件预计送达为空，显示数据不足 |
| QA 回复 | D 暂不支持 | pending | 领星 MCP 无 Amazon QA 工具 |
| 推广词监控 | B 部分支持 | active | 只有监控词数量，无逐词排名 |
| 流量结构 | B 部分支持 | active | 有会话/浏览量/广告销售额；无自然/广告拆分 |

## 五、关键实现文件

- `src/lingxing-live.ts`：实时读取层。
- `src/intelligence.ts`：实时巡检、`assistantChat`、`confirmTaskPreview`、`fetchLiveForProduct`、店铺级分析。
- `src/intelligence-api.ts`：对话、任务确认、会话详情、实时产品接口。
- `src/operations-mcp.ts`：`ai1_live_product`（read）。
- `public/intel.html` / `public/intel.js`：聊天式 AI 助手 UI。
- `05_DATA/migrations/0011_p06_002_live_mcp.sql`：12 项巡检状态 + 12 条能力映射。
- `tests/unit/intelligence.test.ts`：实时工具权限/边界测试。

## 六、阻塞与未完成

1. **豆包账号级反向调用受阻**：官方只支持豆包调用外部 MCP，不支持 AI-1 反向调用豆包账号。B6 及完整豆包对话验收不能标记通过。
2. **生产管理员登录态 E2E 未执行**：管理员密码与生产 `SESSION_SECRET` 不在执行环境；未伪造会话。对话、计划确认、任务确认、权限隔离的生产实测待用户登录后复测。
3. **无原始数据持久化的运行抽样未做**：表结构、代码路径、0 行状态已核验；生产无运行记录可抽样。
4. **库龄、QA 待接入**；Buy Box、广告活动/广告组、推广词、流量为部分支持。
5. **生产凭证解密未本地复现**：本地 `.dev.vars` 主密钥与生产不同；生产沿用 P06-001 已验证的凭证路径。

## 七、下一步建议

1. 由用户在 AI-1 生产环境登录，完成对话、计划确认、任务确认、只读/读写权限的 UI 复测。
2. 若必须实现“AI-1 内部直接使用豆包对话”，需豆包官方提供账号级 API/嵌入式对话能力；在获得官方方案前不改技术路线。
3. 库龄 `data=null` 需向领星确认是账号权限、店铺范围还是工具限制；QA 需等待领星新增 Amazon QA 工具。
4. 广告活动/广告组若未来提供 ASIN 过滤字段，再升级为 ASIN 级；当前继续明确标注店铺级。