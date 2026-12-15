# P07-002 V1.0 执行报告：豆包云端连接迁移核查与领星代理入口隔离

> 执行时间：2026-12-15 ｜ 执行者：豆包工作（AI-1 项目）
> 生产：<https://ai-1.sorilo-uk.com/> ｜ MCP：`https://ai-1.sorilo-uk.com/mcp`
> 本报告严格区分：**已实现 / 已部署 / 已验证 / 未完成 / 受豆包官方平台限制**。

## 0. 结论摘要

| 目标 | 结论 | 状态归类 |
| --- | --- | --- |
| 目标一：连接器云端化（配置与凭证存云端） | 豆包工作**不存在**官方「云端自定义 MCP 连接器」能力；自定义连接器仅支持本地电脑，凭证存本地客户端 | **受豆包官方平台限制**，未迁移 |
| 目标一替代：差距报告 | 已产出，含官方依据与唯一可行替代（火山方舟 Managed Agents，不适用个人版） | 已实现 |
| 目标二：领星代理入口隔离（三层） | 代码已实现、已部署生产 `0.7.2`、本地四身份矩阵全绿、生产包体已核验 | 已实现 / 已部署 / 部分已验证 |

一句话：**AI-1 对外 MCP 已不再暴露任何领星代理工具，直接调用返回 `LINGXING_PROXY_DISABLED` 且不触达领星上游；豆包应直接调用自身已连接的领星 MCP。**连接器云端化因平台能力缺失未执行，本地连接器与旧凭证均未改动。

## 1. 生产交付事实

| 项 | 值 |
| --- | --- |
| GitHub HEAD | `93c83270daf2676ea87c4ff2f8ec8e930cf14330`（`fix(mcp): 恢复 ai1_inspection_run 的 store_id 入参`） |
| 本次提交链 | `5a55a01`（网关隔离）→ `a99ed16`（测试 + 版本号）→ `93c8327`（修复入参） |
| CI | CI #59 于 `93c8327` **completed successfully，32s**（#56 29s、#58 35s 亦通过；#57 被 concurrency 取消，符合预期） |
| Worker 版本 | `0.7.2`（`wrangler.jsonc` 的 `APP_VERSION` 与 `src/gateway.ts` 的 `SERVER_VERSION` 同步） |
| Worker Version ID | `e73d7a36-b836-44be-b5b8-a479ccc91033` |
| 生产健康检查 | `GET /api/health` → 200，`{"version":"0.7.2","status":"ok","database":"ok"}` |
| 生产 MCP 匿名访问 | `POST /mcp` 无令牌 → 401 `-32001`（`tools/list` 与 `lingxing_action` 均 401） |
| 生产包体核验 | 已下载线上脚本，含 `LINGXING_PROXY_DISABLED` 5 处、`0.7.2`、`lingxing_approval_status`、`ai1_live_product`，证明拦截代码确实在线上 |

修改文件清单（4 个，全部与两个目标直接相关）：

1. `src/gateway.ts`（667 → 733 行，0.7.1 → 0.7.2）
2. `src/operations-mcp.ts`（仅 `ai1_live_product` 描述加「仅 AI-1 内部页面/后台使用」）
3. `tests/unit/gateway.test.ts`（新增 P07-002 用例 5 条）
4. `wrangler.jsonc`（`APP_VERSION` 0.7.1 → 0.7.2）

未改动：`src/lingxing-live.ts`、`callUpstream`、`resolveActionKind`、`syncRegistryFromProfile`、D1 结构、其他 Worker、`1122.sorilo-uk.com`。

## 2. 目标一：豆包云端连接器能力核查

### 2.1 官方能力逐项核对

| 待核查能力 | 官方结论 | 依据 |
| --- | --- | --- |
| 云端自定义 MCP 连接器 | **不支持**。自定义连接器弹窗原文「自定义连接器仅支持在本地电脑中使用」 | <https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins> |
| 云端连接器创建与管理 | 无入口；连接器在客户端「添加插件 → 自定义连接器」内维护 | 同上 |
| 云端 Header 鉴权 | HTTP 类型支持自定义 Header，但**定义与凭证都保存在本地客户端** | 同上、<https://open.zhihuiya.com/devportal/integrations/doubao> |
| 云端 Secret / 凭证保险库 | 官方仅表述「访问凭证/密钥将安全加密存储并仅在执行任务指令所需时代表你使用」，无云端保险库管理页 | <https://www.doubao.com/legal/DoubaoAgentModeNotice> |
| 工作空间级连接器共享 | 无个人版能力；企业侧为「企业自建插件 + 管理员审核」（内测），非云端 MCP 连接器 | <https://www.doubao.com/work/docs/zh-cn/articles/642203311739-review-custom-plugins.md>、<https://www.doubao.com/work/docs/zh-cn/articles/351270622204-manage-custom-plugins.md> |
| 云端任务调用自定义 MCP | 云电脑任务可执行指令，但连接器仍需本地「工作模式 + 本地电脑」加载；云主机会话中 `ai1_*` 工具不出现（实证） | <https://www.doubao.com/work/docs/zh-cn/articles/047323472965-work-task-mode> |
| 云端任务持续保存授权 | 无官方说明与入口 | `llms.txt` 全量索引无对应文章 |

