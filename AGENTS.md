# AI 执行者规则

所有参与 AI-1 项目的 AI 执行者必须遵守本文件。违反任一规则的操作视为无效。

## 一、开始前必读

1. 阅读 [README.md](README.md) 与本文件。
2. 阅读 [00_PROJECT/00_START_HERE.md](00_PROJECT/00_START_HERE.md)。
3. 阅读 [00_PROJECT/11_CLOUD_ONLY_POLICY.md](00_PROJECT/11_CLOUD_ONLY_POLICY.md) 与 [12_SECURITY_POLICY.md](00_PROJECT/12_SECURITY_POLICY.md)。
4. 阅读需求、架构、进度、任务与交接文档。
5. 不得依赖聊天历史作为上下文来源。

## 二、执行环境

1. 只允许在云端执行：GitHub、GitHub Actions、Cloudflare Dashboard / API、已确认的云端临时执行环境。
2. 禁止在用户个人电脑创建项目目录、安装开发依赖、构建、测试、迁移或部署。
3. 禁止把源码、数据库、日志下载到用户设备。
4. 无法确认环境归属时停止操作，改用明确的云端替代方案。

## 三、禁止事项

1. 禁止创建任何包含真实管理员密码原文的文件。
2. 禁止创建包含真实密钥的 `.env`、`.dev.vars`、`secrets.json`、`password.txt` 等持久化文件。
3. 禁止将真实密码、密钥、Token 写入代码、日志、聊天记录或公开仓库。
4. 禁止把未完成或模拟的功能描述为已完成。
5. 禁止修改与 AI-1 无关的项目，禁止触碰 `1122.sorilo-uk.com` 及其资源。
6. 禁止未经授权改变总体架构或删除已有功能。
7. 禁止在未验证的情况下对生产数据库执行破坏性迁移。
8. 禁止使用高权限账户级 Token 作为应用常规运行凭证。

## 四、交付要求

1. 完成任务后更新：`05_PROGRESS.md`、`06_TASKS.md`、`09_HANDOVER.md`、`10_ACCEPTANCE.md`、`CHANGELOG.md`；资源变化时更新 `13_RESOURCE_REGISTRY.md`；有新决策时更新 `07_DECISIONS.md`。
2. 必须提供：Commit SHA、修改文件清单、测试结果。
3. 遇到阻塞必须明确说明阻塞项与影响范围，不得虚报完成。
4. 所有结论必须有可验证证据（Actions 运行记录、HTTP 响应、数据库查询结果）。

## 五、安全红线

1. 管理员密码一经设置，禁止以任何形式回显、导出或记录。
2. 第三方凭证只在服务端内存中解密，禁止返回前端。
3. 新增外部请求必须走受审核的适配器，并遵守 SSRF 白名单。
4. 任何认证绕过、默认密码、临时关闭认证的做法一律禁止。
