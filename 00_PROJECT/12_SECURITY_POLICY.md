# 安全政策（永久）

## 1. 身份与访问

- 单管理员密码登录，无默认密码，无硬编码密码。
- 密码以 PBKDF2-HMAC-SHA256（加盐）派生值存储。
- 一次性初始化入口 `/setup`，受 `SETUP_TOKEN` 保护，仅可执行一次。
- 所有管理 API 服务端校验会话；写操作额外校验 CSRF 与来源。

## 2. 会话

- 32 字节随机令牌，HMAC + SHA-256 摘要落库。
- Cookie：HttpOnly / Secure / SameSite=Lax / Path=/。
- 12 小时有效，滑动续期但不超过创建后 24 小时。
- 退出、改密、手动注销立即失效。

## 3. 限流

- 单 IP 15 分钟 5 次失败锁定。
- 全站 30 分钟 40 次失败锁定。
- 记录持久化在 D1 `auth_attempts`。

## 4. 凭证

- 系统主密钥（`CREDENTIAL_MASTER_KEY`）仅在 Workers Secrets。
- 第三方凭证 AES-256-GCM，独立 nonce，记录 `key_version`。
- 解密只发生在服务端内存，前端仅见掩码。
- 切换前必须检测通过；切换后复检失败自动回滚。

## 5. 外部请求

- 仅 HTTPS；域名白名单；禁止 IP、内网、`localhost`。
- 禁止自动跟随重定向；8 秒超时；错误信息脱敏。
- 更换域名后不得沿用旧凭证。

## 6. 日志

- 分级：auth / check / config / operation / workflow。
- 统一脱敏：Bearer、Basic、api_key、token、secret、password、ghp_、sk-。
- 禁止记录完整认证头与含敏感数据的响应体。

## 7. 数据

- GitHub 不含生产数据。
- D1 不含明文凭证。
- 备份（后续）必须加密且与密钥分离存放。

## 8. 事件响应

1. 发现密钥可能泄露 → 立即在 Cloudflare 轮换对应 Secret。
2. 凭证泄露 → 在对接中心停用该凭证并删除。
3. 会话异常 → 改密（自动吊销全部会话）。
4. 记录事件到 `07_DECISIONS.md` 与 `CHANGELOG.md`（不含敏感值）。
