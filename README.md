# AI-1

**AI 自动化工作流管理平台**。以 Cloudflare 为运行中心、GitHub 为资产中心的纯云端系统，用于统一管理外部软件对接、自动化工作流与 AI 智能体。

- GitHub 仓库：<https://github.com/zhangshuaibing01/AI-1>
- 线上管理后台：<https://ai-1.sorilo-uk.com/>
- 当前版本：`0.8.0`（2026-12-16，`main` HEAD `6f609eb`）
- 当前阶段：十二页统一业务工作台（V2 第一批 / 第二批已合入 `main`）
- 系统语言：简体中文

## 当前状态（2026-12-16，0.8.0）

- 生产 `https://ai-1.sorilo-uk.com` 运行 `0.8.0`，`/api/health` → `database=ok`。
- 统一十二项业务导航（`public/workspace.js`）：运营工作台 / 产品运营中心 / 运营节奏与计划 / 市场与竞品 / 关键词与广告 / 价格与利润 / 库存与货件 / 运营记录 / 任务与巡检 / 运营知识库 / AI 智能中心 / 软件对接中心。
- 旧 `/studio/N.html` 设计预览已下线并 302 跳转正式路由，`/studio/*.js` 返回 410；原型归档在 `00_PROJECT/studio-archive`。
- 领星代理入口自 P07-002（0.7.2）起对全部外部 MCP 身份下线；领星经营数据由豆包直接调用自身领星 MCP，AI-1 MCP 只提供 AI-1 内部业务工具。
- 基线核对见 [37_P08-001](00_PROJECT/37_P08-001_BASELINE_REPORT.md)，十二页功能审计矩阵见 [38_P08-002](00_PROJECT/38_P08-002_12PAGE_AUDIT.md)。

## 十二页页面架构永久规范（P08-UI-001，2026-12-16 生效）

后续所有 AI 与开发者必须按顺序阅读：**全局开发规范 → 十二页页面架构及功能/数据契约 → 当前任务、进度与业务源码**。未经用户明确授权，不得改变一级页面位置、功能归属及数据来源。

- [42 页面架构与位置规范](00_PROJECT/42_P08-UI-001_PAGE_ARCHITECTURE.md) · [43 功能归属矩阵](00_PROJECT/43_P08-UI-001_FEATURE_OWNERSHIP.md) · [44 数据需求与数据源矩阵](00_PROJECT/44_P08-UI-001_DATA_MATRIX.md)
- [45 统一产品上下文规范](00_PROJECT/45_P08-UI-001_PRODUCT_CONTEXT_SPEC.md) · [46 数据对象及业务所有权规范](00_PROJECT/46_P08-UI-001_DATA_OWNERSHIP_SPEC.md) · [47 跨页面联动及运营闭环规范](00_PROJECT/47_P08-UI-001_CROSS_PAGE_CLOSURE.md)
- [48 前端布局与公共组件规范](00_PROJECT/48_P08-UI-001_FRONTEND_LAYOUT_COMPONENTS.md) · [49 页面验收标准](00_PROJECT/49_P08-UI-001_ACCEPTANCE_CRITERIA.md) · [50 逐项实现矩阵](00_PROJECT/50_P08-UI-001_IMPLEMENTATION_MATRIX.md)
- 机器可读页面注册表：[`00_PROJECT/page-registry.json`](00_PROJECT/page-registry.json)（涵盖 page_id / page_name / navigation_order / canonical_route / legacy_routes / layout_type / product_context_required / section_ids / feature_ids / required_data / data_sources / owned_entities / permissions / related_pages / acceptance_requirements）

固定十二页：01 运营工作台、02 产品运营中心、03 运营节奏与计划、04 市场与竞品、05 关键词与广告、06 价格与利润、07 库存与货件、08 运营记录、09 任务与巡检、10 运营知识库、11 AI 智能中心、12 软件对接中心。

## 纯云端架构声明

本项目所有资产、运行环境、配置、密钥、数据与日志均保存在云端：

- **GitHub**：源代码、项目文档、非敏感配置、迁移脚本。
- **Cloudflare Workers / D1 / Workers Secrets**：运行时、数据库、密钥。
- **GitHub Actions**：云端构建、测试与安全检查。

用户电脑与手机仅为浏览器访问终端。项目不依赖任何个人设备常驻运行，关闭电脑后系统照常工作。详见 [纯云端政策](00_PROJECT/11_CLOUD_ONLY_POLICY.md)。

## 软件对接管理原则（永久规范）

