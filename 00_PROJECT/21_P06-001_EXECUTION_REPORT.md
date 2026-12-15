# P06-001 AI 智能运营中枢 · 执行报告

> 执行日期：2026-12-15 ｜ 执行者：豆包工作 ｜ 系统规划：ChatGPT
> 项目：AI-1 ｜ 代码仓库：<https://github.com/zhangshuaibing01/AI-1>
> 线上地址：<https://ai-1.sorilo-uk.com/>
> 最终版本：`0.6.0`

## 一、交付结论

P06-001 已在 P05 产品运营管理中心基础上完成增量建设并部署生产：

- **任务中心**：定时 / 手动 / 混合任务、执行记录、幂等键、业务时区、到期调度。
- **巡检中心**：20 项内置巡检 + 网页自定义，统一五级结果，支持历史与异常查询。
- **AI 助手**：产品识别、真实数据读取、已发布知识检索、七阶段计划、版本管理、确认写 AI-1 日历、参考价变化重算。
- **知识库**：文档、版本、审核发布、停用、分块检索、结构化规则、冲突提示、有效期过滤。
- **数据源能力映射**：13 条，已接入 / 部分接入 / 待接入如实标注。
- **MCP**：新增 9 个 `ai1_*` 工具，读写权限继续由网关强制校验。

全部运行在 Cloudflare Worker + D1，无用户本地依赖；未重置生产库、未改管理员密码 / 主密钥、未影响 1122、未将真实业务数据写入公开 GitHub。

## 二、基线核验（执行前）

| 项 | 执行前状态 |
| --- | --- |
| GitHub main HEAD | `777da7bcf56823e1c0df115e455044f1d35fc34f` |
| P05 代码提交 | `b855a221a629941b9936fde0b39fd53d6e820629` |
| 生产 Worker | `5c995aaa-607d-4c0a-867c-93a1f5577e9a`，健康 `0.5.0` |
| 生产 D1 | 28 店铺 / 1980 产品 / 551 库存快照 / 837 价格观察 / 482 预测 |
| 已上线页面 | `/products`、`/product`、`/calendar`、`/ai` |
| P05 MCP | 上游 4 + 内部 18 = 22 工具 |
| 自动同步 | 默认关闭，Cron `15 1 * * *` UTC |

结论：产品档案、运营日历、竞品监控已有真实实现，P06 不重复建设，直接复用 `src/operations.ts`。

## 三、实际修改与新增文件

### 新增

- `05_DATA/migrations/0009_intelligence_center.sql`：14 张表 + 20 项巡检种子。
- `05_DATA/migrations/0010_data_sources.sql`：数据源能力表 + 13 条记录。
- `src/intelligence.ts`：任务、巡检、知识、AI 助手、计划、确认、重算。
- `src/intelligence-api.ts`：`/api/intel/*`。
- `public/intel.html`、`public/intel.js`：四板块页面。
- `tests/unit/intelligence.test.ts`：11 项 P06 单测。
- `00_PROJECT/21_P06-001_EXECUTION_REPORT.md`：本报告。
- `00_PROJECT/screenshots/P06-*.png`：5 张本地演示截图。

### 修改

- `src/index.ts`：`/intel` 页面路由、`intel.js` 静态资源、Cron 调度接入 `runDueTasks`。
- `src/api.ts`：挂载 `handleIntelligenceApi`。
- `src/operations-mcp.ts`：新增 9 个工具及调用。
- `src/gateway.ts`：`SERVER_VERSION=0.6.0`。
- `wrangler.jsonc`：`APP_VERSION=0.6.0`，Cron 增加 `*/15 * * * *`。
- `public/index.html`、`products.html`、`product.html`、`calendar.html`：运营智能中心入口。
- `README.md`、`CHANGELOG.md`、`AGENTS.md`、`00_PROJECT/02~10`、`13`：P06 文档。

## 四、数据库增量迁移

