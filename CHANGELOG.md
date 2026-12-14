# 变更记录

遵循 Keep a Changelog 格式，版本号为项目版本。

## [0.2.0] - 2026-12-14

### 新增

- 领星 MCP 真实连接能力：`src/mcp.ts`（Streamable HTTP / JSON-RPC / SSE / 会话 / 四步握手 / 中文错误归一化）。
- 后台三字段「保存并连接」、多账号凭证、「查看工具」、停用启用与阶段进度诊断。
- D1 表 `integration_mcp_profiles`、`request_limits`；凭证表新增 `header_name / account_note / base_url`。
- 跨实例共享限流（60 次/分、1 次/秒）。

### 变更

- 「领先 MCP」正名为「领星 MCP」，模块 key 无损迁移为 `lingxing-mcp`（ID `int-leading-mcp` 保留）。
- 对接模块新增 `mcp` 适配器；白名单新增 `openmcp.lingxing.com`。
- 永久规范：AI-1 为统一软件对接管理中心，Cloudflare 仅运行环境。

### 修复

- 修复 MCP 连接失败后界面不刷新、状态停留在「检测中」的问题；失败时保留候选凭证并回落原状态。

## [0.1.0] - 2026-12-14

### 新增

- 项目仓库结构、项目管理文档体系与纯云端 / 安全永久规范。
- Cloudflare Worker `ai-1`：路由、静态资源门禁、管理 API。
- D1 `ai-1-db`：12 张核心表的版本化迁移。
- 管理员密码一次性安全初始化（`/setup` + `SETUP_TOKEN`）。
- 登录、会话、退出、改密与会话世代撤销。
- 登录限流（D1 持久化）、CSRF、同源校验、安全响应头。
- 第三方凭证 AES-256-GCM 加密存储、掩码展示、待启用 / 测试 / 切换 / 回滚。
- 管理后台六个板块（系统总览、软件对接、自动化工作流、AI 模型与智能体、运行日志、系统设置），响应式布局。
- GitHub Actions CI：类型检查、单元测试（32 项）、依赖审计、密钥扫描、构建验证。

### 变更

- 状态模型新增「待适配」，区分「未实现适配器」与「已实现未验证」。
- 迁移脚本目录调整为 `05_DATA/migrations/`。

### 修复

- 静态资源 `html_handling: none`，解决 `/login`、`/setup` 的 307 重定向循环。

### 安全

- 移除首版执行中生成的管理员密码文件，改用一次性初始化流程。
- 明确禁止在仓库与任何执行环境保存密码原文。
## [0.3.0] - 2026-12-14

### 新增

- 对外 MCP 网关 `POST /mcp`：initialize、tools/list（分页）、tools/call、Bearer 令牌鉴权、限流与审计。
- AI 智能账号中心：账号、令牌（哈希存储、90 天、可撤销）、Read/Write 权限、状态管理、调用日志。
- 工具注册表与自动分类（read/write/mixed/unknown），对外命名 `lingxing_*`。
- 独立管理页 `/ai` 与后台导航入口。

### 限制

- 豆包需用户在客户端完成一次性自定义连接器绑定。
- DeepSeek Harness 目前需本机/桌面端运行，纯云端接入受限。

## [0.4.0] - 2026-12-14

### 新增

- 多店铺产品资料库（P04-001）：`/products` 页面与 `/api/products/*` 接口。
- 领星 MCP 产品同步：店铺列表、Listing 分页拉取、父/子/独立/待识别分类、店铺级与全店级同步任务。
- D1 迁移 `0006_product_catalog.sql`：`product_stores`、`product_catalog`、`product_tags`、`product_tag_assignments`、`product_sync_jobs`，预置 5 个标签。
- 产品标签管理：增删改、颜色、父子独立、多对多、按店铺隔离、同步后保留。
- 产品搜索（SKU/ASIN/FNSKU）、标签筛选、父体展开/收起、分页加载、同步进度、移动端适配。

### 变更

- `src/gateway.ts` 的 `callUpstream` 导出，供产品同步复用上游读取能力（不改变鉴权与权限判定）。
- `src/index.ts` 增加 `/products` 页面路由与 `/products.js` 公开静态资源。

### 安全

- 产品同步只读，不调用领星写入工具；产品接口要求管理员会话与 CSRF/同源校验；产品业务数据不提交公开仓库。