> 检索范围含官方文档全量索引 <https://www.doubao.com/work/docs/llms.txt>，未出现「云端连接器 / 连接器共享 / Secret Vault」类条目。

### 2.2 唯一可行的「云端侧」替代方案（本次不可自主完成）

火山方舟 Managed Agents + Vaults：方舟托管 Agent 可挂 MCP、用 Vaults 注入第三方凭据、以 `env_id` / `vault_ids` 绑定自托管环境与凭据，再以「工作伙伴」形式在豆包工作内 `@` 使用。文档明示**不适用于豆包个人版**，需豆包团队/企业订阅 + 方舟 Agent 接入 + 方舟 API Key + 企业管理后台权限。

依据：<https://ark.volcengine.com/region:cn-beijing/docs/use-managed-agents-in-doubao-work>

### 2.3 因此未执行的动作（按任务书第 6 条）

- 未创建「云端 AI-1Read / AI-1Write」连接器（平台不支持，包装本地连接器即违规）。
- 未轮换、未撤销 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN`（本地 AI-1Read / AI-1Write 仍在用，先迁移后撤销的前提不成立）。
- 未清理本地连接器与本地凭证。
- 未使用 Cookie 抓取、逆向接口或模拟登录。

### 2.4 当前连接器真实状态

| 项 | 状态 |
| --- | --- |
| 云端连接器 | 不存在（平台不支持） |
| 是否仍依赖本地客户端 | **是**。AI-1Read / AI-1Write 保存在本地豆包客户端的「工作模式 + 本地电脑」任务里 |
| 凭证保存位置 | 豆包客户端本地加密存储（官方说明：加密存储、执行时使用），非云端工作空间 |
| Read 真实调用 | P07-001 已在本地客户端完成：`tools/list`、产品搜索、产品详情、知识库检索、运营日历、任务查询全部成功 |
| Write 真实调用 | P07-001 已完成一次最小写入：`ai1_operation_log_create` 创建 `pol_17fe1f9f335d0759` 并读回（测试记录已按计划清理） |
| 本地旧凭证是否撤销 | 否（迁移未成功，按「先迁移后撤销」不提前废弃） |
| 云端任务能否持续调用 | **不能**。云主机执行环境会话中不加载自定义连接器 |

## 3. 目标二：领星代理入口全局隔离

### 3.1 三层实现

**第一层：列表隔离（全身份）**

- 新增 `LINGXING_PROXY_TOOLS = ["lingxing_help","lingxing_search","lingxing_action","lingxing_approval_status","ai1_live_product"]`。
- `isLingxingProxyTool(name)`：`lingxing_` 前缀或命中清单即为 true，未来同步出的新领星工具同样被拦。
- `tools/list` 改为 `rows.filter((r) => upstreamToolVisible(r, perm))`，**删除**原「服务令牌才隐藏上游」的身份分支；内部工具链追加 `.filter((t) => internalToolVisible(t.name, t.kind, perm))`。全身份（服务令牌 / 普通 D1 账号 / 历史令牌 / 其他客户端）一致生效。

**第二层：直接调用拦截**

- `tools/call` 在取到内部工具后、进入任何分支前即判定 `isLingxingProxyTool(toolName)`，命中即写审计（`status=rejected`、`error_code=LINGXING_PROXY_DISABLED`、`integration_key=null`、`latency_ms=0`）并返回 JSON-RPC `-32010` + `data.code=LINGXING_PROXY_DISABLED`。
- 该分支在 `callUpstream` 之前返回，**绝不会向领星上游发起请求**。

**第三层：工具说明清理**

- `initialize` 结果新增 `instructions`：明确「只提供 AI-1 自身业务管理能力」「不提供领星代理」「领星经营数据请直接调用豆包已连接的领星 MCP」「`lingxing_*` 已下线」。
- 文件头注释同步改写；`ai1_live_product` 描述前置「（仅 AI-1 内部页面/后台使用，不对任何外部 MCP 身份暴露）」。

### 3.2 本地验证（wrangler dev 全栈，四身份）

| 身份 | `serverInfo.version` | `tools/list` 数量 | 领星代理工具 | 结果 |
| --- | --- | --- | --- | --- |
| 服务只读（对应 AI-1Read） | 0.7.2 + instructions | 14（原 15） | 0 | 通过 |
| 服务读写（对应 AI-1Write） | 0.7.2 + instructions | 27（原 28） | 0 | 通过 |
| 普通 D1 只读 | 0.7.2 + instructions | 14 | 0 | 通过 |
| 普通 D1 读写 | 0.7.2 + instructions | 27 | 0 | 通过 |

- 五个工具（`lingxing_help/search/action/approval_status` + `ai1_live_product`）在四身份下直接调用：HTTP 200 + `error.code=-32010` + `data.code=LINGXING_PROXY_DISABLED`，共 20 条命中。
- 审计表核对：本次产生 20 条 `LINGXING_PROXY_DISABLED` rejected、4 条 success、2 条 denied、2 条 error；`integration_key='lingxing-mcp'` 的记录全部为 2026-12-14 历史数据，**本次 0 条**，证明未触达上游。
- 业务回归：`ai1_product_search` 四身份成功；`ai1_operation_log_create` 在只读身份 `-32003`、读写身份通过权限校验（仅因本地无该产品返回 `-32008`）。
- 只读 / 读写权限隔离未受影响。

### 3.3 生产验证（本次实际完成）

| 检查 | 结果 |
| --- | --- |
| 线上代码含拦截 | 已下载线上脚本：`LINGXING_PROXY_DISABLED` × 5、`0.7.2`、代理清单齐全 |
| 匿名 `tools/list` | 401 `-32001`（鉴权前置于业务，符合设计） |
| 匿名 `lingxing_action` 直调 | 401 `-32001`（未进入业务分支，未触达上游） |
| 生产 D1 今日审计 | 19 条 success + 1 条 `PERMISSION_DENIED`，全部 `integration_key=null`；**`lingxing-mcp` 上游调用 0 条** |

**未完成（客观限制）**：生产环境「服务只读 / 服务读写 / 普通 D1 只读 / 普通 D1 读写」四身份的真实 MCP 调用矩阵**无法用脚本注入**——两个 `MCP_*_TOKEN` 明文创建后不可回捞，生产管理员密码仅在用户手中，`SESSION_SECRET` 不可读取或修改。因此生产侧以「包体内容 + 匿名鉴权 + D1 审计 + 版本号」为证据，不把本地矩阵写成生产结果。

### 3.4 保留与不影响

- `src/lingxing-live.ts`、`callUpstream`、`resolveActionKind`、`syncRegistryFromProfile` 全部保留；领星连接凭证未删除。
- `ai1_live_product` 内部调用方 `src/intelligence-api.ts` 直连 `intel.fetchLiveForProduct`，不经 MCP，因此内部能力不受影响。
- 产品、知识库、日历、任务等内部工具无删改：内部 28 个（15 读 + 13 写）仅隐藏 `ai1_live_product`，上游领星 4 个全部下线；对外可见数量由「读 15 / 写 28」变为「读 14 / 写 27」。

## 4. 兼容性与 CI

| 项 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过（测试文件补 `import type { ToolPermission }`） |
| `npm test` | **106 passed**（原 101，新增 5 条 P07-002 用例） |
| `npm audit --omit=dev`（CI 内） | 通过 |
| 密钥扫描（CI 内） | 通过，无硬编码凭证 |
| `wrangler deploy --dry-run` | 通过，Total Upload 410.38 KiB / gzip 94.66 KiB |
| 本地测试环境清理 | `.dev.vars` 已还原（sha256 `7d8fe2fd…cb9feba`，162 字节）；本地 D1 中 `acc-p07002-*` / `tok-p07002-*` 已删除，复查计数 0；临时文件与 `wrangler dev` 进程已清理 |

## 5. 未完成事项及原因

| 事项 | 状态 | 原因 |
| --- | --- | --- |
| 豆包云端连接器创建 | 未完成 | 豆包官方不提供云端自定义 MCP 连接器（个人版） |
| 凭证迁入官方云端安全存储 | 未完成 | 同上，无云端凭证保险库 |
| 本地连接器清理、旧凭证撤销 | 未执行 | 迁移未成功，撤销会破坏当前可用通道 |
| 生产四身份 MCP 矩阵 | 未完成 | `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 明文不可回捞；管理员密码在用户侧 |
| 生产写入回滚测试 | 未做 | 同上（无可用生产令牌与测试产品） |

## 6. 用户侧可选动作（非本项目自动执行）

1. 在本机豆包客户端「工作模式 + 本地电脑」任务中查看 AI-1Read 操作数应由 15 → **14**、AI-1Write 由 28 → **27**，可作为隔离生效的界面实证。
2. 若需要生产侧四身份实测，可由用户在 AI-1 后台「AI 智能账号」重新签发一次性测试令牌（用完即撤销），或提供一次管理员会话；本报告不索取任何令牌明文。
3. 若希望 `ai1_live_product` 恢复为对外只读工具，需一次显式决策（当前按「所有可能导致误走领星代理的入口」一并隐藏）。

## 7. 安全口径

- 报告与聊天只记录 Secret 名称、服务身份、工具名、业务 ID、审计统计，不记录任何令牌值、Cloudflare Key、GitHub Token。
- 未生成新的明文本地密钥文件；未修改 `SESSION_SECRET` / `CREDENTIAL_MASTER_KEY`；未重置生产 D1。
- 未影响其他 Worker 与 `1122.sorilo-uk.com`。