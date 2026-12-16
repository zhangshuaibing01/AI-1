# 云端资源登记

## Cloudflare

| 资源 | 名称 | 标识 | 归属 | 创建 |
| --- | --- | --- | --- | --- |
| Worker | `ai-1` | 版本 `c505e449-a7d6-4360-8d31-a67bdbed79a5` | AI-1 | 2026-12-14 |
| D1（生产） | `ai-1-db` | `6fb414f4-d9e8-4ab6-8b1d-071c8a3f3232` | AI-1 | 2026-12-14 |
| D1（测试） | `ai-1-test-db` | `7da56dbc-a860-469b-811a-6476656a1843` | AI-1 | 2026-12-14 |
| 自定义域 | `ai-1.sorilo-uk.com` | Zone `sorilo-uk.com` | AI-1 | 2026-12-14 |
| Secret | `SETUP_TOKEN` | — | AI-1 | 待用户设置 |
| Secret | `CREDENTIAL_MASTER_KEY` | — | AI-1 | 已设置 |
| Secret | `SESSION_SECRET` | — | AI-1 | 已设置 |

## 明确不属于 AI-1（禁止改动）

| 资源 | 说明 |
| --- | --- |
| Pages `1122-web-agent` + `1122.sorilo-uk.com` | 现有生产站点 |
| Worker `1122-operating-plan-review` | 1122 业务接口 |
| Worker `6688-gateway` / `1122-sif-bridge` / `1122-listing-copy-bridge` | 1122 关联服务 |
| D1 `1122-core` / `amazon-ops-fresh` / `amazon-codex-connections` / `amazon-ops-preview-pr3` | 1122 / 亚马逊项目数据 |

## GitHub

| 资源 | 名称 |
| --- | --- |
| 仓库 | `zhangshuaibing01/AI-1`（公开） |
| Actions | `.github/workflows/ci.yml`、`deploy.yml` |

## P03-001 新增

- D1 表：`ai_accounts`、`ai_tokens`、`mcp_tool_registry`、`mcp_call_logs`（迁移 0004）。
- Worker 路由：`/mcp`（公开但需 AI 令牌）、`/ai`（需管理员会话）、`/api/ai/*`。
- 未新增 Cloudflare 变量、Secrets、付费资源。

## P05-001 新增 / 变化

| 资源 | 变化 |
| --- | --- |
| D1 `ai-1-db` / `ai-1-test-db` | 应用迁移 0008，新增 15 表 + `product_catalog.display_name`；未新增数据库实例 |
| Worker `ai-1` | 新增 `/product`、`/calendar` 页面与 `/api/operations/*`；新增 Cron `15 1 * * *`（默认关闭业务执行） |
| Worker 版本 | P05 最终 `ccecd0a9-6a1b-4413-a541-fd9097ee0b64` |
| 自定义域 | 仍为 `ai-1.sorilo-uk.com`，未新增域名 |
| Secrets | 未新增；沿用 `SESSION_SECRET` / `CREDENTIAL_MASTER_KEY` |
| 付费资源 | 未新增、未购买 |
| 1122 等其他项目 | 未修改、未绑定、未迁移 |

## P06-001 资源变更（2026-12-15）

- Worker `ai-1`：版本 `0.6.0`，Version ID `eaed5957-dc04-42b5-8aca-d6c1c7e1dbee`。
- Cron：`*/15 * * * *`、`15 1 * * *`（UTC）。
- 生产 D1 `ai-1-db`：新增 14 张 P06 表 + `data_source_capabilities`；20 项巡检、13 条数据源能力。
- 新路由：`/intel`、`/api/intel/*`。
- 未新增付费服务、未改密钥、未触碰 1122 及其他 Cloudflare 项目。


## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。
