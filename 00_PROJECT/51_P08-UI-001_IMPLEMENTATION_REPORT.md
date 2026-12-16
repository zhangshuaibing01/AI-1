# 51 P08-UI-001 页面架构规范与第二批前端整改实施报告

> 时间：2026-12-16 ｜ 仓库：`zhangshuaibing01/AI-1` ｜ 分支：`feature/p08-ui-001`（堆叠于 `feature/p08-005-a`）→ PR #6 base `feature/p08-005-a`
> 边界：未合并 main、未部署生产、未应用生产迁移、未写入真实生产经营数据、未改动 Cloudflare Secrets、未触碰 AI-2 或 LINXING 仓库。

## 1. 仓库与 PR 状态（执行前核实）

| 对象 | 状态 |
| --- | --- |
| `main` HEAD | `350451d6b32995df3dc5764e48a9dafd91fa9f78`（未改动） |
| PR #5 `feature/p08-005-a` → `main` | open / mergeable clean；head `85a34a60f2d97d044649100a5a06ffc0d48b0d02`；未合并 |
| PR #6 `feature/p08-ui-001` → `feature/p08-005-a` | open / mergeable clean；首批 head `a5decfb0019de657106725ea168c531a646ec1c3`；未合并；本轮在其后追加提交，未重复创建 PR |
| CI 触发检查 | 首批 UI 提交无 check-run：原 `.github/workflows/ci.yml` 仅 `push/pull_request` `branches: [main]`。本轮已扩展为 `[main, "feature/**"]`，开发分支间 PR 会执行同一套 verify，且无部署步骤、权限仍为 `contents: read` |
| PR #5 描述 | 原描述仍写“第 02/11/12 页 UI 联动（本轮无 public/ 改动）”等过时内容，已同步更新为实际模型配置页/模型对话面板/测试结果/未完成事项（以 GitHub 实际编辑结果为准） |

## 2. 本轮实际修改/新增文件

| 类别 | 文件 |
| --- | --- |
| 统一工作台外壳 | `public/page-shell.js`、`public/page-shell.css`（新增）：12 页统一左侧 12 项导航、顶部 `context-bar`、主体区、移动端折叠菜单、系统管理入口、统一详情抽屉 DOM/API |
| 共享产品目录 | `public/product-catalog.js`（新增）：02–08 共用；店铺/站点/搜索/标签/父子展开/独立/待识别/高亮/加载/空/权限/错误状态；读取 `/api/products/overview`、`/api/products`、`/api/products/:id/children` |
| 页面专属工作区 | `public/page-workspaces.js`（新增）：02–08 专属标题、商品身份条、固定分区、真实数据卡片与 `not_connected` 缺口状态；复用现有 `/api/operations/product/:id`；`page-workspaces` 引用 `data-status.js` |
| 产品上下文接入 | `public/product-context.js`（首批已建）实际接入 02–08；支持目录选择、跨页保持、URL 深链校验、刷新/切店/改授权重新校验并清旧上下文 |
| 01 工作台汇总 | `public/overview-workbench.js`（重写）：待人工处理 `/api/intel/overview`；今日待执行 `/api/intel/tasks` 按北京时间今日 `next_run_at` 且未完成过滤；AI 执行中 `/api/intel/task-runs` 今日 `running`；今日已完成今日 `completed/success/partial`；经营异常今日 `warning/critical/risk`；重点任务/AI 动态列表；重点运营产品明确 `not_connected` |
| 页面外壳接入 | `public/model-config.html` 直接引入统一外壳；其余页面 HTML 保持首批版本，由 `public/workspace.js` 改为统一外壳引导脚本按序加载 `page-shell.css/js`、`product-catalog.js`、`page-workspaces.js`（旧导航代码彻底移除，不再出现双导航）；`model-config.html` 单独引入且由 `src/index.ts` 增加受保护路由 |
| 页面联动修复 | `public/products.js`：由 shell 授权范围驱动店铺，移除默认选第一店铺，监听 `ai1:scope-changed`，切店清空旧列表/子体请求；`public/products.js` 仍保留旧产品资料库表/标签功能；`page-shell.js` 对 `/calendar?id=` 自动规范化为 `product_id` 兼容旧 `calendar.js`；`app.js` 保持首批远端版本并通过隐藏兼容占位节点适配旧脚本 |
| 静态资源与路由 | `src/index.ts`：新增静态资源白名单与 `/model-config` 受保护路由映射，模型配置页归位第 12 页；不改变服务端 API 权限校验 |
| CI | `.github/workflows/ci.yml`：增加 `feature/**` 触发；安装 Chromium 并解析 `CHROME_BIN` 后运行全部测试；上传隔离 mock 截图 artifact；无生产部署 |
| 测试 | 新增 `tests/unit/ui-shell-browser.test.js`（5 个浏览器 mock 验收用例）；更新 `tests/unit/business-ui.test.js` 适配统一外壳与无默认店铺选择；既有 18+ 单测文件保持通过 |
| 文档 | 更新 `00_PROJECT/48_P08-UI-001_FRONTEND_LAYOUT_COMPONENTS.md`、`50_P08-UI-001_IMPLEMENTATION_MATRIX.md`、`51_P08-UI-001_IMPLEMENTATION_REPORT.md`（本文件） |

