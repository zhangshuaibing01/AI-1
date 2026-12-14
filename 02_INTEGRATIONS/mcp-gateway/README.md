# AI-1 MCP 网关

实现：`src/gateway.ts`（协议与转发）、`src/ai-db.ts`（账号/令牌/工具注册/审计）、`src/ai-api.ts`（管理接口）、`public/ai.html`（管理界面）。

- 入口：`POST /mcp`（无状态 Streamable HTTP）。
- 方法：`initialize`、`notifications/initialized`、`ping`、`tools/list`（游标分页）、`tools/call`。
- 工具命名：`<服务前缀>_<上游工具>`，如 `lingxing_help`，避免多 MCP 同名冲突。
- 分类：`read` / `write` / `mixed` / `unknown`；未确认行为（`behavior_verified=0`）不开放。
- 转发：服务端读取当前生效的领星凭证并在内存解密，密钥不落库外、不进日志、不返回客户端。
- 限流：账号 60 次/分；上游 60 次/分 + 1 次/秒（D1 固定窗口，跨实例共享）。
