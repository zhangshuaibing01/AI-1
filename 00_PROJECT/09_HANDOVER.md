# 交接说明

> 交接时间：2026-12-14 ｜ 交接版本：0.1.0

## 一、当前系统状态

- 代码：GitHub `zhangshuaibing01/AI-1`，main 分支。
- 运行：Cloudflare Worker `ai-1`，自定义域 `ai-1.sorilo-uk.com`。
- 数据：D1 `ai-1-db`（生产）、`ai-1-test-db`（测试）。
- 认证：**未初始化**，全站拒绝访问，等待 `SETUP_TOKEN`。

## 二、接手后第一件事

1. 阅读 `README.md` → `AGENTS.md` → `00_START_HERE.md`。
2. 查看 `05_PROGRESS.md` 的阻塞项。
3. 不要在未读 `11_CLOUD_ONLY_POLICY.md` 前执行任何部署。

## 三、必须知道的运维事实

- 迁移目录是 `05_DATA/migrations/`，命令：`npx wrangler d1 migrations apply ai-1-test-db --remote`（先测试库）。
- `workers_dev` 与 `preview_urls` 已关闭，只能通过自定义域访问。
- 修改密码会递增 `session_epoch` 并吊销所有会话。
- 凭证切换失败会自动回滚，不要手工改 `status` 字段。

## 四、已知风险

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| PBKDF2 迭代 20,000 | 抗离线爆破偏弱 | 升级付费计划后提高迭代并迁移 |
| 单管理员 | 无权限分级 | 后续按需引入角色 |
| MCP / SIF 无规范 | 无法真实对接 | 等用户提供文档 |
| 无定时健康检查 | 故障发现滞后 | 后续加 Cron + 告警 |

## 五、禁止事项提醒

- 不要在用户电脑上克隆或构建。
- 不要创建任何密码 / 密钥原文文件。
- 不要修改 `1122.sorilo-uk.com` 相关资源。

## P03-001 交接（2026-12-14）

- 入口：`/mcp`（AI 网关）、`/ai`（管理页）、`/api/ai/*`（管理 API）。
- 数据表：`ai_accounts`、`ai_tokens`、`mcp_tool_registry`、`mcp_call_logs`。
- 用户操作：后台「AI 智能账号」新增豆包账号 → 生成令牌 → 豆包工作「新建自定义连接器」填 URL 与 Authorization → 开启 Read → 在豆包发起查询。
- 注意：令牌只显示一次；撤销后立即失效；Write 开启需用户确认。
- 已知限制：豆包首次连接必须在豆包客户端完成；DeepSeek Harness 不能纯云端常驻。

## P04-001 交接（2026-12-14）

- 产品库代码：`src/products.ts`、`src/products-api.ts`、`public/products.html`、`public/products.js`、`05_DATA/migrations/0006_product_catalog.sql`。
- 路由：`/products`（页面，需登录）、`/api/products/*`（会话 + CSRF + 同源校验）。
- 生产 D1 已应用 0006，并已同步 28 店铺 / 1757 条产品（223 父 / 1063 子 / 548 独立 / 146 待识别 / 父体 FNSKU 空 0）。
- 同步入口：页面「同步当前店铺」「同步全部店铺」，前端分批调用 `/api/products/sync`，每批 200 行。
- 排查顺序：先看 `product_stores.sync_status/last_error`，再看 `product_sync_jobs`，最后核对上游 `erp_listing` 的 `total`。
- 注意：`erp_listing` 只返回 MSKU 级可售 Listing，没有独立父体记录；`parent_asin` 为空是关系缺失，不是独立产品。
- 未做：利润、广告、销售、库存等指标；不要在本模块擅自扩展字段。

## P05-001 交接（2026-12-14）

