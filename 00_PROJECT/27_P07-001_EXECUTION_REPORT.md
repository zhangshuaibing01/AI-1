# P07-001 补充执行报告：Cloudflare 授权自主配置

> 任务：P07-001 补充要求——由豆包工作通过现有 Cloudflare 授权，自主完成 AI-1 Worker 的 Secrets、运行变量、MCP 读取/写入凭证配置、部署与生产验证
> 执行者：豆包工作
> 日期：2026-12-15
> 状态：**Cloudflare 侧配置与生产读写验证完成；豆包侧连接器绑定未完成**

## 一、执行结论

1. 现有 Cloudflare 连接**具备本项目所需权限**，已自主完成 Workers Secrets、运行变量、生产部署与 MCP 读写验证，未要求用户进入 Cloudflare Dashboard 创建任何变量或密钥。
2. 已创建两个独立 MCP 服务令牌 Secret：`MCP_READ_TOKEN`（只读）、`MCP_WRITE_TOKEN`（读写）。二者均为高强度随机值，仅存在于 Cloudflare Workers Secrets，未输出到聊天、未写入 GitHub、未写入报告、未落盘。
3. 读取授权已验证：`tools/list` 返回 15 个 AI-1 内部只读工具；产品搜索、产品详情、知识库检索、运营日历、任务查询均完成真实生产调用。
4. 写入授权已验证：经用户明确确认后，读写令牌成功写入一条运营日志，并可读回；只读令牌调用写工具被拒绝，Read / Write 分离生效。
5. 生产 Worker 已部署 `0.7.1`，`/api/health` 返回 `version=0.7.1`、`database=ok`。
6. GitHub 代码已补齐并推送；最终提交 CI 成功。
7. **未完成项：豆包侧 AI-1 MCP 连接器绑定与“豆包真实调用”验证。** 当前会话没有 `ai1_*` 工具；平台未提供连接器配置 API，浏览器未登录豆包工作；两个服务令牌的明文在创建后不可取回。该项不能由本轮用 Node 客户端调用冒充。

## 二、Cloudflare 连接与权限

| 检查项 | 结果 |
| --- | --- |
| Cloudflare 连接状态 | 可用；`wrangler whoami` 成功 |
| 认证方式 | 现有账号级 API Key（Global API Key），非新建 Token |
| Workers 脚本部署 | 具备 |
| Workers Secrets 写入 | 具备 |
| D1 远程读写 | 具备 |
| 部署与版本查询 | 具备 |
| 旧 `cf_api_token` | 已验证无效（`9109 Invalid access token`），未使用 |
| 新建 Cloudflare API Token | 未创建 |
| 轮换 `SESSION_SECRET` / `CREDENTIAL_MASTER_KEY` | 未执行，保持原值 |

结论：现有连接权限满足本项目需要；没有出现权限不足，也没有要求用户手工创建应用密钥或将 Cloudflare API Token 发到聊天。

## 三、Worker 配置与 Secrets

- Worker：`ai-1`
- 生产地址：<https://ai-1.sorilo-uk.com/>
- MCP 端点：<https://ai-1.sorilo-uk.com/mcp>
- D1：`ai-1-db`，ID `6fb414f4-d9e8-4ab6-8b1d-071c8a3f3232`
- 运行变量：`APP_VERSION=0.7.1`、`APP_ENV=production`
- Cron：`*/15 * * * *`、`15 1 * * *`
- 生产 Secrets 名称：`SESSION_SECRET`、`CREDENTIAL_MASTER_KEY`、`MCP_READ_TOKEN`、`MCP_WRITE_TOKEN`

说明：

