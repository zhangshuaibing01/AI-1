# migrations

D1 迁移脚本，按文件名顺序执行。

- `0001_init.sql`：12 张核心表。
- `0002_seed_integrations.sql`：6 个对接模块初始登记。

命令：

```bash
npx wrangler d1 migrations apply ai-1-test-db --remote   # 先测试库
npx wrangler d1 migrations apply ai-1-db --remote        # 再生产
```
