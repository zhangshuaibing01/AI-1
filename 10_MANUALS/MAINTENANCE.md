# 维护手册

## 修改管理员密码

登录后台 → 系统设置 → 修改管理员密码。
成功后所有会话失效（`session_epoch` +1），需重新登录。

## 重置管理员密码（忘记密码）

由 Cloudflare 账号管理员操作：

1. 在 D1 控制台执行：

```sql
DELETE FROM system_settings WHERE key = 'admin_password_hash';
DELETE FROM sessions;
UPDATE system_settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'session_epoch';
```

2. 在 Workers 设置中确认 `SETUP_TOKEN` 仍有效。
3. 打开 `/setup` 重新设置密码。

注意：此操作会使所有会话失效，但**不会**删除第三方凭证。

## 轮换加密主密钥

当前**未实现**密钥版本迁移工具。更换 `CREDENTIAL_MASTER_KEY` 会导致既有凭证无法解密，必须重新录入。

## 查看日志

后台 → 运行日志；或 D1 查询 `audit_logs`（注意脱敏）。

## 依赖升级

```bash
npm outdated
npm update
npm run typecheck && npm test
```
