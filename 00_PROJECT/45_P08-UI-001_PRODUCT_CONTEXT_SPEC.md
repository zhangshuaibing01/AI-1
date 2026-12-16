# 45 统一产品上下文规范（P08-UI-001）

## 1. 适用范围

第 02–08 页必须共用同一套产品目录组件和同一身份解析服务（后端 `src/business-identity.ts`，前端统一模块 `public/product-context.js`）。禁止七个页面各自维护不一致的产品目录、筛选条件或解析规则。

## 2. 目录功能要求

- 客户筛选、店铺筛选、站点筛选。
- ASIN 搜索、SKU / MSKU 搜索、人工品名及标签搜索。
- 父子 ASIN 展开与收起，独立商品、待识别商品标识。
- 产品目录折叠；当前商品高亮。
- 在 02–08 页之间切换时，权限仍有效则保持当前 `product_id` 上下文；若授权失效则清除并提示未授权。
- 客户、店铺或连接切换时，必须重新验证商品授权并清除旧请求/旧数据（忽略过期响应）。

## 3. 上下文对象（统一字段）

```json
{
  "product_id": "string",
  "entity_id": "string|null",
  "integration_key": "string",
  "store_id": "string",
  "marketplace": "string",
  "asin": "string",
  "parent_asin": "string|null",
  "sku": "string|null",
  "msku": "string|null",
  "fnsku": "string|null",
  "display_name": "string|null",
  "relation_type": "parent|child|standalone|unknown",
  "currency": "string|null",
  "authorized": true,
  "authz_scope": { "entity_id": "string", "connection": "string", "store_id": "string", "marketplace": "string" }
}
```

- 产品身份解析必须调用 `resolveProductIdentity`（或同规则服务端接口）：支持 `product_id / integration_key / store_id / marketplace / asin / sku / msku / fnsku`。
- 错误必须原样展示并阻断数据加载：`MISSING_IDENTITY`、`PRODUCT_NOT_FOUND`、`PRODUCT_IDENTITY_MULTIPLE`（返回候选，禁止默认选第一个）、`PRODUCT_IDENTITY_CONFLICT`、`NOT_AUTHORIZED`。
- 授权校验调用 `evaluateStoreAuthorization`：`UNMAPPED_BUSINESS_ENTITY`、`BUSINESS_ENTITY_DISABLED`、`STORE_NOT_AUTHORIZED`、`STORE_BINDING_DISABLED`、`CONNECTION_DISABLED`、`SITE_NOT_AUTHORIZED`。
- ASIN 不能单独作为跨店铺唯一身份；同店同 ASIN 多 MSKU 必须要求用户选择候选；禁止跨店合并同一 ASIN 的数据。
- 未映射店铺不得自动归属任何默认客户。

## 4. 上下文传递与隔离

1. 选中产品后写入上下文状态；页面 URL 保持 `product_id`（`/product?id=:product_id`）；02–08 页切换时传递 `product_id` 而非仅传 ASIN。
2. 发起任何业务请求前必须携带并校验 `product_id` + 授权范围；请求返回时比对当前上下文版本号，过期响应直接丢弃。
3. 切换客户/店铺/站点/连接：立即清空当前产品、指标、待办、草稿与进行中请求（AbortController），重新拉取目录和授权；重新选择后才允许加载数据。
4. 第 01、09、10、11、12 页不固定显示产品目录；需要产品时通过同一产品选择器/服务选择产品，并将 `product_id` 作为业务对象 ID 引用，不得复制档案字段。

## 5. 现有实现与待整改

- 后端：`src/business-identity.ts` 已提供纯函数解析与授权校验、`GET /api/models/identity/audit` 只读未映射审计；客户主体/店铺绑定的管理 API 与 UI 尚未实现（`planned`）。
- 前端：现有 `public/products.js` / `public/product.js` 自行维护产品状态与切店清空逻辑；尚未抽取统一 `public/product-context.js` 供 02–08 共用，04–08 仍依赖详情 tab。列为 P08-UI-001 首批整改项。
