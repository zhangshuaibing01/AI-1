# 从这里开始

## 项目一句话

AI-1 是一个纯云端的 AI 自动化工作流管理平台，运行在 Cloudflare，资产托管在 GitHub。

## 阅读顺序

0. **全局开发规范**：[README](../README.md) → [AGENTS](../AGENTS.md)（含第九节自动化执行规范、第十节页面架构与数据契约永久规范）
1. **十二页页面架构及功能/数据契约**：[42 页面架构](42_P08-UI-001_PAGE_ARCHITECTURE.md) → [43 功能归属](43_P08-UI-001_FEATURE_OWNERSHIP.md) → [44 数据矩阵](44_P08-UI-001_DATA_MATRIX.md) → [45 产品上下文](45_P08-UI-001_PRODUCT_CONTEXT_SPEC.md) → [46 数据所有权](46_P08-UI-001_DATA_OWNERSHIP_SPEC.md) → [47 跨页闭环](47_P08-UI-001_CROSS_PAGE_CLOSURE.md) → [48 前端布局组件](48_P08-UI-001_FRONTEND_LAYOUT_COMPONENTS.md) → [49 验收标准](49_P08-UI-001_ACCEPTANCE_CRITERIA.md) → [50 实现矩阵](50_P08-UI-001_IMPLEMENTATION_MATRIX.md) → [`page-registry.json`](page-registry.json)
2. [README](../README.md) — 项目入口与目录导航
3. [AGENTS](../AGENTS.md) — AI 执行者强制规则
4. [纯云端政策](11_CLOUD_ONLY_POLICY.md)
5. [安全政策](12_SECURITY_POLICY.md)
6. [需求](02_REQUIREMENTS.md)
7. [架构](03_ARCHITECTURE.md)
8. [进度](05_PROGRESS.md)
9. [任务](06_TASKS.md)
10. [交接](09_HANDOVER.md)

## 当前状态（2026-12-16）

- 代码已提交 GitHub，CI 在云端运行。
- Cloudflare：Worker `ai-1`、D1 `ai-1-db`、域名 `ai-1.sorilo-uk.com`。
- 管理员已初始化，线上 0.8.0；`main` HEAD 与生产发布 Commit 分别记录（详见 05/09）。
- 十二页页面架构永久规范（42–50 与 `page-registry.json`）已建立；P08-UI-001 前端统一整改进行中，不得将设计定义或模拟测试视为生产验收。
- 业务工作流：未开发（本阶段不做）。

## 三条铁律

1. 云端优先，禁止使用个人电脑作为开发 / 运行环境。
2. 不产生任何密码或密钥原文文件。
3. 没有证据不得标记「通过」。


## V2 开发分支

[十二页需求与验收矩阵](29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。

**页面架构约束**：一级页面顺序/编号/名称/职责、功能区归属与数据来源未经用户明确授权不得更改；详见 42 号与 `AGENTS.md` 第十节。
