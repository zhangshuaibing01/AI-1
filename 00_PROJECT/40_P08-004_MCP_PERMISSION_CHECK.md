# P08-004 MCP 及权限体系验证记录

> 验证日期：2026-12-16 ｜ 基线：`main` @ `6f609eb`（生产 0.8.0）｜ 范围：AI-1 MCP 网关 + P07-002 门禁 + 双 MCP 边界

## 1. 本轮实际完成的验证

### 1.1 代码核对（`src/gateway.ts`）

- 全局隔离集合包含：`lingxing_help`、`lingxing_search`、`lingxing_action`、`lingxing_approval_status`、`ai1_live_product`（共 5 个）。
- `tools/list` 对服务令牌（Read / Write）与普通 D1 账号（`integration_key=null`）统一过滤上述 5 个工具，不区分身份。
- `tools/call` 命中隔离集合直接返回 JSON-RPC 错误 `-32010 LINGXING_PROXY_DISABLED`，不向领星上游发送请求。
- `initialize.instructions` 声明：AI-1 MCP 只提供内部业务工具，豆包查领星数据直接使用自身领星 MCP。
- Read 身份只看到只读工具；Write 身份可看到读写工具，但需要确认的写入仍受确认机制约束。
- 生产 bundle 在 0.7.2 部署时已 grep 到 `LINGXING_PROXY_DISABLED` 与代理清单（28 号报告）；0.8.0 未修改该文件（`src/gateway.ts` 在 0.8.0 范围内无变更记录）。

### 1.2 自动化测试（本地实际运行）

- `npm test` → **146 passed / 2 skipped**（`business-ui.test.js` 需 Chrome）；其中 `tests/unit/gateway.test.ts` 17 项通过。
- P07-002 相关用例 5 条全部通过：
  1. 四个 `lingxing_*` 与 `ai1_live_product` 全部识别为代理入口；
  2. AI-1 内部业务工具不受影响；
  3. 上游注册表工具对全部身份都不可见；
  4. 内部工具列表对四种身份都不含代理入口；
  5. 只读身份仍看不到写工具，读写身份仍看不到不可用工具。

### 1.3 生产匿名探测（2026-12-16）

| 请求 | 实际结果 |
| --- | --- |
| `GET https://ai-1.sorilo-uk.com/mcp` | 405（仅 POST） |
| `POST /mcp`（无 Authorization，`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`） | 401 |
| `GET /`、`GET /products`（未登录） | 302 |
| `GET https://1122.sorilo-uk.com/` | 200（未受影响） |

### 1.4 双 MCP 边界（复核 29 / 25 号文档）

- 领星 MCP：豆包直接连接，用于实时经营数据；AI-1 只保留内部 `src/lingxing-live.ts` 调用能力，不对外暴露为代理入口。
- AI-1 MCP：只提供 AI-1 内部业务管理工具（产品 / 日历 / 计划 / 任务 / 巡检 / 知识 / 运营记录）。
- 豆包当前会话为何不能直接调用 AI-1 MCP：**豆包云端自定义 MCP 连接器受个人版限制**，连接器与凭证仍在本地客户端；本轮环境也没有 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN`，因此无法由 AI 侧发起带令牌调用。

## 2. 未完成的验证（需外部授权）

| 验证项 | 状态 | 原因 / 所需 |
| --- | --- | --- |
| 生产 Read / Write 服务令牌 `tools/list` | 未执行 | 令牌明文不可回捞；需用户签发一次性测试令牌，不得粘贴到聊天 |
| 生产普通 D1 只读 / 读写账号 `tools/list` | 未执行 | 需管理员会话或测试账号令牌 |
| 生产直接调用五个禁用工具 → `-32010` | 未执行 | 同上 |
| 领星上游调用计数 = 0 | 未执行 | 需 D1 只读查询（`mcp_call_logs` / 审计） |
| 已撤销 / 无效令牌 | 未执行 | 需令牌管理操作 |

**建议的授权方式（不要求明文出现在聊天中）**：
1. 用户在 AI-1 后台「AI 智能账号」创建两个一次性测试令牌（Read / Write），通过安全环境变量注入到下一次执行环境；
2. 或由用户登录后在前端核对，并提供截图/结果；
3. 或授权 D1 只读访问以便查询 `mcp_call_logs`、`ai_tokens`（不读取明文）。

## 3. 结论

- **已实现 / 已部署（代码层）**：P07-002 五工具全局隔离、直接调用拦截、工具说明清理，0.8.0 继续有效。
- **已验证（本地）**：`gateway.test.ts` 17 项通过，覆盖四种身份的工具可见性矩阵。
- **已验证（生产匿名层）**：`/mcp` 405 / 401 门禁有效。
- **未完成**：生产四身份带令牌实测（受凭据限制），不将其记为已完成。