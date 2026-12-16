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

## 6. 合并与生产发布准备

1. **合并顺序**：先审阅并合并 PR #5（`feature/p08-005-a` → `main`，范围：P08-005-A 模型网关/预算/第 12 页模型配置/第 11 页模型助手）；再处理 PR #6（`feature/p08-ui-001` → `feature/p08-005-a`，范围：42–51 规范、注册表、统一前端外壳/目录/上下文/工作区/CI/测试/文档）。合并 PR #6 后如需进入 main，应将 base 调整为 main 或按团队流程合并；本轮未执行任何合并。
2. **生产发布前置**：需单独授权合并 main、Cloudflare 部署与 D1 迁移；发布前补齐真实模型供应商非敏感配置与费用授权、真实领星连接验收、生产只读验证与浏览器检查。
3. **未完成事项**：01 重点产品汇总服务；02–08 多页真实业务数据接口（市场/广告/成本/货件库龄/复盘等）；09–12 剩余二级功能；统一详情抽屉向竞品/报告/计划/任务/审批/配置表单逐项接入；真实数据 `V` 与生产 `P` 验收。
---

## 7. 第三轮专项修正（合并前页面功能归属及导航，2026-12-16）

> 范围：`feature/p08-ui-001`（PR #6，base `feature/p08-005-a`）。未合并 main、未部署生产、未执行生产迁移、未修改 Cloudflare Secrets、未重置 D1。

### 7.1 实际修改/新增文件

| 文件 | 修改要点 |
| --- | --- |
| `public/page-shell.js` | 09–12 唯一二级功能定义 `SUBNAV`（id/label/route/section_id）；第 11 页不再指向 `/model-config.html`；第 12 页六分区路由与高亮；系统管理区仅保留系统设置/系统登录账号与安全/系统运行日志；移除 `entities[0]` 默认逻辑，建立 未授权/唯一映射/多主体冲突/连接身份缺失 状态；新增业务主体选择器、切主体清空商品与请求上下文；统一 `/api` 请求附带 `x-ai1-*` 授权头；暴露 `validateRegistry()` |
| `public/integrations-sections.js`（新增） | 第 12 页五个独立工作区：客户与店铺（授权审计）、数据能力与映射（`/api/intel/sources`）、接口权限（`/api/integrations`）、测试与运行记录（`/api/logs?category=check`）、模型配置复用 `/model-config.html`；未实现能力明确 `planned` 缺口 |
| `public/app.js` | `parseRoute()` 解析 hash query；`/#/integrations?section=...` 分流到对应工作区；`#/workflows` 兼容跳转 `/intel#workflows`（09 任务配置区）；`#/agents` 兼容跳转 `/intel#assistant/capability`（11 AI能力配置）；`renderSettings(mode)` 拆分系统设置与系统登录账号与安全 |
| `public/workspace.js`、`src/index.ts` | 加载/放行 `integrations-sections.js` |
| `public/intel.html`、`public/intel.js` | 09 六分区（执行队列/任务配置/巡检配置/AI处理策略/异常处理/执行记录；自动化工作流面板归任务配置）；10 五分区（知识管理/规则管理/AI知识整理/审核与版本/调用记录）；11 六分区（AI对话/AI接入管理 `/ai`/AI能力配置/调用策略/费用与预算/调用记录）；移除旧 `#tabs` 与重复数据源能力表；逐分区加载真实 API 或显示真实缺口 |
| `public/model-config.html`、`public/model-config.js` | 第 12 页模型配置仅保留模型供应商/API地址/API Key/模型ID/连接测试及连接对象预算参数；用量费用入口指向第 11 页费用与预算，客户店铺授权入口指向第 12 页客户与店铺，不再重复业务内容 |
| `public/products.js`、`public/product-catalog.js` | 授权范围不成立时不加载产品；切主体清空旧列表/旧商品上下文，仅 `scope.ok` 时请求 |
| `src/business-identity.ts`、`src/scope-auth.ts`（新增） | 服务端 `resolveStoreScope()`：无映射拒绝、唯一映射可建立、多映射未选主体返回 `BUSINESS_ENTITY_CONFLICT`、连接缺失拒绝、0012 表缺失 fail-closed；`guardStoreScope` / `guardProductScope` / `listAuthorizedStoreKeys` |
| `src/products-api.ts`、`src/operations-api.ts`、`src/intelligence-api.ts` | 核心店铺/商品数据接口按连接+店铺+业务主体服务端强制校验；产品概览仅返回已授权映射店铺与对应统计；实时行情/计划/情报商品接口联动校验 |
| `00_PROJECT/page-registry.json` | 增加 `section_labels`、`subnav`（id/label/route/section_id/state）、09–12 `section_ids` 与注册表镜像；第12页增加 `S6_MODEL_CONFIG`；新增 `delivery_status_definitions`/`delivery_status` 区分 defined/implemented/wired/accepted（accepted=false） |
| `tests/unit/page-registry.test.js`、`tests/unit/ui-shell-browser.test.js`、`tests/unit/model-identity-budget.test.ts`、`tests/unit/business-ui.test.js` | 注册表与 page-shell/实际源码一致性测试；服务端多主体解析与守卫单测；新增第12页六分区、第11页不误跳12、09–10全入口真实内容、多主体冲突/未授权/连接缺失/切主体清空、导航唯一/旧链接/系统三项/移动端全入口真实 Chromium 测试 |