### 0009：14 张表

`ai_tasks`、`ai_task_runs`、`inspection_items`、`inspection_runs`、`inspection_findings`、`knowledge_documents`、`knowledge_versions`、`knowledge_chunks`、`knowledge_rules`、`ai_assistant_sessions`、`ai_assistant_messages`、`ai_plan_versions`、`ai_plan_items`、`plan_dependencies`。

### 0010：数据源能力

`data_source_capabilities`：13 条，记录工具名、参数、返回字段、站点、读权限、更新频率、分页、限流、状态与说明。

### 应用结果

| 环境 | 0009 | 0010 | 核验 |
| --- | --- | --- | --- |
| local `/tmp/p06demo` | 通过 | 通过 | 20 巡检 / 13 数据源 |
| test `ai-1-test-db` | 通过 | 通过 | 20 巡检 / 13 数据源 |
| prod `ai-1-db` | 通过 | 通过 | 20 巡检 / 13 数据源；原有 1980 产品 / 551 快照不变 |

未删除、未重建任何 P05 表；未改动管理员密码与系统主密钥。

## 五、任务中心

- 任务字段覆盖名称、类型、说明、店铺、产品、触发模式、频率、时间、日期、业务时区、数据来源、状态、上次 / 下次、结果、错误、启用、创建修改时间。
- 状态：待执行 / 执行中 / 已完成 / 执行失败 / 已取消 / 已暂停 / 数据不足。
- 执行记录：起止时间、触发来源、数据源、完整性、摘要、问题、AI 结论、建议、错误、日志 JSON。
- 幂等：`run_key` 唯一；定时键为 `任务ID|计划时间`，重复调度返回已有记录。
- 分批：店铺同步单次最多 50 行，沿用 P05 断点；避免 Worker 超时。
- 店铺同步默认 `manual`；不批量改为定时。

**本地真实触发证据**：将任务 `next_run_at` 置为过去时间后调用本地调度入口，生成 `trigger_source=schedule`、`status=completed` 的执行记录；任务输出「可售 140、14 天日均 10、预计 14.0 天售罄、当前价格计划 19.99 USD」。

## 六、巡检中心（20 项实际状态）

| # | 巡检项 | key | 状态 | 数据依据 |
| --- | --- | --- | --- | --- |
| 1 | 价格巡检 | `price` | 可执行 | 实际价 / 价格计划 |
| 2 | 购物车巡检 | `buybox` | 待接入 | 无 Buy Box 字段 |
| 3 | 下划线巡检 | `underline` | 可执行 | regular / list / listing |
| 4 | 评分巡检 | `rating` | 可执行 | 库存快照 rating |
| 5 | 评论数巡检 | `reviews` | 可执行 | 库存快照 reviews |
| 6 | 销量巡检 | `sales` | 可执行 | sales_7/14/30 |
| 7 | 利润巡检 | `profit` | 待接入 | 无真实成本 / 佣金 / 广告费 |
| 8 | 排名巡检 | `ranking` | 待接入 | 无关键词排名源 |
| 9 | 库存巡检 | `inventory` | 可执行 | 快照 + 14 天预测 |
| 10 | 库龄巡检 | `inventory_age` | 待接入 | 无库龄源 |
| 11 | 活动巡检 | `activity` | 可执行 | 运营日历 |
| 12 | 广告活动组预算 | `ad_budget` | 待接入 | 无 Ads API |
| 13 | 广告组诊断 | `ad_group` | 待接入 | 无 Ads API |
| 14 | 广告占比 | `ad_share` | 待接入 | 无 Ads API |
| 15 | 搜索关键词诊断 | `search_term` | 待接入 | 无广告 / 排名源 |
| 16 | 货件跟进 | `shipment` | 待接入 | 无货件源 |
| 17 | QA 回复 | `qa` | 待接入 | 无 QA 源 |
| 18 | 节奏把控 | `rhythm` | 可执行 | 日历 + 库存预测 |
| 19 | 推广词监控 | `promotion_words` | 待接入 | 无排名 / 广告源 |
| 20 | 流量结构 | `traffic` | 待接入 | 无流量来源 |