## 3. 十二页整改前后差异

| 页 | 整改前（首批） | 整改后（第二批） | 仍未完成 / 明确缺口 |
| --- | --- | --- | --- |
| 01 运营工作台 | 固定四区仅 1 区真实计数，其余未接入；旧技术总览为主 | 统一外壳；读取 plans/tasks/task-runs/findings 真实接口；八区结构、正确统计口径、计划/任务/动态列表明示来源；系统管理概览保留在下方 | 重点运营产品汇总接口 `/api/workspace/summary` 未实现；无生产验收 |
| 02 产品运营中心 | `/products` 独立壳 + 旧产品表；无共享上下文 | 统一外壳 + 共享产品目录 + 商品身份条 + 专属工作区（档案/阶段目标/经营数据/AI 判断/关联待办/进程分区）；保留产品资料库表/标签功能 | 阶段目标实体、AI 真实判断、按产品待办汇总未接入（显示 `not_connected`） |
| 03 运营节奏与计划 | `/calendar` 独立壳；无产品上下文 | 统一外壳 + 共享目录 + 专属工作区 + 日历/价格计划；支持 URL `id` 恢复上下文 | 年视图统一周期模型、目标/运行方案、计划版本联动、近期执行安排接口未齐 |
| 04 市场与竞品 | `/products?view=competitors` 列表入口 + 旧详情 tab | 统一外壳 + 共享目录 + 专属工作区展示关联竞品计数/名称；可开商品详情抽屉 | 市场概况/趋势/预警数据源、AI 市场判断未接入；有限竞品不冒充全市场 |
| 05 关键词与广告 | `/products?view=ads` 入口 + 旧详情 tab | 统一外壳 + 共享目录 + 专属工作区；明确店铺级广告限制与待优化缺口 | 广告/关键词/搜索词/推广计划真实页面工作区与 ASIN 级广告未接入 |
| 06 价格与利润 | `/products?view=profit` 入口 + 旧详情 tab | 统一外壳 + 共享目录 + 专属工作区（售价快照/价格计划计数/利润缺口） | 完整成本结构、贡献利润/情景测算结果页、汇率与风险预警仍依赖旧详情/未接入 |
| 07 库存与货件 | `/products?view=inventory` 入口 + 旧详情 tab | 统一外壳 + 共享目录 + 专属工作区（可售/日均销量/可售天数/货件库龄缺口） | 补货方案、货件跟踪、库龄/仓储成本真实数据源未接入 |
| 08 运营记录 | `/products?view=logs` 入口 + 旧详情 tab | 统一外壳 + 共享目录 + 专属工作区展示最近运营记录计数/摘要 | 完整时间轴、效果复盘、经验候选流程未实现 |
| 09 任务与巡检 | `/intel#tasks` 独立壳 | 统一外壳 + 二级功能区（6 项）+ 既有任务/巡检业务区域 | AI 处理策略/异常处理独立流程与通知未落地 |
| 10 运营知识库 | `/intel#knowledge` 独立壳 | 统一外壳 + 二级功能区（5 项）+ 既有知识库业务区域 | AI 知识整理、独立审核流/调用记录未实现；生产知识库为空 |
| 11 AI 智能中心 | `/intel#assistant` 独立壳 + 内置模型助手面板 | 统一外壳 + 二级功能区（6 项）；内置模型对话位于第 11 页 | 真实模型调用需供应商/Key/预算授权；跨页调用策略未实现 |
| 12 软件对接中心 | `/#/integrations` + 独立 `/model-config.html` | 统一外壳 + 二级功能区（6 项）；模型配置/密钥/连接测试通过 `/model-config.html` 纳入第 12 页外壳并保持受保护路由 | 客户/店铺授权绑定写 API/UI、字段映射 CRUD、真实领星/模型连接未完成 |

