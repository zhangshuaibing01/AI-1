# 需求说明

状态标记：**已确认** / **待确认**

## 一、已确认需求

### 1. 运行形态
- 纯云端：Cloudflare 运行、GitHub 托管、GitHub Actions 构建测试。用户设备仅浏览器访问。

### 2. 访问控制
- 全站需管理员身份验证后方可访问管理页面与接口。
- 登录页包含项目名、标题、密码输入、显示/隐藏、错误提示、移动端适配。
- 不得设置默认密码或硬编码密码。

### 3. 密码与会话
- 带盐派生算法（PBKDF2-HMAC-SHA256）验证密码，不保存原文。
- 会话存云端、服务端可失效；Cookie 为 HttpOnly / Secure / SameSite。
- 会话有效期默认 12 小时；退出立即失效；改密后旧会话全部失效。
- 登录失败需持久化限流。

### 4. 管理后台
- 六个板块：系统总览、软件对接、自动化工作流、AI 模型与智能体、运行日志、系统设置。
- 中文、响应式、支持手机。

### 5. 软件对接
- 预设：领先 MCP、SIF、AI 模型、GitHub、Cloudflare、自定义。
- 支持配置、密钥录入（掩码）、测试、待启用、切换、停用、变更记录。
- 未实现适配器的模块必须显示「待适配」，不得伪造成已连接。

### 6. 密钥安全
- 系统主密钥与第三方凭证分离。
- 第三方凭证 AES-256-GCM 加密后入 D1，独立 nonce，密钥版本化。
- 不得返回明文、不得写入日志、不得使用 localStorage 存真实密钥。

### 7. 数据
- 表：integrations、integration_configs、integration_credentials、integration_checks、system_settings、audit_logs、sessions、auth_attempts、workflow_definitions、workflow_runs、agents、deployment_records。
- 版本化迁移脚本置于 `05_DATA/migrations/`。

### 8. 部署
- Worker `ai-1`、D1 `ai-1-db`、测试库 `ai-1-test-db`、自定义域 `ai-1.sorilo-uk.com`。
- 关闭 workers.dev 与预览地址。
- 不得影响 `1122.sorilo-uk.com` 及域名其他配置。

## 二、待确认需求

1. 领先 MCP 的服务地址、传输方式（HTTP/SSE/stdio 网关）、认证方式与工具清单 —— **待用户提供接口规范**。
2. SIF 的协议、地址、认证方式与业务字段 —— **待用户提供**。
3. AI 模型供应商（OpenAI / Anthropic / 其他）与默认模型、额度管理方式 —— **待用户确定**。
4. 是否需要多用户与角色权限。
5. 工作流引擎首期承载的业务场景（广告 / 选品 / 客服等）。
6. 日志保留周期与告警通知渠道。
7. 是否需要 Cloudflare Access 作为额外一层访问控制。
