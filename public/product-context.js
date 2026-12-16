/* P08-UI-001 统一产品上下文（45 号规范）。纯函数：身份解析、上下文构造、作用域变更判定；无默认客户/店铺/连接。 */
export const CATALOG_PAGES = Object.freeze(["02", "03", "04", "05", "06", "07", "08"]);
export const CONTEXT_VIEWS = Object.freeze({ "04": "competitors", "05": "ads", "06": "profit", "07": "inventory", "08": "logs" });
export const SCOPED_FIELDS = Object.freeze(["entity_id", "connection", "store_id", "marketplace"]);

function str(v) {
  return v == null ? "" : String(v).trim();
}

function upper(v) {
  return str(v).toUpperCase();
}

/** 校验并规范化授权作用域：必须包含 connection/store_id/marketplace/entity_id，禁止默认值。 */
export function normalizeScope(scope) {
  if (!scope || typeof scope !== "object") return { ok: false, status: "unauthorized", message: "缺少授权作用域（客户/连接/店铺/站点）" };
  const out = {
    entity_id: str(scope.entity_id),
    connection: str(scope.connection),
    store_id: str(scope.store_id),
    marketplace: upper(scope.marketplace)
  };
  for (const field of SCOPED_FIELDS) {
    if (!out[field]) return { ok: false, status: "unauthorized", message: "授权作用域不完整：" + field };
  }
  return { ok: true, scope: out };
}

/** 构造统一产品上下文对象（只接受统一身份字段，不做跨店合并）。 */
export function createProductContext(product, scope, authorized = true) {
  if (!product || typeof product !== "object") return { ok: false, status: "not_found", message: "缺少产品身份" };
  const productId = str(product.product_id || product.id);
  const resolution = normalizeScope(product.scope || scope);
  if (!productId) return { ok: false, status: "not_found", message: "缺少 product_id" };
  if (!resolution.ok) return resolution;
  if (!authorized) return { ok: false, status: "unauthorized", message: "当前主体/店铺/连接未授权" };
  return {
    ok: true,
    context: {
      product_id: productId,
      entity_id: resolution.scope.entity_id,
      connection: resolution.scope.connection,
      store_id: resolution.scope.store_id,
      marketplace: resolution.scope.marketplace,
      asin: upper(product.asin),
      parent_asin: upper(product.parent_asin) || null,
      sku: str(product.sku || product.local_sku) || null,
      msku: str(product.msku || product.local_sku) || null,
      fnsku: upper(product.fnsku) || null,
      display_name: str(product.display_name || product.local_name) || null,
      relation_type: ["parent", "child", "standalone", "unknown"].includes(product.relation_type) ? product.relation_type : "unknown",
      currency: upper(product.currency) || null,
      authorized: true,
      authz_scope: { ...resolution.scope }
    }
  };
}

/** 作用域是否一致；任一身份项变化都必须重新拉取目录并清空旧上下文。 */
export function sameScope(a, b) {
  const na = normalizeScope(a), nb = normalizeScope(b);
  if (!na.ok || !nb.ok) return false;
  return SCOPED_FIELDS.every((f) => na.scope[f] === nb.scope[f]);
}

export function shouldResetOnScopeChange(prevScope, nextScope) {
  return !sameScope(prevScope, nextScope);
}

/**
 * 在多候选产品目录中按统一身份解析唯一产品。
 * 规则：ASIN 不能单独跨店唯一；多候选必须返回 identity_conflict 与候选列表，禁止默认选第一个。
 */
export function resolveProductFromCatalog(items, query) {
  const list = Array.isArray(items) ? items : [];
  const q = query || {};
  const productId = str(q.product_id || q.id);
  if (productId) {
    const byId = list.filter((x) => str(x.product_id || x.id) === productId);
    if (byId.length === 0) return { ok: false, status: "not_found", message: "产品不存在或已失效", candidates: [] };
    if (byId.length > 1) return { ok: false, status: "identity_conflict", message: "product_id 匹配到多个候选", candidates: byId };
    return { ok: true, status: "ok", product: byId[0], candidates: [] };
  }
  const asin = upper(q.asin);
  const sku = upper(q.sku || q.msku);
  const fnsku = upper(q.fnsku);
  if (!asin && !sku && !fnsku) return { ok: false, status: "not_found", message: "缺少产品身份（product_id / asin / sku / msku / fnsku）", candidates: [] };
  const entityId = str(q.entity_id);
  const connection = str(q.connection);
  const storeId = str(q.store_id);
  const marketplace = upper(q.marketplace);
  let matched = list.filter((x) => {
    if (asin && upper(x.asin) !== asin) return false;
    if (sku && ![upper(x.sku || x.local_sku), upper(x.msku || x.local_sku)].includes(sku)) return false;
    if (fnsku && upper(x.fnsku) !== fnsku) return false;
    if (storeId && str(x.store_id) !== storeId) return false;
    if (marketplace && upper(x.marketplace) !== marketplace) return false;
    if (connection && str(x.connection || x.integration_key) !== connection) return false;
    if (entityId && str(x.entity_id) !== entityId) return false;
    return true;
  });
  if (matched.length === 0) return { ok: false, status: "not_found", message: "未找到授权的产品身份", candidates: [] };
  // 未携带店铺/站点时，同 ASIN 跨店/跨站点/多 MSKU 均视为身份不唯一
  const storeKeys = new Set(matched.map((x) => str(x.entity_id) + "|" + str(x.connection || x.integration_key) + "|" + str(x.store_id) + "|" + upper(x.marketplace)));
  if (matched.length > 1 || storeKeys.size > 1) {
    return { ok: false, status: "identity_conflict", message: "存在多个匹配产品，请先指定客户/连接/店铺/站点或 MSKU", candidates: matched };
  }
  return { ok: true, status: "ok", product: matched[0], candidates: [] };
}

/** 02–08 详情路由构造：只携带 product_id，不携带 ASIN 作为身份。 */
export function productDetailRoute(pageId, context) {
  const id = context && str(context.product_id);
  if (!id) return null;
  const pid = String(pageId);
  if (pid === "02") return "/product?id=" + encodeURIComponent(id) + "&view=profile";
  if (pid === "03") return "/calendar?id=" + encodeURIComponent(id);
  if (CONTEXT_VIEWS[pid]) return "/product?id=" + encodeURIComponent(id) + "&view=" + CONTEXT_VIEWS[pid];
  return null;
}
