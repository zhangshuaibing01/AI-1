# 系统架构

## 总览

```
浏览器（用户设备，仅访问）
        │ HTTPS
        ▼
Cloudflare 边缘
  ├─ Worker: ai-1  ── 认证门禁 / 管理 API / 静态资源
  ├─ D1: ai-1-db   ── 业务数据 / 会话 / 日志 / 加密凭证
  └─ Workers Secrets ── SETUP_TOKEN / CREDENTIAL_MASTER_KEY / SESSION_SECRET
        │
        ▼
外部服务（受白名单约束）：GitHub API、Cloudflare API、后续 MCP / SIF / 模型
```

## 技术选型

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 运行时 | Cloudflare Workers（TypeScript） | 无服务器、全球边缘、免费额度可起步 |
| 数据 | Cloudflare D1（SQLite） | 与 Worker 原生绑定，支持版本化迁移 |
| 前端 | 原生 HTML/CSS/JS 静态资源 | 无构建步骤，降低维护成本，由 Worker 做页面级门禁 |
| 密钥 | Workers Secrets + AES-256-GCM | 系统密钥与业务凭证分离 |
| CI | GitHub Actions | 云端类型检查、单测、审计、构建验证 |

## 请求路径

1. `/api/*` → `handleApi`（先做会话与 CSRF 校验）。
2. `/login`、`/setup`、静态资源 → 公开。
3. 其他页面 → 校验会话，未登录 302 至 `/login`；已登录由 `ASSETS` 返回。

## 认证流程

```
POST /api/auth/login
  → 限流检查(D1 auth_attempts)
  → PBKDF2 校验
  → 生成 32B 会话令牌 → HMAC+SHA256 落库 sessions
  → Set-Cookie: ai1_sid (HttpOnly/Secure/SameSite=Lax, 12h)
  → 返回 csrf_token（仅存于前端内存）
```

## 凭证生命周期

```
录入(加密) → pending → 检测通过 → verified → 启用 → active（旧 active → retired）
                                   └ 检测失败 → failed
启用后复检失败 → 自动回滚到上一 active
```

## 数据分层

- 明文非敏感配置：`integrations`、`integration_configs`、`system_settings`。
- 加密凭证：`integration_credentials`（ciphertext + nonce + key_version + mask）。
- 运行记录：`integration_checks`、`audit_logs`、`deployment_records`。
- 安全记录：`sessions`、`auth_attempts`。
