# logging

日志写入 `audit_logs`，分类：

| 分类 | 内容 |
| --- | --- |
| `auth` | 登录成功/失败、限流、改密、初始化 |
| `check` | 对接检测（状态、HTTP、耗时、错误码） |
| `config` | 配置变更、凭证创建/启用/回滚/删除 |
| `operation` | 会话注销、配置导出 |
| `workflow` | 工作流运行（预留） |

脱敏规则见 `../../src/security.ts` 的 `redact()`。
