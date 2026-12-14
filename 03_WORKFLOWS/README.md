# 03_WORKFLOWS — 自动化工作流

**本阶段仅建立入口与数据结构，未开发具体业务流程。**

- 数据表：`workflow_definitions`、`workflow_runs`。
- 接口：`GET /api/workflows` 返回真实定义与运行数量。
- 前端：`#/workflows` 显示真实空状态。

`definitions/` 存放工作流定义（JSON/DSL），`engine/` 存放执行引擎（待实现）。

约束：不得擅自创建业务任务、定时触发器或产生外部 API 费用。