结果统一为 正常 / 预警 / 严重异常 / 数据不足 / 待接入；`pending` 项直接写「待接入」，不生成推断值。巡检默认只读，不修改亚马逊业务。

## 七、AI 助手

已实现完整链路：

1. 识别产品：按人工品名 / SKU / ASIN / FNSKU 查询；多候选返回列表要求选择。
2. 读取真实数据：产品档案、库存快照、14 天预测、价格观察、价格计划、竞品。
3. 检索知识：仅 `status='published'` 且有效期覆盖当天。
4. 生成七阶段计划：活动前准备、预热、活动、活动期间巡检、恢复、复盘；每项含起止日期、目标与依据。
5. 计划版本：`ai_plan_versions` + `ai_plan_items`，`version_no` 递增。
6. 人工确认：逐项写 P05 价格计划 / 运营活动 / 内部任务；返回成功、失败、日历 ID、价格计划 ID、冲突。
7. 参考价重算：按新参考价比例生成新版本，`parent_plan_id` 关联旧版；旧 `confirmed` 不改。
8. 规则违规：结构化规则 `max_discount` 超限时计划 `blocked`，`confirm` 拒绝写入。

**本地完整测试结果**：

- 计划 `plan_09f4cb0c074241e3`：7 项，参考价 24.99 USD，确认写入 7/7 成功。
- 价格计划返回已有价格区间冲突，按接口原样展示，不宣称全部无冲突。
- 重算：24.99 → 27.99，生成 `plan_32de80e7ab3d4881` v2，原 v1 保持 `confirmed`。
- 违规测试：25% 折扣触发规则「黑五折扣上限 0.2」20% 上限，计划 `blocked`；确认接口返回 `RULE_VIOLATION`。

## 八、知识库

- 分类：价格策略、活动策略、广告运营、库存供应链、产品运营 SOP、历史经验、站点平台规则。
- 文档：新建、编辑、发布、停用、分类、标签、搜索、版本快照、历史版本。
- 状态：草稿 / 待审核 / 已发布 / 已停用；AI 默认只读已发布。
- 检索：按段落约 900 字分块，命中返回文档、版本、片段、有效期，作为引用。
- 结构化规则：`knowledge_rules`，支持站点、活动、优先级、条件 JSON、动作 JSON、有效期。
- 冲突：同范围多条动作不同规则返回冲突，页面提示人工确认。
- 上传：当前支持粘贴文本 / `.txt` / `.md` 内容；未实现 `.docx` / `.pdf` 云端解析，页面已明确标注。

**验证**：发布文档 v2 后可检索；新建草稿检索 0 命中，证明 AI 不会引用未发布内容。

## 九、权限与安全

- 权限仍只有读取 / 写入两类；MCP `tools/list` 按权限过滤，`tools/call` 后端校验。
- 只读账号不可见 `ai1_task_run`、`ai1_plan_confirm` 等写工具。
- 计划确认只写 AI-1 内部表，不调用亚马逊改价 / 广告接口。
- AI 助手没有代码、GitHub、Cloudflare、权限、数据库结构工具。
- 日志与页面不展示密钥；凭证仍由 P05 加密体系管理。
- 公开 GitHub 不包含真实业务数据；截图使用本地虚拟演示数据。

## 十、云端定时任务

- `*/15 * * * *`：调用 `runDueTasks`，每轮最多 5 个到期任务。
- `15 1 * * *`：保留 P05 每日同步，默认关闭自动同步。
- 生产部署输出确认两个 schedule 均已注册。
- 本地通过 `/cdn-cgi/local/scheduled` 实际触发成功；生产因尚未创建用户任务，暂无生产任务执行记录，不虚构。

