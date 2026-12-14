# P04-001 执行报告：多店铺产品资料库及父子 ASIN 管理中心

执行日期：2026-12-14　执行者：豆包工作（Cloud-Only 云端）　线上：<https://ai-1.sorilo-uk.com/products>

## 一、整体状态

已完成产品资料库的代码、D1 迁移、真实数据全量同步、生产部署、自动化测试与文档更新。产品同步只使用领星 MCP 读取工具，未调用任何写入工具。

## 二、代码与部署

| 项 | 值 |
| --- | --- |
| GitHub 功能提交 | `7b4fc92920c0d705ad187b7503baa81f736b8adb`（产品库）+ `d9cfae1b01b5a380d1ff9fce1bd5cddfc25252f2`（合成父节点标记） |
| GitHub Actions CI | <https://github.com/zhangshuaibing01/AI-1/actions/runs/49335381537>（提交 `a6c4894db991570b5740d70017ff927203c1364f`，成功） |
| Cloudflare Worker | `ai-1`，版本 `4a0e3304-feaf-4001-bad1-4df7e3b6e44d` |
| 生产页面 | `https://ai-1.sorilo-uk.com/products`（未登录 302 到 `/login`） |
| 生产接口 | `/api/products/*`（未登录 401） |
| 数据库迁移 | `0006_product_catalog.sql` + `0007_product_parent_synthetic.sql`（本地 / test / 生产均已应用） |
| 生产 D1 | `ai-1-db`（`6fb414f4-d9e8-4ab6-8b1d-071c8a3f3232`） |

## 三、新增与修改文件

新增：

- `05_DATA/migrations/0006_product_catalog.sql`
- `05_DATA/migrations/0007_product_parent_synthetic.sql`
- `src/products.ts`
- `src/products-api.ts`
- `public/products.html`
- `public/products.js`
- `tests/unit/products.test.ts`
- `00_PROJECT/19_P04-001_EXECUTION_REPORT.md`

修改：

- `src/index.ts`（`/products` 页面路由、`/products.js` 公开静态资源）
- `src/api.ts`（`/api/products` 分流）
- `src/gateway.ts`（导出 `callUpstream` 供产品同步复用）
- `public/index.html`（侧栏「产品资料库」）
- `README.md`、`AGENTS.md`、`CHANGELOG.md`
- `00_PROJECT/02/03/04/05/06/08/09/10` 对应章节

## 四、真实数据结构检查结论

| 检查项 | 实际结果 |
| --- | --- |
| 店铺工具 | `amazon_marketplace_store_options`，返回 `marketplace_store_list[].store_list[]`，字段含 `store_id/store_name/marketplace_id/country_code/seller_id` |
| 产品工具 | `erp_listing`（read），必填 `offset/length/pvi_ids`，单页上限 200；返回 `data.total` 与 `data.list[]` |
| 关键字段 | `msku`（SKU）、`asin`、`parent_asin`、`fnsku`、`product_id`、`status`、`store_id` |
| 父子关系 | `erp_listing` 只返回 MSKU 级 Listing，无独立父体记录；`parent_asin == asin` 为独立产品，`parent_asin` 为空为关系缺失 |
| 唯一性 | `product_id` 店内重复，不能作唯一键；`msku` 店内唯一，优先级最高，无 `msku` 回退 `asin+fnsku` |
| 分页 | 按 `offset/length` 完整翻页，每批 200 行 |

## 五、实际同步统计（生产 D1，2026-12-14）

| 指标 | 数量 |
| --- | --- |
| 店铺数 | 28 |
| 产品记录总数 | 1757 |
| 父 ASIN 节点 | 223（全部为 `is_synthetic=1` 的分组节点；上游无独立父体记录，未冒充真实父体） |
| 子 ASIN | 1063 |
| 独立产品 | 548 |
| 待识别关系 | 146 |
| 父体 FNSKU 非空 | 0（全部留空，未用子体填充） |

各店铺 `product_count` 与上游 `erp_listing total` 一致（如 191、257、82、176、28，空店 0）。同步完成后 28 个店铺 `sync_status = idle`。

## 六、功能验收

| 能力 | 结果 |
| --- | --- |
| 店铺列表与最近同步时间/状态 | 通过 |
| 点击店铺展示父 ASIN | 通过 |
| 父体展开/收起子 ASIN | 通过（实测单个父体 23 条子体） |
| 仅展示 SKU/ASIN/FNSKU + 标签 | 通过 |
| 父体无 FNSKU 留空 | 通过（计数 0） |
| 搜索 SKU/ASIN/FNSKU | 通过（搜索子 ASIN 保留父体上下文） |
| 标签筛选 | 通过 |
| 标签增删改、颜色、多选 | 通过 |
| 父体与子体独立打标 | 通过 |
| 同步后标签保留 | 通过 |
| 多店铺隔离 | 通过（`product_id` 含店铺维度，同 ASIN 不合并） |
| 重复同步幂等 | 通过（重复同步后记录数不变） |
| 同步失败不清空旧数据 | 代码路径保证，错误仅记录 `last_error` |

## 七、自动化测试

- `npx tsc --noEmit`：通过。
- `npx vitest run`：6 个测试文件、80 项全部通过；其中产品库新增 8 项（父子分类、待识别、记录键、跨店铺 ID 隔离、稳定 ID）。

## 八、截图

- 桌面端：`00_PROJECT/screenshots/P04-产品资料库-桌面端.png`
- 移动端：`00_PROJECT/screenshots/P04-产品资料库-移动端.png`
- 父子展开：`00_PROJECT/screenshots/P04-父子ASIN展开.png`
- 标签操作：`00_PROJECT/screenshots/P04-产品标签操作.png`

截图取自本地 dev（生产数据快照），未提交到公开 GitHub，避免产品业务数据外泄。

## 九、纯云端与安全

- 全部代码在 GitHub，运行在 Cloudflare Worker + D1，浏览器只负责展示，无本地数据库、无本地常驻进程、无 CSV 上传。
- 产品同步只读；`/api/products/*` 位于管理员会话、CSRF、同源校验之后。
- 未输出领星 MCP 密钥，未修改现有 MCP 配置与豆包连接，未重置生产 D1。
- 标签只写 AI-1 D1，不回写领星。

## 十、未完成项

- 无阻塞项。生产标签操作的交互复测受管理员密码不在执行环境限制，已在本地用生产数据快照完成同等验证；上线后可直接在 `/products` 复核。
