# 权限修正：Read 账号可执行领星读取类业务工具（2026-12-14）

## 背景

领星 MCP 对客户端只暴露 4 个网关工具：`help`、`search`、`action`、`approval_status`。
所有真实业务查询与写入都要经 `action` 执行，`action` 自身是中性的执行入口。

P03-001 首版把 `action` 整条判为 mixed（必须 Write），导致只开 Read 的 AI 账号虽然能看到 `help/search`，却无法执行任何真实数据查询，与“Read 覆盖全部读取类工具”的目标冲突。

## 修正

1. `tools/list`：`action` 只要具备 Read 或 Write 任一项就可见（其余工具仍按类型过滤）。
2. `tools/call`：
   - 调 `lingxing_action` 时读取参数中的 `toolId`；
   - 先查 `mcp_tool_catalog` 缓存，未命中则调用上游 `search` 取该工具的 `toolType`（只读元信息，不执行业务）；
   - `toolType=read` 要求 Read，`toolType=write` 要求 Write；
   - 无法确认类型 → 拒绝，不冒进放行；
   - 审计 `kind` 记录目标工具的真实类型。
3. 新增 `mcp_tool_catalog` 表（迁移 `0005_tool_catalog.sql`），做惰性分类缓存；未知工具缓存为 `unknown`，避免反复请求上游。

## 验证（生产中真实凭证，远程 dev 预览）

| 场景 | 结果 |
| --- | --- |
| 只读账号 `tools/list` | 返回 4 个工具（含 `lingxing_action`） |
| 只读账号执行读取工具 `erp_listing` | 成功，返回美国站 Listing `total=191` |
| 只读账号执行写入工具 `advertising_add_negative_targets` | 拒绝 `-32003`，未触达上游 |
| 审计 | `lingxing_action` 分别记录 `kind=read/success` 与 `kind=write/denied` |
| 真实握手 | `initialize` → `notifications/initialized` → `tools/list` → 鉴权探针全部通过，上游 4 工具、1273 个业务工具目录 |

## 约束不变

- 权限仍只有 `can_read` / `can_write` 两个开关，不按业务类别细分。
- 业务工具仍不逐个暴露给 AI，统一走 `help → search → action` 链路。
- 写入类工具永远要求 Write；Write 关闭时不触达上游。
