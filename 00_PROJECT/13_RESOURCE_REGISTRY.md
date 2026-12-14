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