## 十一、部署与线上验证

| 项 | 结果 |
| --- | --- |
| 生产 Version ID | `eaed5957-dc04-42b5-8aca-d6c1c7e1dbee`（0.6.0 最终代码） |
| `/api/health` | 200，`version=0.6.0`，`database=ok` |
| `/intel` 未登录 | 302 `/login` |
| `/products` 未登录 | 302 `/login` |
| `/mcp` GET | 405（仅 POST；未带令牌的 POST 由网关 401 处理） |
| `1122.sorilo-uk.com` | 200，未受影响 |
| 生产 D1 | 20 巡检 / 13 数据源；1980 产品 / 551 快照保持 |

## 十二、测试

- `npx tsc --noEmit`：通过。
- `npm test`：8 个测试文件、99 项通过（P05 88 + P06 11）。
- `npm run build`：通过。
- 本地端到端：登录、任务创建 / 执行 / 定时触发、巡检执行、知识创建 / 发布 / 检索、草稿隔离、计划生成 / 确认 / 重算 / 违规阻断、页面截图。

## 十三、验收状态对照

| 状态 | 内容 |
| --- | --- |
| 已实现 | 四模块代码、14 张表、20 巡检、知识库、AI 计划、确认、重算、MCP 9 工具 |
| 已部署 | Worker 0.6.0、`/intel`、`/api/intel/*`、双 Cron、test/prod 迁移 |
| 已验证 | 本地任务执行 / 定时触发、巡检、知识发布检索、计划 7/7 写入、重算、规则阻断、99 单测 |
| 待接入 | Ads、Buy Box、排名、QA、货件、流量、真实成本 |
| 未完成 | 豆包模型 API 对话、生产管理员 UI 真实密码复测、生产 MCP 带令牌实测 |

## 十四、未完成项与原因

1. **豆包模型 API 对话未接入**：当前没有可用模型 API Key / 受控调用通道；AI 助手使用确定性规则引擎，避免虚构模型调用。豆包通过 AI-1 MCP 读取业务数据是另一条已验证路径。
2. **生产管理员 UI 未用真实密码复测**：遵循不读取 / 不重置管理员密码约束，使用本地演示库完成 UI 验证。
3. **生产 MCP 带令牌未实测**：沿用 P05 网关权限测试；本次新增工具已通过单测与本地代码路径验证。
4. **12 项巡检待数据源**：不伪造结果，统一显示待接入。
5. **文档上传格式**：仅支持文本 / `.txt` / `.md`；`.docx` / `.pdf` 需另建云端解析能力。

## 十五、纯云端与兼容性

- 全部资产在 GitHub / Cloudflare；无用户本地安装、运行或文件依赖。
- 未新增付费服务、未改 DNS、未改密钥、未触碰 1122 / 6688 / 其他 Worker 与 D1。
- 旧页面 `/products`、`/product`、`/calendar`、`/ai` 保留；新增 `/intel` 入口。
- 旧 MCP 22 工具保留，新增 9 个；上游 4 工具不变。

## 十六、GitHub 与 CI

- P06 首版代码提交：`dce12d1082ea568e774ff7c736b37e631286aa66`
- CI 运行（覆盖代码）：<https://github.com/zhangshuaibing01/AI-1/actions/runs/49445157052>（CI #36，成功）
- 文档与最终修正提交：见 GitHub `main` HEAD

## 十七、截图

均使用本地虚拟演示数据，不含生产真实产品 / 店铺敏感信息。

- `screenshots/P06-任务中心.png`
- `screenshots/P06-巡检中心.png`
- `screenshots/P06-AI助手-计划草案.png`
- `screenshots/P06-知识库.png`
- `screenshots/P06-移动端-任务中心.png`

## 十八、停止点

P06-001 已完成本阶段建设、迁移、部署与本地验收，按要求停止，等待下一阶段任务。
