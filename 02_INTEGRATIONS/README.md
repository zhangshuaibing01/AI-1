# 02_INTEGRATIONS — 软件对接

统一适配器接口位于 `../src/integrations.ts`，实现 `runCheck(adapter, ctx)` 与 `computeStatus()`。

| 目录 | 模块 | 适配器状态 |
| --- | --- | --- |
| `core/` | 适配器接口、状态机、SSRF 白名单 | 已实现 |
| `leading-mcp/` | 领先 MCP | 待适配（缺规范） |
| `sif/` | SIF | 待适配（缺规范） |
| `ai-models/` | AI 模型 | 待适配（缺规范） |
| `github/` | GitHub | 已实现（`GET /user`） |
| `cloudflare/` | Cloudflare | 已实现（`/user/tokens/verify`） |
| `custom/` | 自定义 | 已实现（仅连通性） |

新增适配器要求：

1. 只能访问白名单域名。
2. 必须区分「业务级验证」与「连通性检测」。
3. 失败信息必须脱敏。
4. 不得以 HTTP 200 判定业务对接成功。
