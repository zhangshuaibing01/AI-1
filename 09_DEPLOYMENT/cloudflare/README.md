# cloudflare

| 配置项 | 值 |
| --- | --- |
| Worker | `ai-1` |
| 入口 | `src/index.ts` |
| 兼容日期 | `2026-12-01` |
| D1 绑定 | `DB` → `ai-1-db` |
| 静态资源 | `ASSETS` → `public/`（`run_worker_first: true`） |
| 自定义域 | `ai-1.sorilo-uk.com` |
| workers.dev | 关闭 |
| 预览地址 | 关闭 |

要求：未初始化前全站拒绝访问；敏感响应 `cache-control: no-store`。
