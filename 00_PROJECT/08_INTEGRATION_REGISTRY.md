# 对接模块登记

| Key | 名称 | 适配器 | 业务级验证 | 当前状态 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `lingxing-mcp` | 领星 MCP | mcp | 是 | 未配置（待录入密钥） | Streamable HTTP；`X-Mcp-Key`；三字段一键连接 + 工具发现；模块 ID 仍为 `int-leading-mcp` |
| `sif` | SIF | unsupported | 否 | 待适配 | 缺协议、地址、认证与字段定义 |
| `ai-models` | AI 模型 | unsupported | 否 | 待适配 | 缺供应商与模型参数 |
| `github` | GitHub | github | 是 | 未配置 | `GET /user` 校验 Token |
| `cloudflare` | Cloudflare | cloudflare | 是 | 未配置 | `GET /user/tokens/verify` 校验 Token |
| `custom` | 自定义软件 | generic | 否 | 未配置 | 仅 HTTPS 连通性检测 |

## 状态说明

- 未配置：没有生效凭证。
- 待验证：已录入凭证，尚未检测。
- 待适配：没有实现适配器，无法检测（SIF / AI 模型）。
- 已连接但无可用工具：协议握手通过但 `tools/list` 为空。
- 认证失败 / 权限不足 / 地址错误 / 协议不兼容 / 服务限流 / 连接超时：MCP 连接的分级诊断。
- 检测中：检测请求执行中。
- 已连接：真实业务级认证通过（github / cloudflare / 领星 MCP）。
- 连接异常：请求失败或服务异常。
- 凭证失效：401 / 403 等认证失败。
- 已停用：管理员主动关闭。

## 白名单域名

`api.github.com`、`api.cloudflare.com`、`api.openai.com`、`api.anthropic.com`、`openmcp.lingxing.com`、`openapi.lingxing.com`、`api.lingxing.com`、`sif-api.sorilo-uk.com`、`listing-copy-api.sorilo-uk.com`。
新增域名需在 `src/config.ts` 中登记并评审。
