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
