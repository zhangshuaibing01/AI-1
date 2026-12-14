# 项目进度

> 最后更新：2026-12-14（P01-001 V2.0）
>
> 当前提交：`a8c17962bfcc7e8278a17b5af95c5c54943256ac` ｜ 线上版本：`0.1.0` ｜ 部署记录：`deployment_records` 1 条

## 总体状态

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| A 历史检查 | 完成 | 已清理首版生成的密码文件；确认无 Worker / 域名残留，D1 为 AI-1 自有 |
| B GitHub 初始化 | 完成 | 目录、文档、规范已提交 |
| C 云端执行能力 | 完成 | GitHub Actions CI 已配置并在云端运行 |
| D 后台开发 | 完成 | 登录、后台六板块、加密与迁移代码；线上已部署 |
| E 云端测试 | 部分完成 | 单元测试 32 项通过（云端执行）；集成 / E2E 用例待补 |
| F Cloudflare 资源 | 完成 | Worker `ai-1`、D1 `ai-1-db`、`ai-1-test-db`、自定义域 |
| G 安全初始化 | 阻塞 | `SETUP_TOKEN` 未配置，`/api/setup/status` 返回 `token_configured=false` |
| H 正式部署 | 完成（拒绝访问态） | 代码已部署，未初始化前全站拒绝访问 |
| I 验收 | 进行中 | 见 [10_ACCEPTANCE](10_ACCEPTANCE.md) |

## 已完成功能

- 一次性密码初始化入口（无密码文件）
- 登录 / 退出 / 改密 / 会话管理 / 限流 / CSRF
- 系统总览（真实运行时与部署信息）
- 软件对接中心（6 模块、配置、凭证加密、检测、切换、回滚）
- 运行日志（脱敏、分类筛选）
- 系统设置（改密、会话、非敏感配置导出）
- CI：类型检查 + 32 项单测 + 审计 + 密钥扫描 + 构建（run 49263654124 通过）

## 线上验证（2026-12-14）

- `GET /api/health` → 200，`status=ok`，`database=ok`。
- `GET /` 未登录 → 302 `/login`；`GET /api/overview` 未登录 → 401。
- `/login`、`/setup` 页面 200；静态资源 200。
- HTTPS 证书校验通过（`ssl_verify_result=0`）。
- `workers.dev` 地址不可访问（已关闭）。

> 执行报告：[14_EXECUTION_REPORT](14_EXECUTION_REPORT.md)

## 未完成 / 阻塞

- **阻塞**：`SETUP_TOKEN` 未设置，管理员密码未初始化，后台不可登录。
- 领先 MCP / SIF / AI 模型适配器：缺接口规范。
- 集成测试与 E2E：未编写。
- 工作流引擎、智能体执行：未建设。
- 备份与告警：未建设。

## P02-001 领星 MCP 网页自主对接（2026-12-14）

- 新增 `src/mcp.ts`：Streamable HTTP 客户端，四步握手（initialize → initialized → tools/list → 鉴权探针），JSON/SSE 双解析，超时/重试/体积上限/重定向禁止，错误码归一化。
- 对接中心新增 `mcp` 适配器与五个后台接口；备份候选凭证、成功原子切换、失败保留候选并保持旧连接。
- 前端新增领星 MCP 专用面板：三字段 + 账号备注、保存并连接 / 重新检测 / 更换密钥 / 查看工具 / 停用启用、多账号「测试并切换」、阶段进度与中文诊断。
- 数据库：`0003_mcp_lingxing.sql`（模块正名、凭证扩展列、`integration_mcp_profiles`、`request_limits`）已在测试库与生产库执行。
- 真实验证：对 `openmcp.lingxing.com` 实测 initialize 200 / initialized 202 / tools/list 返回 4 个网关工具 / 错误密钥命中 `code=102` 判定认证失败。
- 待用户事项：在 AI-1 后台录入真实领星 MCP 密钥，完成场景一 / 二 / 五的最终真实连接验收。

## P03-001 AI 账号接入与统一 MCP 网关（2026-12-14）

- 新增 `POST /mcp` 远程 MCP 服务：initialize / initialized / ping / tools/list（游标分页）/ tools/call，Bearer 令牌鉴权。
- 新增 AI 账号中心：账号、令牌（仅存哈希、90 天、可撤销）、Read/Write 开关、状态机、调用审计。
- 新增工具注册表与分类：read / write / mixed / unknown，未确认行为不开放；`action` 判为 mixed。
- 新增管理 API 与独立页面 `/ai`；导航「AI 智能账号」。
- 本地实测：无权限 tools/list 为空；开 Read 返回 3 个只读工具；`lingxing_action` 无 Write 被拒；坏令牌 401；上游未连接返回 -32006；QPS 1/秒限流生效。
- 生产部署：Worker 版本 `d05403bd-7d36-4751-bb3e-205c7735bf7a`；`/mcp` 无令牌 401；领星 MCP 仍为 connected。
- 待用户：豆包自定义连接器绑定 AI-1 令牌并完成真实数据查询。

## P04-001 产品资料库（2026-12-14）

| 项 | 状态 |
| --- | --- |
| 产品资料库页面 `/products` | 完成 |
| D1 迁移 0006（5 张表 + 5 个预设标签） | 完成（local/test/prod） |
| 领星 MCP 店铺与 Listing 读取 | 完成（28 店铺） |
| 产品全量同步 | 完成（1757 条：223 父 / 1063 子 / 548 独立 / 146 待识别） |
| 父子展开、搜索、标签筛选 | 完成 |
| 标签 CRUD 与父子独立打标 | 完成 |
| 生产部署 | 完成（Worker `d106a537-b034-41eb-8605-4eb241d17c74`） |
| 自动化测试 | 80 项通过 |
| GitHub 入库与文档 | 完成 |

产品库只展示 `SKU / ASIN / FNSKU` + 标签；同步只读，父体 FNSKU 无非空值；标签存 D1，重复同步不丢失。
