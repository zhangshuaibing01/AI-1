# AI 接手速查

## 5 分钟了解项目

1. `README.md` 看目录与状态。
2. `00_PROJECT/05_PROGRESS.md` 看进度与阻塞。
3. `00_PROJECT/06_TASKS.md` 看任务编号。
4. `src/index.ts` 看路由门禁，`src/api.ts` 看接口。

## 关键约定

- 迁移只在 `05_DATA/migrations/`，先测试库后生产库。
- 状态机在 `src/integrations.ts`，不要手改数据库 `status`。
- 所有外部请求必须走 `runCheck`，遵守白名单。
- 任何新接口默认需要 `requireAuth` + CSRF。

## 禁止

- 在用户设备执行命令。
- 创建密码/密钥文件。
- 修改 1122 相关资源。

## 提交前自检

```bash
npm run typecheck && npm test
```
