# 从这里开始

## 项目一句话

AI-1 是一个纯云端的 AI 自动化工作流管理平台，运行在 Cloudflare，资产托管在 GitHub。

## 阅读顺序

1. [README](../README.md) — 项目入口与目录导航
2. [AGENTS](../AGENTS.md) — AI 执行者强制规则
3. [纯云端政策](11_CLOUD_ONLY_POLICY.md)
4. [安全政策](12_SECURITY_POLICY.md)
5. [需求](02_REQUIREMENTS.md)
6. [架构](03_ARCHITECTURE.md)
7. [进度](05_PROGRESS.md)
8. [任务](06_TASKS.md)
9. [交接](09_HANDOVER.md)

## 当前状态（2026-12-14）

- 代码已提交 GitHub，CI 在云端运行。
- Cloudflare：Worker `ai-1`、D1 `ai-1-db`、域名 `ai-1.sorilo-uk.com`。
- 管理员密码：**待用户在 Cloudflare 设置 `SETUP_TOKEN` 后通过 `/setup` 初始化**；在此之前全站拒绝访问。
- 业务工作流：未开发（本阶段不做）。

## 三条铁律

1. 云端优先，禁止使用个人电脑作为开发 / 运行环境。
2. 不产生任何密码或密钥原文文件。
3. 没有证据不得标记「通过」。


## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。