**AI-1 是统一的软件对接管理中心。** 已开发适配器的软件，其账号、接口地址、请求头、密钥、启用状态与连接测试必须能够通过 AI-1 后台直接管理：

- Cloudflare 只是底层运行环境，不是用户日常配置软件接口的入口。
- GitHub 只是代码与项目资产中心。
- 用户日常新增、替换、测试、切换、停用第三方凭证，**不得**依赖 Cloudflare 控制台、GitHub 代码修改、命令行或重新部署 Worker。
- 网关类凭证（如领星 MCP Key）在服务端用 `CREDENTIAL_MASTER_KEY` 加密后存入 D1，运行时在内存中解密，前端只显示掩码。
- 该原则适用于领星 MCP、SIF、AI 模型以及后续所有第三方软件。

详见 [需求](00_PROJECT/02_REQUIREMENTS.md)、[架构](00_PROJECT/03_ARCHITECTURE.md)、[对接登记](00_PROJECT/08_INTEGRATION_REGISTRY.md)。

## 一级目录

| 目录 | 用途 |
| --- | --- |
| [00_PROJECT](00_PROJECT/) | 需求、架构、进度、任务、决策、交接等项目管理文档 |
| [01_DASHBOARD](01_DASHBOARD/) | 管理后台前端、后端与认证代码说明 |
| [02_INTEGRATIONS](02_INTEGRATIONS/) | 外部软件 / API / MCP / 模型对接模块 |
| [03_WORKFLOWS](03_WORKFLOWS/) | 自动化工作流定义与执行引擎（本阶段仅结构） |
| [04_AGENTS](04_AGENTS/) | AI 智能体角色与非敏感提示词 |
| [05_DATA](05_DATA/) | 数据库结构与版本化迁移脚本 |
| [06_CONFIG](06_CONFIG/) | 公开安全的配置与模板 |
| [07_MONITORING](07_MONITORING/) | 健康检查、日志与告警规范 |
| [08_TESTS](08_TESTS/) | 单元、集成、安全与端到端测试 |
| [09_DEPLOYMENT](09_DEPLOYMENT/) | 云端部署、脚本与回滚 |
| [10_MANUALS](10_MANUALS/) | 用户手册、AI 接手说明、运维手册 |
| [11_ARCHIVE](11_ARCHIVE/) | 非敏感历史资料 |
| [.github](.github/) | GitHub Actions 与协作模板 |

实际运行代码位于 `src/`（Worker）与 `public/`（前端静态资源），迁移脚本位于 `05_DATA/migrations/`。

## 运营智能中心（P06-001）

后台 `/intel` 提供四个互相打通的板块：

- **任务中心**：定时 / 手动 / 混合任务、执行记录、任务锁与幂等键。店铺同步默认手动，不擅自改为全量定时。
- **巡检中心**：20 项内置巡检 + 网页自定义巡检，统一输出 正常 / 预警 / 严重异常 / 数据不足 / 待接入；默认只读诊断。
- **AI 助手**：识别产品 → 读取 AI-1 真实数据 → 检索已发布知识 → 生成带阶段、价格、事件、库存与巡检事项的计划草案 → 人工确认后写入 AI-1 运营日历；参考价变化生成新版本，不覆盖历史。
- **运营知识库**：分类、版本、审核发布、结构化规则、全文检索与引用；AI 默认只使用已发布且在有效期内的知识。

数据源能力映射见 `data_source_capabilities`：已接入、部分接入、待接入均如实标注；缺少成本 / 广告 / Buy Box / 排名等数据时输出「数据不足」或「待接入」，不编造。

## 当前已完成

- 仓库目录体系与项目管理文档。
- Cloudflare Worker `ai-1` + D1 `ai-1-db` + 自定义域名绑定。
- 管理员密码一次性安全初始化（`/setup`，受 `SETUP_TOKEN` 保护，不生成密码文件）。
- 密码登录、会话管理、退出登录、改密后全端会话失效。
- 登录限流（D1 持久化）、CSRF 防护、同源校验。
- 六个后台板块：系统总览 / 软件对接 / 自动化工作流 / AI 模型与智能体 / 运行日志 / 系统设置。
- 对接模块登记与配置管理（领先 MCP、SIF、AI 模型、GitHub、Cloudflare、自定义）。
- 第三方凭证 AES-256-GCM 加密入库、掩码展示、待启用 / 测试 / 切换 / 回滚。
- 审计日志与连接测试记录（脱敏）。
- GitHub Actions CI（类型检查、单元测试、安全审计、密钥扫描、构建验证）。

## 当前未完成（2026-12-16 核对）

