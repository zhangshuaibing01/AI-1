# scripts

| 脚本 | 用途 | 依赖 |
| --- | --- | --- |
| `deploy.sh` | 类型检查 → 单测 → 迁移 → 部署 → 健康检查 | Cloudflare 凭证 |
| `smoke-test.sh` | 线上验收（认证、CSRF、限流、会话） | `BASE_URL`、`ADMIN_PASSWORD` 环境变量 |

密码只通过环境变量传入，脚本不打印、不落盘。
