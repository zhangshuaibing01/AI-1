# 08_TESTS — 测试

| 目录 | 内容 | 状态 |
| --- | --- | --- |
| `unit/` | 加密、SSRF、状态机（对应 `../tests/unit/`） | 已实现 32 项 |
| `integration/` | 线上接口联调（脚本见 `../09_DEPLOYMENT/scripts/smoke-test.sh`） | 脚本已备 |
| `security/` | 认证绕过、CSRF、限流、密钥泄露 | 部分实现 |
| `e2e/` | 浏览器端流程 | 待建设 |

运行：

```bash
npm run typecheck
npm test
```
