# 51 P08-UI-001 页面架构永久规范建设与首批前端整改实施报告

> 时间：2026-12-16 ｜ 仓库：`zhangshuaibing01/AI-1` ｜ 分支：`feature/p08-ui-001`（基于 `feature/p08-005-a` @ `85a34a6`）→ PR base `feature/p08-005-a`
> 边界：未合并 main、未部署生产、未应用生产迁移、未写真实经营数据、未改动 AI-2 或 LINXING 仓库。

## 1. 本分支实际修改/新增文件

| 类别 | 文件 |
| --- | --- |
| 永久规范 | `00_PROJECT/42_P08-UI-001_PAGE_ARCHITECTURE.md`、`43_P08-UI-001_FEATURE_OWNERSHIP.md`、`44_P08-UI-001_DATA_MATRIX.md`、`45_P08-UI-001_PRODUCT_CONTEXT_SPEC.md`、`46_P08-UI-001_DATA_OWNERSHIP_SPEC.md`、`47_P08-UI-001_CROSS_PAGE_CLOSURE.md`、`48_P08-UI-001_FRONTEND_LAYOUT_COMPONENTS.md`、`49_P08-UI-001_ACCEPTANCE_CRITERIA.md`、`50_P08-UI-001_IMPLEMENTATION_MATRIX.md` |
| 机器可读注册表 | `00_PROJECT/page-registry.json`（12 页，含 page_id / page_name / navigation_order / canonical_route / legacy_routes / layout_type / product_context_required / section_ids / feature_ids / required_data / data_sources / owned_entities / permissions / related_pages / acceptance_requirements） |
| 入口文档 | `README.md`、`AGENTS.md`（新增第十节永久规范与强制读取顺序）、`00_PROJECT/00_START_HERE.md`、`00_PROJECT/03_ARCHITECTURE.md`、`00_PROJECT/05_PROGRESS.md`、`00_PROJECT/09_HANDOVER.md`、`00_PROJECT/41_P08-005-A_IMPLEMENTATION.md`（修正第 8 节旧口径） |
| 前端公共库 | `public/data-status.js`（11 种统一数据状态、指标展示、跨币种求和保护）、`public/product-context.js`（统一产品上下文、作用域校验、唯一身份解析、02–08 详情路由构造） |
| 第 01 页整改 | `public/overview-workbench.js`（由 `public/index.html` 引入）：在既有系统总览上方注入运营工作台固定四区（待人工处理/今日待执行/AI 执行中/今日已完成）；待人工处理读取真实 `/api/intel/overview` 的 `plans_open`，其余三区明确显示「未接入」及原因；「重点运营产品」标注未接入，不以 0 或演示数据填充；不改动既有系统总览与日志功能 |
| 导航名称 | `public/workspace.js`：第 11 项显示名称对齐为「AI智能中心」 |
| 单元测试 | `tests/unit/data-status.test.js`（3）、`tests/unit/product-context.test.js`（4）、`tests/unit/page-registry.test.js`（4） |

## 2. 本地云端验证结果

环境：云主机 Linux，Node v22.23.4，npm 10.9.9。

