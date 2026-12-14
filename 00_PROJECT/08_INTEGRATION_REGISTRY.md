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

## AI 平台（P03-001）

| 平台 | 接入方式 | 状态 | 说明 |
| --- | --- | --- | --- |
| 豆包 | 自定义连接器（HTTP + Authorization） | 可接入，待用户首次绑定 | 官方支持远程 MCP |
| DeepSeek | Harness `dsh-mcp-client` | 云端受限 | 需本机/桌面端运行 |
| ChatGPT / Claude / Gemini | 官方远程 MCP | 待验证 | 未验证前不宣称支持 |

## AI-1 对外网关

`https://ai-1.sorilo-uk.com/mcp`，独立令牌鉴权；上游目前仅 `lingxing-mcp`。

## 产品数据读取（P04-001）

| 项 | 值 |
| --- | --- |
| 上游 | 领星 MCP（与 P02 同一连接、同一加密凭证） |
| 读取工具 | `amazon_marketplace_store_options`（店铺）、`erp_listing`（Listing，单页 ≤200） |
| 写入工具 | 无；产品同步与标签均不调用上游写入 |
| 数据落库 | Cloudflare D1 `ai-1-db` 的 `product_stores / product_catalog / product_tags / product_tag_assignments / product_sync_jobs` |
| 对外接口 | `/api/products/*`（管理员会话） |
| 对外页面 | `/products` |
