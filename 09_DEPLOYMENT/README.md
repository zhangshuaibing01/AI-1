# 09_DEPLOYMENT — 部署

- `cloudflare/`：Cloudflare 资源与绑定说明。
- `scripts/`：部署与验收脚本。
- `rollback/`：回滚方案。

标准流程：

```bash
npm run typecheck && npm test          # 云端 CI 已覆盖
npx wrangler d1 migrations apply ai-1-test-db --remote
npx wrangler d1 migrations apply ai-1-db --remote
npx wrangler deploy
```