### 7.2 第 11 页二级功能对应

| 功能 | 路由/标识 | 内容与数据 |
| --- | --- | --- |
| AI对话 | `/intel#assistant`（11-chat） | 规则助手 + 内置模型助手 `#model-assistant` + 会话 + 计划版本；模型调用经第12页连接对象 |
| AI接入管理 | `/ai`（11-access） | 外部 AI 账号、令牌、MCP 网关/调用审计、工具注册表 |
| AI能力配置 | `/intel#assistant/capability`（11-capability） | 读取 `/api/models/status`、`/api/models/configs` 只读展示能力与连接状态；明确链接到第12页模型配置，不重复凭证管理 |
| 调用策略 | `/intel#assistant/strategy`（11-strategy） | 只读引用模型连接对象 timeout/max_output/max_concurrency/max_requests；独立策略分配/重试/审批 API 显示 planned 缺口 |
| 费用与预算 | `/intel#assistant/budget`（11-budget） | 读取 `/api/models/usage?days=30` 与 `/api/models/configs`，展示请求/成功失败/Token/费用未知数与各连接预算；不跳转第12页 |
| 调用记录 | `/intel#assistant/logs`（11-logs） | 展示 `/api/models/usage` 最近调用流水（模型、状态、Token、耗时、费用口径、错误码）；规则助手无独立流水表明示缺口；不跳转第12页 |

### 7.3 第 12 页二级功能对应

| 功能 | 路由/标识 | 内容与数据 |
| --- | --- | --- |
| 软件接入 | `/#/integrations?section=software`（12-software） | 对接模块列表与凭证/连接配置（旧功能保留） |
| 客户与店铺 | `/#/integrations?section=customers`（12-customers） | 读取 `/api/models/identity/audit` 展示已映射/未映射/多主体冲突审计；绑定写 API 明确 planned 缺口 |
| 数据能力与映射 | `/#/integrations?section=capabilities`（12-capabilities） | 读取 `/api/intel/sources` 数据源能力表 |
| 接口权限 | `/#/integrations?section=permissions`（12-permissions） | 读取 `/api/integrations` 启用/连接/凭证掩码；接口级权限矩阵明确 planned 缺口 |
| 测试与运行记录 | `/#/integrations?section=tests`（12-tests） | 读取 `/api/logs?category=check` 检测日志；独立运行流水明确 planned 缺口 |
| 模型配置 | `/model-config.html`（12-model-config） | 模型供应商/API 地址/API Key/模型 ID/连接测试与密钥轮换；预算/审计链接指向 11/12 对应工作区 |

### 7.4 合并方案（不遗漏 UI 提交）

PR #6 当前 base 为 `feature/p08-005-a`，若先合并 PR #5 到 main 再合并 PR #6 回 `feature/p08-005-a`，PR #6 的 UI 提交不会自动进入 main。推荐：
1. 先审查 PR #6 的 UI 整改（目标分支暂保持 `feature/p08-005-a` 或先在其上验证）。
2. 将 PR #6 的 UI 提交纳入 `feature/p08-005-a`（通过 PR #6 合并到 `feature/p08-005-a`，或调整 PR #6 base 为 main 后解决差异；确保 `feature/p08-ui-001` 提交全部进入 `feature/p08-005-a`）。
3. 在合并后的 `feature/p08-005-a` 重新执行 PR #5 全量 CI（typecheck/test/audit/build）。
4. 经单独授权后，将包含 P08-005-A + UI 的 PR #5 合并到 main，并在同一发布窗口执行 0012 迁移与生产部署验收。

### 7.5 数据库 0012 迁移风险与发布准备

- `0012_p08_005_identity_and_model_gateway.sql` 全部为 `CREATE TABLE/INDEX IF NOT EXISTS` 新增表，并 `UPDATE integrations SET description=... WHERE key='ai-models'`（仅说明，不改启用/适配状态），不删除、不修改既有业务表结构；生产当前迁移为 `0011`，0012 尚未应用。
- 关键发布前置风险：新服务端授权为 fail-closed，若 0012 未应用将返回 `AUTH_SCHEMA_MISSING`（503）；若已应用但 `business_entity_stores` 没有为现有店铺建立 active 映射，产品/运营/情报接口及前端店铺列表会返回未授权/空数据。发布前必须在维护窗口先应用 0012，并配置/核验业务主体与店铺授权映射（含 marketplace），再部署新代码并做只读验收。
- 内置模型配置初始为空，需配置供应商/API 地址/模型 ID/API Key 并通过连接测试后才会启用模型助手；未经授权不调用真实付费模型、不写生产数据、不修改 Cloudflare Secrets、不重置 `ai-1-db`。
