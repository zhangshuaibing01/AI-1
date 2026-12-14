# schema — 表结构说明

| 表 | 用途 |
| --- | --- |
| `integrations` | 软件对接基础信息与当前状态 |
| `integration_configs` | 非敏感配置版本历史 |
| `integration_credentials` | 加密凭证（ciphertext/nonce/key_version/mask） |
| `integration_checks` | 连接检测记录 |
| `system_settings` | 非敏感系统设置（含密码校验值、会话世代） |
| `audit_logs` | 脱敏操作日志 |
| `sessions` | 登录会话 |
| `auth_attempts` | 登录 / 初始化限流记录 |
| `workflow_definitions` | 工作流定义（空） |
| `workflow_runs` | 工作流运行记录（空） |
| `agents` | 智能体（空） |
| `deployment_records` | 部署版本记录 |

迁移文件：`../migrations/0001_init.sql`、`../migrations/0002_seed_integrations.sql`。