- 十二页业务审计矩阵已建立（`38_P08-002_12PAGE_AUDIT.md`）；各页真实数据与生产验收缺口按页登记，不得将历史功能说明当作验收结论。
- 豆包云端自定义 MCP 连接器受官方个人版限制：连接器与凭证仍在本地客户端，云端任务无法直接调用 AI-1 MCP（P07-002 结论）。
- 生产知识库为空（文档 / 规则 / 分块均为 0）；生产计划 / 任务为 0；双 MCP 生产端到端未执行。
- AI 助手当前为规则引擎 + 知识检索，未接真实 LLM 模型 API；无模型费用统计、预算与调用审计。
- 库龄、QA 数据源待接入；多 SKU 数据覆盖、`price_list` 与分页完整性未在真实测试连接验证。
- 生产四身份 MCP 矩阵与定时任务自动回写未验证（受令牌明文不可回捞、管理员密码在用户侧限制）。
- 集成测试 / E2E、备份与告警仍待补。

## 新 AI 接手指南

请严格按顺序阅读：`README.md` → `AGENTS.md` → [00_START_HERE](00_PROJECT/00_START_HERE.md) → [42 页面架构](00_PROJECT/42_P08-UI-001_PAGE_ARCHITECTURE.md) 与 43–50 契约及 `page-registry.json` → [11_CLOUD_ONLY_POLICY](00_PROJECT/11_CLOUD_ONLY_POLICY.md) → [12_SECURITY_POLICY](00_PROJECT/12_SECURITY_POLICY.md) → [02_REQUIREMENTS](00_PROJECT/02_REQUIREMENTS.md) → [03_ARCHITECTURE](00_PROJECT/03_ARCHITECTURE.md) → [05_PROGRESS](00_PROJECT/05_PROGRESS.md) → [06_TASKS](00_PROJECT/06_TASKS.md) → [09_HANDOVER](00_PROJECT/09_HANDOVER.md)。

不得依赖任何历史聊天记录作为项目上下文。

## 云端测试与部署

- 构建与测试：GitHub Actions（[ci.yml](.github/workflows/ci.yml)）。
- 部署：`09_DEPLOYMENT/scripts/deploy.sh`，或手动触发 `deploy.yml`（需在 GitHub Secrets 配置 Cloudflare 凭证）。
- 数据库：迁移脚本经 `ai-1-test-db` 验证后再应用至 `ai-1-db`。

## 安全规则

- 仓库中不存在任何真实密码、密钥或 Token。
- 管理员密码只以 PBKDF2-HMAC-SHA256 派生值形式存在。
- 第三方凭证使用 AES-256-GCM 加密，前端与 API 均不返回明文。
- 未登录无法访问任何管理页面与接口。

详见 [SECURITY.md](SECURITY.md) 与 [12_SECURITY_POLICY](00_PROJECT/12_SECURITY_POLICY.md)。

## 项目管理入口

[需求](00_PROJECT/02_REQUIREMENTS.md) · [架构](00_PROJECT/03_ARCHITECTURE.md) · [路线图](00_PROJECT/04_ROADMAP.md) · [进度](00_PROJECT/05_PROGRESS.md) · [任务](00_PROJECT/06_TASKS.md) · [决策](00_PROJECT/07_DECISIONS.md) · [对接登记](00_PROJECT/08_INTEGRATION_REGISTRY.md) · [交接](00_PROJECT/09_HANDOVER.md) · [验收](00_PROJECT/10_ACCEPTANCE.md) · [资源登记](00_PROJECT/13_RESOURCE_REGISTRY.md) · [页面架构永久规范](00_PROJECT/42_P08-UI-001_PAGE_ARCHITECTURE.md) · [页面注册表](00_PROJECT/page-registry.json)

## AI 智能账号与 MCP 网关（P03-001）

AI-1 同时是 MCP 客户端与 MCP 服务端：

- 对外网关：`https://ai-1.sorilo-uk.com/mcp`（Streamable HTTP），使用独立连接令牌鉴权。
- AI 业务权限只有 `Read` / `Write` 两个开关，不按业务类别细分，也不逐个授权工具。
- **P07-002 起**：领星代理工具（`lingxing_help` / `lingxing_search` / `lingxing_action` / `lingxing_approval_status`）与 `ai1_live_product` 已对全部外部 MCP 身份下线，直调返回 `LINGXING_PROXY_DISABLED`；豆包查领星经营数据直接使用自身领星 MCP。
- 管理入口：后台「AI 智能账号」（`/ai`）。详见 [AI 账号接入](02_INTEGRATIONS/ai-accounts/README.md) 与 [MCP 网关](02_INTEGRATIONS/mcp-gateway/README.md)。

