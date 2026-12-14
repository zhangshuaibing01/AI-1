# AI 智能账号接入

外部 AI 平台以**官方账号方式**接入 AI-1 MCP 网关（`https://ai-1.sorilo-uk.com/mcp`），不使用模型 API Key。

| 平台 | 官方方式 | 当前状态 |
| --- | --- | --- |
| 豆包 | 豆包工作「插件 → 新建自定义连接器（HTTP + 自定义 Header）」 | 可接入（首次连接由用户在豆包客户端完成） |
| DeepSeek | DeepSeek Harness 的 `dsh-mcp-client`（Streamable HTTP） | 云端受限：Harness 需本机/桌面端运行 |
| ChatGPT / Claude / Gemini | 官方远程 MCP / 连接器 | 待验证，仅登记扩展位 |

权限只有 `can_read` / `can_write` 两个开关，不按业务类别或工具逐个授权。