| 项目 | 结果 |
| --- | --- |
| `npm ci` | 通过 |
| `npm run typecheck` | 通过（0 错误） |
| `npm test` | 21 passed / 1 skipped 文件；189 passed / 2 skipped 用例（跳过项为既有浏览器 UI 测试，缺 `CHROME_BIN`） |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npm run build`（wrangler deploy --dry-run） | 通过：读取 25 个静态文件，485.04 KiB / gzip 111.06 KiB |

本轮未执行：生产部署、生产迁移、生产验收、真实模型调用、真实领星连接测试、浏览器 UI 测试。

## 3. 十二页差异矩阵（截至本分支）

| 页 | 当前实际实现 | 符合规范情况 | 主要差异 / 未完成 |
| --- | --- | --- | --- |
| 01 运营工作台 | 固定四区（1 区真实计数 + 3 区未接入）+ 已接入概览 + 重点产品未接入 | 部分 | 缺四区完整后端汇总接口 `/api/workspace/summary`；缺重点产品/经营汇总；缺下钻明细 |
| 02 产品运营中心 | `/products` 列表 + `/product` 档案/业绩/利润/竞品 tab | 部分 | 未共用统一 `product-context.js` 组件；阶段实体/AI 判断/进程未落地；授权客户主体绑定管理 API/UI 未建 |
| 03 运营节奏与计划 | `/calendar` + 计划版本/确认/重算/依赖 | 部分 | 年视图与统一周期模型、运营目标实体、广告/库存计划、显式回滚、偏差对比未实现 |
| 04 市场与竞品 | `/products?view=competitors` + `/product?view=competitors` 竞品档案/快照/历史 | 部分 | 非独立全局页；无市场数据源、类目趋势、全市场预警；市场分析未接真实数据源 |
| 05 关键词与广告 | `/products?view=ads` + 详情广告 tab（店铺级广告、关键词/搜索词按需） | 部分 | 广告店铺级不能按 ASIN 隔离；`keyword_observations` 无数据源；TACOS/推广计划/搜索词明细页未实现 |
| 06 价格与利润 | `/products?view=profit` + 详情利润/价格计划/情景测算 | 部分 | 无汇率换算；退款等独立成本项未拆分；真实利润口径未完成验收；情景结果不落库 |
| 07 库存与货件 | `/products?view=inventory` + 详情 90 天情景、快照 | 部分 | 库龄返回 null 未真实验收；QA/仓储成本无工具；货件详情/补货计划审批未落地 |
| 08 运营记录 | `/products?view=logs` + 详情日志与修订历史 | 部分 | 复盘对象/观察期数据/经验候选流程未落地；非独立全局页 |
| 09 任务与巡检 | `/intel#tasks`（任务/巡检/发现/来源/助手确认） | 部分 | 缺优先级/负责人/重试/通知/完整异常处理/独立尝试表；生产任务 0 行 |
| 10 运营知识库 | `/intel#knowledge`（文档/规则/检索/版本/发布） | 部分 | 生产知识库为空；AI 知识整理、审核工作流、独立调用记录未实现 |
| 11 AI智能中心 | `/intel#assistant` 规则助手 + 内置模型独立面板 + 账号/令牌/权限页 | 部分 | 真实模型调用未验证（缺供应商配置/费用授权）；专项模型分配/调用策略/跨页策略未实现 |
| 12 软件对接中心 | `/#/integrations` 连接/凭证/检测 + `/model-config.html` 模型配置中心 | 部分 | 客户/店铺授权管理 API/UI 未实现；完整字段映射 CRUD 未实现；真实领星/模型连接未验收 |

状态口径：**12 页均未达到「生产已验收」**；无页面在本轮被标记为已完成验收。详细逐项状态见 `50_P08-UI-001_IMPLEMENTATION_MATRIX.md`。

## 4. 未完成事项（后续批次）

1. 统一 `product-context.js` 接入 02–08 前端页面（当前仅建立公共库与单测，尚未替换各页各自状态）。
2. 公共 `page-shell` / `product-catalog` / `drawer` 组件抽取与 02–08 共用。
3. 01 页四区完整后端汇总接口 `/api/workspace/summary` 与重点产品接口（需新开发后端与测试）。
4. 03 目标/周期/广告库存计划/偏差对比，04 市场数据源，05 TACOS/推广计划/搜索词页，06 汇率/完整成本，07 库龄/QA/货件，08 复盘/经验候选，09 策略与通知，10 审核/调用记录，11 调用策略，12 客户店铺授权管理 API/UI。
5. 浏览器 UI 回归（需 `CHROME_BIN`）、真实领星连接验收、真实模型最小调用（需单独授权与配置）。
6. 既有 P08-005-A：A05 真实数据标准化、A06 只读业务工具、A07 分析/草案生成仍待后续。
