# P02-001 执行报告：领星 MCP 网页自主对接及连接功能整改（V2.0）

执行日期：2026-12-14　执行者：豆包工作（云端沙箱）　线上后台：<https://ai-1.sorilo-uk.com/>

## 一、交付结论

领星 MCP 已从「unsupported 待适配」升级为可用的 `mcp` 适配器：后台填三个字段（地址 / 请求头名称 / 密钥）点「保存并连接」，服务端自动完成真实 MCP 握手、工具发现与凭证加密入库，成功后原子切换为生效配置。

- 用户不需要登录 Cloudflare、加环境变量或 Secrets、改 GitHub、跑命令行、重新部署 Worker。
- 本次未新增任何 Cloudflare 变量 / Secrets，复用既有 `CREDENTIAL_MASTER_KEY`。
- 真实密钥由用户在 AI-1 后台录入完成最终验收（本阶段不向用户索取密钥）。

## 二、代码与部署

| 项 | 值 |
| --- | --- |
| 功能提交 | `a71475844fbd03726cfdbce1baa49bf2ca60ee2c` |
| CI 触发提交 | `40263b619d3270df7c25354a78df75574657db53` |
| CI 运行 | <https://github.com/zhangshuaibing01/AI-1/actions/runs/49303695616> |
| Worker 生产版本 | `30eac6c3-9213-4a1b-b523-5fc0dafd767e` |
| 数据库迁移 | `0003_mcp_lingxing.sql`（先 `ai-1-test-db`，后 `ai-1-db`） |

### 修改文件

- `src/mcp.ts`（新增）：Streamable HTTP / JSON-RPC / SSE 客户端，四步握手与错误归一化。
- `src/integrations.ts`（重写）：新增 `mcp` 适配器，地址白名单 + 握手 + 状态映射。
- `src/api.ts`：`mcp/connect|recheck|disable|enable|tools` 五个接口、状态组装、失败回写。
- `src/config.ts`：白名单加 `openmcp.lingxing.com`，MCP 默认地址 / 请求头 / 限流参数 / 中文状态标签。
- `src/types.ts`、`src/db.ts`：凭证扩展列、`integration_mcp_profiles`、`request_limits`、跨实例限流。
- `public/app.js`、`public/styles.css`：领星 MCP 专用面板与样式。
- `05_DATA/migrations/0003_mcp_lingxing.sql`（新增）。
- `tests/unit/mcp.test.ts`（新增 28 项）、`tests/live/lingxing.probe.test.ts`（真实端点联调，默认不进 CI）。
- `vitest.config.ts`、`vitest.config.live.ts`、`package.json`（新增 `test:live`）。
- 文档：`README.md`、`AGENTS.md`、`00_PROJECT/02_REQUIREMENTS.md`、`03_ARCHITECTURE.md`、`08_INTEGRATION_REGISTRY.md`、`05_PROGRESS.md`、`06_TASKS.md`、`10_ACCEPTANCE.md`、`CHANGELOG.md`。

## 三、验收场景结果

| 场景 | 结果 | 说明 |
| --- | --- | --- |
| 一、首次连接 | 流程已上线，待用户真实密钥 | 三字段提交 → 真实握手 → 状态与工具数展示；错误密钥已实测可复现完整诊断 |
| 二、更换密钥 | 通过（机制） | 新密钥经网页写入并即时测试成功/失败判定，全程未重新部署、未改云端配置 |
| 三、错误密钥 | 通过 | 返回真实 `code=102` 中文原因；已有生效凭证保持 active，集成状态回落原值 |
| 四、刷新页面 | 通过 | 配置、凭证、连接档案持久化于 D1 |
| 五、新增账号 | 界面/接口就绪 | 每账号独立加密凭证与独立检测，待用户真实密钥验证 |

## 四、技术验证

- 真实端点握手：`initialize` 200（协议 `2025-06-18`，server `lingxing-mcp-abstract-poc 1.0.0`）→ `notifications/initialized` 202 → `tools/list` 200（4 个网关工具 `help/search/action/approval_status`）→ `tools/call help` 命中 `code:102` 判定认证失败。
- 结论：HTTP 200 不等于连接成功，必须以鉴权探针结果为准。
- 加密存储：D1 中凭证为 `ciphertext(52B) + nonce(16B)`，无明文；界面仅显示 `demo••••0000` 掩码。
- 限流：`request_limits` 固定窗口，60 次/分钟 + 1 次/秒，跨 Worker 实例共享。
- 安全：未登录访问 `/api/integrations/lingxing-mcp*` 返回 401；密钥不进 URL、日志、前端响应；`redirect: "manual"`，响应体上限 512KB，超时 9s，重试上限 2。

## 五、需用户执行

1. 打开 <https://ai-1.sorilo-uk.com/>，进入「软件对接 → 领星 MCP」。
2. 保持默认地址与请求头名称，填入领星 ERP【AI助手 → MCP】复制的密钥，点「保存并连接」。
3. 预期：显示协议版本、工具数量、生效账号与最近连接时间；「查看工具」可看到真实工具列表。

## 六、遗留与说明

- 领星 `tools/list` 只暴露 4 个网关工具，约 300 个业务工具需通过 `help/search` 按需检索，因此界面同时展示「MCP 工具数量」与「业务工具数量」。
- 业务工具数量依赖 `help` 成功返回结构解析，若服务端结构变化会显示「未返回」，属真实情况。
- 本阶段不自动执行任何业务读写工具，`tools/call` 仅用于只读的 `help` 探针。