## 产品资料库（P04-001）

- 入口：`/products`（后台 → 业务管理 → 产品资料库），桌面与移动端自适应。
- 数据源：已连接的领星 MCP，只调用 `amazon_marketplace_store_options` 与 `erp_listing` 两个读取工具，同步过程不产生任何上游写入。
- 层级：MCP → 店铺 → 父 ASIN → 子 ASIN；不同店铺独立保存，相同 ASIN 不跨店合并。
- 展示字段严格限定为 `SKU / ASIN / FNSKU` 加内部标签；父体无 FNSKU 时留空，绝不用子体填充。
- 父子关系只采用上游 `parent_asin`：为空记「待识别」，`parent_asin == asin` 记独立产品；仅在子体存在真实父 ASIN、上游无父体记录时合成父分组节点（SKU/FNSKU 为空并标记 `is_synthetic`）。
- 标签存于 D1（`product_tags` / `product_tag_assignments`），多对多、按店铺隔离、父子独立；重复同步按稳定产品 ID 保留标签。
- 同步：店铺级/全店级手动触发，每批 200 行分页推进，记录 `product_sync_jobs`，失败保留旧数据，成功后才下架未再见记录。

## 产品运营管理中心（P05-001）

- 入口：`/products`（人工品名与产品入口）、`/product?id=`（单产品运营页）、`/calendar`（运营日历）。
- 人工品名：产品列表首列，父体 / 子体 / 独立产品可独立编辑；仅存 AI-1 D1，同步不覆盖，不作为唯一标识，可重复、可搜索。
- 运营日历：年 / 月 / 周 / 日四种视图，支持今日、上一 / 下一周期、日期跳转、跨多日连续条、类型筛选和移动端；父体日历包含子体事件并显示事件实际关联产品。
- 数据性质：`Plan`（人工计划）、`Actual`（实际观察 / 操作）、`Forecast`（真实数据计算）、`Competitor`（竞品观察）四类分离，不用预测覆盖实际。
- 价格计划：按产品、价格类型与日期范围保存；同 SKU、同价格类型时间重叠时返回冲突提示，不阻止用户决策，也不会自动写亚马逊或领星。
- 运营日志：人工记录操作前 / 后情况、原因与后续观察，编辑保留修订历史。
- 库存预测：可售库存、7/14/30 天销量与日均、预计可售天数、预计耗尽日期；默认 14 个完整自然日，零库存 / 零销量 / 缺数据分别处理，不把预留、在途、不可售计入可售。
- 竞品监控：站点 + ASIN 全局档案，自有产品多对多关联；保存价格、评分、活动历史快照，人工与自动来源分别标识；未知活动日期保持空。
- AI 工具：MCP 网关新增 18 个 `ai1_*` 内部工具（9 读 + 9 写），自动继承账号 Read / Write 权限；内部写工具只写 AI-1 自身数据。
- 数据表：迁移 `05_DATA/migrations/0008_operations_center.sql`；产品档案与运营指标同步分离，每日自动同步默认关闭。

## 领星 MCP 实时数据与对话式助手（P06-002）

- 实时读取层：`src/lingxing-live.ts`，按需调用领星 MCP，复用已保存的加密凭证，不要求重新输入 Key。
- 数据不持久化：原始 MCP 响应不写 D1 / KV / R2 / 本地文件 / 日志；巡检与任务只存归一化摘要和 AI-1 自身业务记录。
- 巡检：20 项中 18 项可执行（P06-002 新增 10 项），2 项待接入（库龄、QA）。
- 小类排名：`erp_listing.small_rank` 的 ASIN 所属商品小类排名；不用自然排名、广告排名、大类排名替代。
- AI 助手：`/intel` 对话页，支持多轮上下文、产品候选、MCP 工具调用、知识检索、计划/任务预览与确认。
- 新增 MCP 工具：`ai1_live_product`（read）；内部 28 个，总 32 个。
- 豆包接入：现有方向是豆包工作 → AI-1 MCP；AI-1 反向调用豆包账号无官方支持，B6 标记受阻，详见 [23 号报告](00_PROJECT/23_P06-002_EXECUTION_REPORT.md)。


## V2 开发分支

[十二页需求与验收矩阵](00_PROJECT/29_V2_IMPLEMENTATION_PLAN.md) · [首批实现及限制](00_PROJECT/34_V2_EXECUTION_REPORT.md)。保留原安全与数据边界。内置模型 API 独立于官方账号接入，禁止混用验证结果。
