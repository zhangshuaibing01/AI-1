# 安全策略

## 报告安全问题

如发现安全问题，请通过 GitHub Issue（不要公开敏感细节）或直接联系仓库所有者。

## 安全设计

| 领域 | 方案 |
| --- | --- |
| 管理员认证 | 密码登录，PBKDF2-HMAC-SHA256 加盐派生（20,000 次迭代） |
| 密码初始化 | 一次性 `/setup` 页面，受 `SETUP_TOKEN`（Workers Secret）保护，不生成密码文件 |
| 会话 | 32 字节随机令牌，HMAC + SHA-256 摘要落库，HttpOnly / Secure / SameSite=Lax，12 小时有效期 |
| 会话撤销 | 退出登录、改密（世代号 +1）、管理员手动注销 |
| 暴力破解 | D1 持久化限流：单 IP 15 分钟 5 次失败，全站 30 分钟 40 次失败 |
| CSRF | 会话级 CSRF Token + 自定义请求头 + 同源校验 |
| 第三方凭证 | AES-256-GCM，独立随机 nonce，密钥版本化，仅服务端解密 |
| 外部请求 | HTTPS + 域名白名单 + 禁止 IP/内网/重定向 + 8 秒超时 |
| 日志 | 统一脱敏（Bearer、Token、API Key、密码字段） |
| 数据最小化 | 仓库只保存代码、文档、迁移脚本，无生产数据 |

## 密钥清单（仅名称）

| 名称 | 用途 | 存放位置 |
| --- | --- | --- |
| `SETUP_TOKEN` | 初始化入口一次性令牌 | Cloudflare Workers Secrets |
| `ADMIN_PASSWORD`（可选） | 初始密码派生值兜底 | Cloudflare Workers Secrets |
| `CREDENTIAL_MASTER_KEY` | 第三方凭证加密主密钥（32 字节） | Cloudflare Workers Secrets |
| `SESSION_SECRET` | 会话摘要与 IP 哈希 pepper | Cloudflare Workers Secrets |

密钥值只能由账号管理员通过 Cloudflare Dashboard 或 `wrangler secret put` 直接写入，不得经过聊天、文件或日志。

## 已知限制

- Cloudflare Workers 免费计划单次请求 CPU 限制较严，PBKDF2 迭代次数取 20,000；配合强密码策略与持久化限流降低风险。详见 [07_DECISIONS](00_PROJECT/07_DECISIONS.md)。
