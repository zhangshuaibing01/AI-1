# 共享约定

- 接入协议：MCP Streamable HTTP / JSON-RPC 2.0，服务地址 `/mcp`。
- 鉴权：`Authorization: Bearer ai1_...`，令牌只存哈希（HMAC + SHA-256），90 天有效期，可撤销。
- 权限：账号级 `can_read` / `can_write` 两个开关，服务端每次 `tools/call` 重新判定。
- 审计：`mcp_call_logs` 记录账号、平台、工具、类型、状态、耗时、错误码，参数与结果仅存摘要。
