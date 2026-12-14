# 云端运维

本项目**只允许云端操作**。以下步骤均在 Cloudflare / GitHub 完成。

## 1. 设置初始化令牌（必须由账号管理员本人操作）

Cloudflare Dashboard → Workers & Pages → `ai-1` → Settings → Variables and Secrets → Add：

- 名称：`SETUP_TOKEN`
- 类型：Secret（加密）
- 值：≥16 位随机字符串（自行生成，不要在聊天中传输）

保存后打开 `https://ai-1.sorilo-uk.com/setup` 完成密码初始化。入口只能使用一次。

## 2. 设置/轮换其他 Secrets

`CREDENTIAL_MASTER_KEY`（32 字节 base64）、`SESSION_SECRET`（32 字节 base64）。

可在 Dashboard 添加，或本地终端执行（值不会回显）：

```bash
npx wrangler secret put CREDENTIAL_MASTER_KEY
```

## 3. 数据库迁移

```bash
npx wrangler d1 migrations apply ai-1-test-db --remote
npx wrangler d1 migrations apply ai-1-db --remote
```

## 4. 部署

```bash
npx wrangler deploy
```

或在 GitHub Actions 手动触发 `deploy.yml`（需配置 Secrets）。

## 5. 查看实时日志

```bash
npx wrangler tail ai-1
```

## 6. 域名与访问

- 自定义域：`ai-1.sorilo-uk.com`（Workers Custom Domain）。
- `workers_dev` 与 `preview_urls` 已关闭。
- 不要修改 `sorilo-uk.com` 的通用 SSL / 安全策略。

## 7. 禁止事项

- 不要在用户电脑安装 wrangler 或克隆仓库。
- 不要把 Secret 值粘贴到聊天、Issue、日志。
- 不要改动 `1122.sorilo-uk.com` 相关资源。