- `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 使用 Node `crypto.randomBytes(32).toString("base64url")` 生成，前缀 `ai1_`，长度 47 字符。
- 两个令牌仅通过 `wrangler secret put` 写入 Workers Secrets；没有创建明文密钥文件，没有写入 `.env`、README、执行报告、日志或 GitHub。
- 未新增 `SETUP_TOKEN`，未修改现有 D1 账号 `ai-bq5sgq6ww1118v` 的权限。
- 未覆盖其他项目配置，未创建不必要的额外密钥。

## 四、MCP 授权模型

现有 AI-1 MCP 的 D1 账号只有账号级 `can_read` / `can_write`，没有 token 级独立 scope。若直接把现有账号开 Write，会使既有读取令牌同时获得写权限，不符合“独立读取/写入凭证”。

本次采用兼容方案：

| 凭证 | Secret 名称 | 服务身份 | 可见工具 | 上游 `lingxing_*` |
| --- | --- | --- | --- | --- |
| 只读令牌 | `MCP_READ_TOKEN` | `svc-doubao-read` | 15 个 AI-1 内部读工具 | 不暴露 |
| 读写令牌 | `MCP_WRITE_TOKEN` | `svc-doubao-write` | 28 个 AI-1 内部工具（15 读 + 13 写） | 不暴露 |

实现要点：

- `src/gateway.ts` 在 D1 token 校验前匹配两个 Worker Secret；匹配成功返回合成服务账号。
- 服务令牌调用非 AI-1 内部工具返回 `-32602` / `SERVICE_TOKEN_TOOL_DENIED`。
- `tools/list` 对服务令牌过滤 `integration_key === "lingxing-mcp"` 的上游工具。
- 原有 D1 账号/token 逻辑保留，未删表、未迁移、未改变历史令牌。

## 五、读取授权验证

使用只读令牌对生产 MCP 发起真实 HTTP 调用：

| 验证项 | 结果 |
| --- | --- |
| `initialize` | HTTP 200 |
| `tools/list` | 15 个工具，全部为 AI-1 内部读工具；`lingxing_*` 为 0 |
| `ai1_product_search` | 成功，返回生产产品 |
| `ai1_product_get` | 成功，返回 `product` 上下文 |
| `ai1_knowledge_search` | 调用成功，`items=0`（生产知识库为空） |
| `ai1_calendar_list`（2026-12-01 至 2026-12-31） | 成功，`items=447` |
| `ai1_task_list` | 成功，`items=0` |
| 只读令牌调用 `ai1_operation_log_create` | 被拒绝，错误码 `-32003` |

结论：只读授权可用，且不能执行写操作。

## 六、写入授权验证

写入测试已按要求先取得用户确认。

| 验证项 | 结果 |
| --- | --- |
| `initialize` | HTTP 200 |
| `tools/list` | 28 个工具，全部为 AI-1 内部工具；`lingxing_*` 为 0 |
| `ai1_operation_log_create` | 成功写入一条运营日志 |
| 日志标题 | `P07-WRITE-TEST` |
| 日志描述 | `ARCH-001 / P07 write verification; AI-1 only; no Amazon changes.` |
| `ai1_operation_logs` 读回 | 成功找到 `P07-WRITE-TEST` |
| 测试数据清理 | 已验证并删除；剩余 0 条 |

写入只作用于 AI-1 内部业务表，未改亚马逊售价、广告、库存，未改数据库结构，未开放 AI-1 程序修改、Cloudflare 管理、GitHub 管理权限。

## 七、豆包真实调用验证

**状态：未完成。**

事实：

- 当前会话没有暴露任何 `ai1_*` MCP 工具。
- `tool_search` 未返回 AI-1 工具。
- 浏览器当前只有空白页；访问豆包工作显示营销首页，未登录；AI-1 管理端跳转 `/login`，未登录。
- 平台未提供可直接管理 AI-1 自定义 MCP 连接器的 API。
- `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 的明文只在创建时存在于单次执行会话，当前已不可取回，只保存在 Cloudflare Secrets。

因此，本轮**没有**把 Node/curl 发起的 MCP 调用冒充为“豆包真实调用”。

剩余闭环动作（需要用户参与的唯一环节）：

1. 登录豆包工作；
2. 在连接器/插件设置中添加或更新 AI-1 MCP 地址 `https://ai-1.sorilo-uk.com/mcp`；
3. 由豆包工作完成连接器授权绑定。

如需同时完成令牌填入，必须重新生成 `MCP_READ_TOKEN` / `MCP_WRITE_TOKEN` 并覆盖现有 Secrets；新值可直接写入连接器，不展示给用户。该项涉及覆盖现有 Secret，需用户明确同意后执行。

## 八、代码、GitHub 与 CI

### 8.1 代码改动

- `src/gateway.ts`：新增静态服务令牌匹配、服务身份、上游工具过滤、服务令牌拒绝上游调用；版本号升至 `0.7.1`。
- `src/types.ts`：`Env` 新增 `MCP_READ_TOKEN`、`MCP_WRITE_TOKEN`。
- `wrangler.jsonc`：`APP_VERSION` 改为 `0.7.1`。
- `.env.example`：新增两个令牌的占位符与说明，不含真实值。

本地验证：`npm run typecheck` 通过；`npm test` 101 项全部通过；`npm run build` dry-run 成功。

### 8.2 GitHub 提交

| Commit | 内容 | 结果 |
| --- | --- | --- |
| `8b4e47d5c9e678b2d107e02c188d5b0609f32984` | 声明令牌与版本 | CI 失败（`types.ts` 提交不完整） |
| `65bcb987dd0881ae95b941fd94818699857a0c86` | 网关服务令牌实现 | CI 失败（同类类型缺失） |
| `efb0d37328cc160c99c11d9346f2e0c242efe346` | 补全 `types.ts` 既有类型 | **CI 成功** |