- 代码：`src/operations.ts`、`operations-api.ts`、`operations-mcp.ts`、`operations-sync.ts`；前端 `public/products.*`、`product.*`、`calendar.*`；迁移 `0008_operations_center.sql`。
- 页面：`/products`（品名 / 搜索 / 产品入口）、`/product?id=pc_...`（五标签运营页）、`/calendar`（年 / 月 / 周 / 日）。
- API：`/api/operations/*`，管理员会话 + CSRF；MCP 内部工具经 `/mcp` 统一鉴权。
- 生产数据：28 店铺 / 1980 产品；3 个真实店铺已同步 551 库存快照、837 价格观察、482 预测；1 个竞品 11 条价格快照 / 1 条评分快照。
- 自动同步：Cron `15 1 * * *`（UTC，北京 09:15），`operation_settings.auto_sync_enabled` 默认 `0`；开启后每次最多 2 个店铺，1.1s 间隔，单店最多 80 页，失败保留历史。
- 运维排查：先看 `product_sync_jobs` / `operation_sync_jobs`，再看 `product_stores.last_error`，最后核对上游 `erp_listing.total`；预测口径看 `product_inventory_forecasts.basis`。
- 竞品：当前 `query_erp_competitive_monitor` 仅返回账号已监控竞品；未监控 ASIN 可能空结果，页面应提示未获取，禁止伪造。
- 未启用：竞品关键词排名、竞品活动精确起止、自动补货 / 安全库存。

## P06-001 交接（2026-12-15）

已完成并部署 `0.6.0`：

- 生产 Worker Version：`eaed5957-dc04-42b5-8aca-d6c1c7e1dbee`。
- 生产 D1 已应用 0009 / 0010；20 项巡检、13 条数据源能力。
- 新页面 `/intel`；接口 `/api/intel/*`；Cron `*/15 * * * *` + `15 1 * * *`。
- 99 项单测通过；本地完成定时触发、巡检、知识发布检索、计划生成 / 确认 / 重算 / 规则阻断验证。

接手注意：

1. AI 助手当前不是 LLM 对话，而是规则引擎；接入豆包模型需新增受控模型调用与密钥管理，不得把密钥写入代码。
2. 成本 / 广告 / Buy Box / 排名 / QA / 货件 / 流量数据源未接入，巡检显示待接入是正确行为。
3. 计划确认只写 AI-1；真实亚马逊写入必须另建审批与执行机制。
4. 参考价重算生成新版本，不覆盖已确认计划；不要直接改历史 `ai_plan_versions`。
5. 生产管理员 UI 尚未用真实密码复测；本次验证使用本地演示库。

## P06-002 交接（2026-12-15）

已完成并部署 `0.7.0`：

- 生产 Version：`235f586c-a66f-4f9c-ac82-af0423171fa7`。
- 实时层：`src/lingxing-live.ts`；巡检 10 项 active / 2 项 pending；数据源能力 25 条。
- AI 助手：`/intel` 对话页、多轮上下文、候选产品、MCP 工具 chip、知识引用、计划/任务预览与确认。
- 新工具：`ai1_live_product`（read）；内部 28 / 总 32。
- 迁移 `0011_p06_002_live_mcp.sql` 已应用 test / prod，各 24 changes；未写入 `d1_migrations` 记录。

接手注意：

1. **豆包反向调用受阻**：官方只支持豆包调用外部 MCP；不要用模型 API、API Key、Cookie、逆向或其他模型冒充。B6 不能标记通过。
2. **广告活动/广告组是店铺级**：`asin`/`sku` 过滤不生效；巡检/对话必须继续标注“店铺级，不能按 ASIN 隔离”。
3. **小类排名唯一口径**：`erp_listing.small_rank`；不要用 `category_rank`、自然排名、广告排名替代。
4. **库龄/QA 仍待接入**；Buy Box、推广词、流量为部分支持；缺字段显示数据不足，不推测。
5. **原始 MCP 数据不落库**：新增功能时不要为了方便把完整响应写入 D1/KV/R2/日志；巡检/任务只存摘要与结论。
6. **生产登录态未复测**：管理员密码与 `SESSION_SECRET` 不在执行环境；需用户登录后复测对话、计划确认、任务确认、权限隔离。
7. **实时凭证解密**：复用 P06-001 的 `CREDENTIAL_MASTER_KEY` 路径；本地 `.dev.vars` 主密钥与生产不同，不能拿本地解密失败判断生产失败。
