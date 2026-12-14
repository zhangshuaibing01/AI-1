# health

端点：`GET /api/health`（公开，不返回管理数据）

```json
{ "success": true, "service": "ai-1", "version": "0.1.0", "status": "ok", "database": "ok", "time": "..." }
```

`status` 为 `degraded` 表示 D1 不可用。

定时探测（Cron）**尚未启用**，需在后续阶段接入 `wrangler.jsonc` 的 `triggers`。
