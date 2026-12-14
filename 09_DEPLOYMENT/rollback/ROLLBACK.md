# 回滚方案

## 代码回滚

1. 在 GitHub 找到上一个可用提交 SHA。
2. 使用该提交重新部署：

```bash
git checkout <SHA>          # 在云端执行环境或 Actions 中
npx wrangler deploy
```

3. 在 `deployment_records` 记录回滚版本。

## 数据库回滚

D1 迁移不支持自动回滚。策略：

1. 迁移前确认已在 `ai-1-test-db` 验证。
2. 破坏性变更采用「新增列/新增表 + 数据迁移」而非直接删除。
3. 如需回退，编写反向 SQL 并先在测试库执行。

## 紧急停用

若怀疑凭证泄露：

1. Cloudflare Dashboard 轮换 `CREDENTIAL_MASTER_KEY` / `SESSION_SECRET`。
2. 在对接中心停用相关凭证。
3. 改密（自动吊销全部会话）。

## 已知未实现

- 定时数据库备份与一键恢复：**暂未建设**。