最终远端 `main` HEAD：`efb0d37328cc160c99c11d9346f2e0c242efe346`

CI 页面：<https://github.com/zhangshuaibing01/AI-1/commit/efb0d37328cc160c99c11d9346f2e0c242efe346/checks>

最终 CI：**Success**，24s；包含类型检查、101 项单元测试、生产依赖审计、仓库密钥泄露扫描、dry-run 构建。仅有 Node.js 20 弃用警告，不影响结果。

> 说明：前两次提交因 `types.ts` 只提交了部分内容导致类型检查失败；已在第三次提交补全并通过。该失败记录保留，不隐瞒。

### 8.3 生产部署

- Worker 版本：`0.7.1`
- Version ID：`407468b3-fd5d-4ff8-bad6-608261c2d177`
- `/api/health`：`version=0.7.1`、`status=ok`、`database=ok`
- 生产部署代码与最终 GitHub HEAD 的业务代码一致；GitHub 侧仅多出本次报告与文档提交。

## 九、安全合规核对

| 要求 | 执行 |
| --- | --- |
| 敏感凭证使用 Workers Secrets | 是 |
| 使用安全随机数 | 是，32 字节随机数 |
| 密钥输出到聊天 | 否 |
| 密钥写入 GitHub | 否 |
| 密钥写入 README / 报告 / 日志 | 否 |
| 创建明文密钥文件 | 否 |
| 写入本地持久化文件 | 否 |
| 复用其他项目密钥 | 否 |
| 擅自轮换系统主密钥 | 否 |
| 将 Cloudflare API Token 当作 MCP 凭证 | 否 |
| 先只读验证再写入 | 是 |
| 写入测试经用户确认 | 是 |
| 开放 AI-1 程序 / Cloudflare / GitHub / D1 结构修改权限 | 否 |

## 十、未完成事项

1. **豆包侧连接器未绑定。** 原因：当前会话无 `ai1_*` 工具；平台无连接器配置 API；浏览器未登录豆包工作；令牌明文不可取回。
2. **“豆包真实调用”未验证。** 原因同上；本轮验证均为 Node MCP 客户端对生产端点的真实 HTTP 调用，不能冒充豆包客户端调用。
3. **生产知识库仍为空。** `knowledge_documents=0`、`knowledge_rules=0`、`knowledge_chunks=0`；`ai1_knowledge_search` 返回 0 条。
4. **生产计划/任务仍为 0。** `ai_plan_versions=0`、`ai_tasks=0`；本轮未创建业务计划或任务。
5. **4 个 `lingxing_*` 上游工具仍对普通 D1 账号可见。** 本次只对两个服务令牌隐藏；是否对所有账号默认关闭尚未决策。
6. **写入测试日志已清理。** `P07-WRITE-TEST` 已删除，生产剩余 0 条。
7. **CI 历史有两次失败。** 已由 `efb0d37` 修复，最终 CI 成功；失败原因为提交不完整，不是生产代码缺陷。

## 十一、最终验收对照

| 验收项 | 结果 |
| --- | --- |
| Cloudflare 连接是否具备所需权限 | **是**（Workers / Secrets / D1 / 部署） |
| 是否成功创建必要 Secrets | **是**（`MCP_READ_TOKEN`、`MCP_WRITE_TOKEN`） |
| 是否成功配置运行变量 | **是**（`APP_VERSION=0.7.1`、`APP_ENV=production`） |
| 实际使用的 Secret 名称 | **`SESSION_SECRET`、`CREDENTIAL_MASTER_KEY`、`MCP_READ_TOKEN`、`MCP_WRITE_TOKEN`**（不显示值） |
| AI-1 MCP 读取授权验证 | **通过**（15 工具；5 类读取成功；写调用被拒） |
| AI-1 MCP 写入授权验证 | **通过**（经用户确认；写入并读回；测试数据已清理） |
| 豆包真实调用验证 | **未完成**（无连接器、无 `ai1_*` 工具、未登录、令牌明文不可取回） |
| Worker 生产部署版本 | **`0.7.1` / `407468b3-fd5d-4ff8-bad6-608261c2d177`** |
| GitHub 最新提交 | **`efb0d37328cc160c99c11d9346f2e0c242efe346`** |
| CI 运行结果 | **Success，24s** |
| 未完成事项及原因 | 见第十节 |

## 十二、结论口径

- 可以确认：Cloudflare 侧配置由豆包自主完成；两个 MCP 服务令牌已创建；只读/读写生产验证通过；Worker 已部署 `0.7.1`；GitHub 代码与 CI 已闭环。
- 不能确认：豆包工作已经通过 AI-1 MCP 完成真实业务调用。该结论必须等连接器绑定并由豆包客户端实际调用后再给出。