## 4. 公共组件与集成验证

- **统一外壳**：`window.AI1PageShell` 固定 12 页导航、页面检测（含 `/product?view=`、`/intel#`、`/#/integrations`、`/model-config`）、`ai1:shell-ready` / `ai1:stores-loaded` / `ai1:scope-changed` / `ai1:product-context` / `ai1:context-cleared` 事件链。
- **顶部 context-bar**：数据来自 `/api/products/overview` 与 `/api/models/identity/audit`；客户取授权映射，店铺/站点来自真实列表；未选择/未映射显示「未选择/未授权」；不默认选择未确认授权主体；切换店铺清除 `ai1.scope`/`ai1.productContext` 与 URL 产品参数。
- **公共产品目录**：02–08 共用；支持折叠、店铺/站点/标签筛选、ASIN/SKU/MSKU/品名搜索、父子展开、独立/待识别 badge、高亮、加载/空/权限/错误状态；跨店校验拒绝身份不一致返回。
- **统一详情抽屉**：`openDrawer/closeDrawer` 统一遮罩、ESC/遮罩关闭、打开聚焦关闭按钮、关闭恢复原焦点；商品详情已实际接入（`#ps-open-product-drawer`）。
- **数据状态**：`data-status.js` 被 `page-workspaces.js` 实际引入；02–08 未接入指标使用 `not_connected` 等状态而非 0；01 工作台卡片带 `data-status` 属性与真实缺口说明。
- **模型归位**：第 11 页保留规则助手 + 内置模型对话（`#model-assistant`）；模型 API 地址/模型配置/密钥/连接测试保留在第 12 页 `/model-config.html` 且纳入统一外壳；外部 AI 账号/MCP 权限仍在 `/ai`。

## 5. 验证结果（云主机隔离环境）

环境：Linux 云主机，Node v22.23.4，npm 10.9.9，Chromium 146.0.7680.31（`/usr/local/bin/chromium`，Playwright-core 1.56.1）。

| 项目 | 结果 |
| --- | --- |
| `npm ci` | 通过（依赖安装完成） |
| `npm run typecheck` | 通过（0 错误） |
| `npm test` | 23 个测试文件全部通过；196 个用例全部通过、0 skipped（含 `CHROME_BIN` 下真实 Chromium 浏览器测试） |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npm run build` | 通过：`wrangler deploy --dry-run` 读取 30 个静态文件，485.48 KiB / gzip 111.14 KiB |
| 浏览器测试（隔离 mock） | `tests/unit/ui-shell-browser.test.js` 5/5 通过；12 页 × 6 视口（1920×1080、1440×900、1280×800、768×1024、390×844、360×800）导航唯一/高亮/context-bar/无横向溢出/无控制台错误；02–08 共用目录、商品跨页保持、切店清空；抽屉焦点与 ESC；手机端菜单；01 统计口径；11/12 归位 |
| 截图 | 本地生成 `test-results/ui-screenshots/page-{01..12}-{1440,390}.png` 共 24 张（隔离 mock 测试数据，无生产经营数据/密钥）；CI 通过 artifact 上传，未提交真实敏感截图 |
| 既有业务回归 | `business-ui.test.js` 2 项通过；`studio.test.js` 12 项通过；其余既有单测全通过 |

**未执行/未达到**：真实领星连接数据验证、真实模型最小调用、生产环境浏览器验收、生产部署/迁移、main 合并。以上均需单独授权或外部配置，不能以 mock 测试替代。

## 6. 合并且生产发布准备

1. **合并顺序**：先审阅并合并 PR #5（`feature/p08-005-a` → `main`，范围：P08-005-A 模型网关/预算/第 12 页模型配置/第 11 页模型助手）；再处理 PR #6（`feature/p08-ui-001` → `feature/p08-005-a`，范围：42–51 规范、注册表、统一前端外壳/目录/上下文/工作区/CI/测试/文档）。合并 PR #6 后如需进入 main，应将 base 调整为 main 或按团队流程合并；本轮未执行任何合并。
2. **生产发布前置**：需单独授权合并 main、Cloudflare 部署与 D1 迁移；发布前补齐真实模型供应商非敏感配置与费用授权、真实领星连接验收、生产只读验证与浏览器检查。
3. **未完成事项**：01 重点产品汇总服务；02–08 多页真实业务数据接口（市场/广告/成本/货件库龄/复盘等）；09–12 剩余二级功能；统一详情抽屉向竞品/报告/计划/任务/审批/配置表单逐项接入；真实数据 `V` 与生产 `P` 验收。
