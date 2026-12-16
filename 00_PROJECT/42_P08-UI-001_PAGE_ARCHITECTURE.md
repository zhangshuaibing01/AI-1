# 42 十二页页面架构与位置规范（P08-UI-001）

> 状态：生效（2026-12-16）。适用：P08-UI-001、P08-005-A 及后续全部开发任务。
> 本规范只依据 AI-1 实际源码、迁移、API 与设计档案（`36_DESIGN_STUDIO.md`、`studio-archive/1–12`、`29/34/35/38/39/40`）编制；设计原型中的演示数据一律不得作为真实生产数据。

## 1. 唯一仓库与边界

- 唯一仓库：`zhangshuaibing01/AI-1`。禁止读取、分析或操作 AI-2。
- 未获单独授权：不合并 main、不部署生产、不执行生产迁移、不修改生产数据、不修改 Cloudflare Secrets、不发起未授权付费模型调用、不写外部亚马逊真实价格/广告/库存。
- 前端开发在云端环境完成；不得在用户个人电脑建立工作副本。

## 2. 全局工作台外壳（永久）

1. **最左侧**：固定 12 项一级业务导航，顺序、编号、名称永久固定，不得新增重复一级业务页面。
2. **顶部**：当前页面位置、客户、店铺、站点、用户及必要的全局业务上下文。
3. **左侧第二栏**：第 02 至 08 页共用可折叠产品目录；第 01、09、10、11、12 页以全局工作区为主，不固定显示产品目录，可按需选择产品。
4. **右侧主体**：当前页面专属业务工作区。
5. **右侧详情抽屉**：详情、分析报告、编辑、审批等辅助操作统一使用抽屉。
6. **管理入口**：系统设置、账号与安全、系统运行日志放在全局导航底部或统一管理入口，**不作为第 13 项业务一级页面**。

## 3. 固定十二页位置与访问入口

| 编号 | 名称 | 正式入口（canonical） | 兼容旧入口 | 布局类型 | 是否固定产品目录 |
| --- | --- | --- | --- | --- | --- |
| 01 | 运营工作台 | `/#/overview`（`/` 等价跳转） | `/`, `/index.html`, `/studio/1.html` | global_dashboard | 否 |
| 02 | 产品运营中心 | `/products`（详情 `/product?id=:id`） | `/products.html`, `/product.html`, `/studio/2.html` | product_workspace | 是 |
| 03 | 运营节奏与计划 | `/calendar` | `/calendar.html`, `/studio/3.html` | product_workspace | 是 |
| 04 | 市场与竞品 | `/products?view=competitors`（详情 `/product?id=:id&view=competitors`） | `/studio/4.html` | product_workspace | 是 |
| 05 | 关键词与广告 | `/products?view=ads`（详情 `/product?id=:id&view=ads`） | `/studio/5.html` | product_workspace | 是 |
| 06 | 价格与利润 | `/products?view=profit`（详情 `/product?id=:id&view=profit`） | `/studio/6.html` | product_workspace | 是 |
| 07 | 库存与货件 | `/products?view=inventory`（详情 `/product?id=:id&view=inventory`） | `/studio/7.html` | product_workspace | 是 |
| 08 | 运营记录 | `/products?view=logs`（详情 `/product?id=:id&view=logs`） | `/studio/8.html` | product_workspace | 是 |
| 09 | 任务与巡检 | `/intel#tasks`（兼容 `/intel#inspections`） | `/intel`, `/intel.html`, `/studio/9.html` | global_workspace | 否 |
| 10 | 运营知识库 | `/intel#knowledge` | `/studio/10.html` | global_workspace | 否 |
| 11 | AI 智能中心 | `/intel#assistant`（账号/权限子页 `/ai`） | `/ai`, `/ai.html`, `/studio/11.html` | global_workspace | 否 |
| 12 | 软件对接中心 | `/#/integrations`（详情 `/#/integrations/:key`，模型配置 `/model-config.html`） | `/#/integrations/ai-models`, `/studio/12.html` | global_workspace | 否 |

规则：

- 一级顺序、编号、名称与职责不得自行更改；新增能力必须归属到既有 12 页之一的固定功能区，不得另起一级业务页。
- 已有路由保持兼容：旧 `/studio/N.html` 统一由 Worker 302 到上表正式入口；`/studio/*.js` 返回 410（现有行为保留）。
- 正式入口的调整必须更新本规范、`00_PROJECT/page-registry.json`、`workspace.js` 与兼容跳转，并经测试验证。

## 4. 第 01、09、10、11、12 页的全局模式

- 不固定显示产品目录；需要产品上下文时通过统一产品选择器（见 45 号规范）选择，不得自行实现第二套产品选择控件。
- 第 11 页包含 AI 对话、AI 接入管理、AI 能力配置、调用策略、费用与预算、调用记录；**模型 API Key 配置统一在第 12 页，第 11 页不得重复建立 Key 配置系统**。
- 第 12 页统一管理领星、SIF、内置模型 API、其他外部软件连接、凭证、客户店铺授权、数据能力登记、连接路由、测试与诊断；**不恢复已关闭的五个对外领星代理入口**（`lingxing_help/search/action/approval_status`、`ai1_live_product`）。

## 5. 现有实现差距（本规范生效时的真实状态）

- 01 目前是系统总览 + D1 计数，不是四区工作台；02–08 当前以 `/products` 列表 + `/product` 详情 tab 实现，尚未形成独立全局工作区与统一产品目录组件；09/10/11 共用 `/intel` 标签页；12 使用 `/#/integrations`，模型配置新页 `/model-config.html` 已由 P08-005-A 提供但尚未纳入统一外壳。
- 上述差距按 50 号实现矩阵逐项整改；不得因页面存在、按钮存在而判定完成。

## 6. 强制读取顺序（后续 AI 接手）

1. 本规范（42）与 `AGENTS.md`（含第九节自动化执行规范）；
2. `43` 功能归属矩阵、`44` 数据矩阵、`45` 产品上下文、`46` 数据所有权、`47` 跨页闭环、`48` 前端布局组件、`49` 验收标准、`50` 逐项实现矩阵及 `page-registry.json`；
3. 当前任务、`05_PROGRESS.md`、`09_HANDOVER.md` 与相关业务源码。

未经明确授权不得改变一级页面位置、功能归属及数据来源。
