# P03-001 执行报告：AI 智能账号接入与统一 MCP 网关

执行日期：2026-12-14　执行者：豆包工作（云端沙箱）　线上：<https://ai-1.sorilo-uk.com/>

## 一、整体状态

已完成：对外 MCP 网关（`POST /mcp`）、AI 账号与独立令牌、Read/Write 权限中心、工具注册与内部分类、调用审计、管理页 `/ai`、云端测试与生产部署。

未完成（如实说明）：豆包首次官方授权需你在豆包客户端完成；DeepSeek Harness 目前只能在本机/桌面端运行，纯云端账号接入受限；ChatGPT / Claude / Gemini 账号级远程 MCP 尚未验证。

## 二、代码与部署

| 项 | 值 |
| --- | --- |
| 功能提交 | `95dcb2690704dbbd4b4e21b0d011a3d09b47b652` |
| 最终 HEAD | `039a2372d9746f171eb0c30e8a920fc979d8b9df` |
| CI（HEAD，通过） | <https://github.com/zhangshuaibing01/AI-1/actions/runs/49312482180> |
| Worker 版本 | `d05403bd-7d36-4751-bb3e-205c7735bf7a` |
| MCP 网关地址 | `https://ai-1.sorilo-uk.com/mcp` |
| 迁移 | `0004_ai_gateway.sql`（测试库 → 生产库） |

## 三、实际授权方式

- 外部 AI → AI-1：`Authorization: Bearer ai1_...`，令牌只存 HMAC+SHA-256 哈希，90 天有效期，可撤销、可停用。
- AI-1 → 领星：沿用 P02 的加密凭证（`CREDENTIAL_MASTER_KEY`），服务端内存解密，不返回客户端。
- 未引入模型 API Key、第三方中转、Cookie 抓取。

## 四、账号接入状态

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| 豆包 | 待用户首次授权 | 豆包工作支持「新建自定义连接器（HTTP + 自定义 Header）」；AI-1 已生成连接参数与令牌能力 |
| DeepSeek | 云端受限 | 官方 Harness 支持 MCP 客户端与账号模型，但需本机/桌面端运行，官方暂无云端托管 |
| ChatGPT / Claude / Gemini | 待验证 | 仅登记扩展位，不宣称已支持 |

豆包与 DeepSeek 的真实领星数据查询：**未验证**（前者待授权，后者平台受限）。

## 五、工具统计

| 指标 | 数量 |
| --- | --- |
| 已注册工具 | 4 |
| 读取类（read） | 3：`lingxing_help`、`lingxing_search`、`lingxing_approval_status` |
| 写入/混合类（write/mixed） | 1：`lingxing_action`（执行任意业务工具，必须 Write） |
| 未确认分类 | 0（未确认行为一律不开放） |

说明：领星 `tools/list` 本身只暴露 4 个网关工具，约 300 个业务工具需通过 `help/search` 动态检索，最终由 `action` 执行。

## 六、权限与协议测试（本地真实运行）

| 测试 | 结果 |
| --- | --- |
| 未带令牌 / 坏令牌 | 401 `-32001`（生产同验） |
| 无权限 `tools/list` | 空列表 |
| 开启 Read | 返回 3 个只读工具 |
| 无 Write 调 `lingxing_action` | 拒绝 `-32003` |
| 开启 Write 调 `lingxing_action` | 通过权限层，进入上游（本地无有效凭证返回 `-32006`） |
| 权限即时生效 | 修改后下一次请求立即按新权限执行，无需重部署 |
| 上游 QPS | 连续调用触发 `-32004`（1 次/秒限制） |
| initialize | 返回协议 `2025-06-18`、serverInfo `AI-1 Business Center 0.3.0` |
| 分页 | 游标 `offset:` 编解码正常，单页 50 |
| 审计 | `mcp_call_logs` 记录平台、工具、类型、状态、耗时、错误码，参数/结果仅摘要 |

## 七、云端测试与部署

- 单元测试 72 项通过（新增网关权限、令牌、分类、分页、JSON-RPC 用例 12 项）。
- `tsc --noEmit` 通过；`wrangler deploy --dry-run` 通过；GitHub Actions CI 对真实 Commit 通过。
- 生产冒烟：`/api/health` ok；`/mcp` 无令牌/坏令牌均 401；`/ai` 未登录 302；领星 MCP 仍为 `connected`。
- 未重置数据库、未修改管理员密码、未更换加密主密钥、未新增 Cloudflare 变量或付费资源。

## 八、AI-1 主动调度可行性

- 豆包：官方未提供“以个人/企业账号向豆包提交任务并取回结果”的公开云端 API；连接器是豆包调用 AI-1，不是 AI-1 调用豆包。结论：**暂不支持**。
- DeepSeek：Harness 有 Headless / CLI 形态，可编程提交任务，但需本机或自托管运行，属云端运行受限。结论：**需额外常驻运行环境，本阶段不建设**。

## 九、需要你执行的事

1. 打开后台「AI 智能账号」→ 新增豆包账号 →「生成令牌」（只显示一次）。
2. 豆包工作 → 插件 → 右上角「+ 添加」→「新建自定义连接器」：
   - 名称：AI-1 企业数据中心
   - 类型：HTTP
   - URL：`https://ai-1.sorilo-uk.com/mcp`
   - Header：`Authorization` = `Bearer <令牌>`
3. 回到 AI-1 打开该账号的 Read 开关（Write 默认关闭，开启需二次确认）。
4. 在豆包提问：`请通过 AI-1 企业数据中心查询领星中一个你有权访问的店铺最近 7 天销售数据，并说明数据来源和时间范围。`
5. 在 AI-1「MCP 调用审计」核对对应调用记录。

## 十、其他说明

- 本阶段未执行任何真实业务写入；写入路径仅做权限与错误分支验证。
- 工具返回内容被视为不可信数据，不能提升为 AI-1 管理权限。
- 管理页 `/ai` 与主控制台共用管理员会话；`/mcp` 只认 AI 连接令牌，二者完全分离。
