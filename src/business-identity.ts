/**
 * P08-005-A01：统一服务端业务身份解析与授权
 *
 * 纯函数部分不依赖 D1，可直接单测；D1 访问部分只读取已有表与 0012 新增的授权关系表。
 * 原则：
 *  - 不允许访问未授权客户/店铺的数据；
 *  - 不使用默认客户、默认店铺、默认连接消解身份冲突；
 *  - ASIN 不能单独作为商品唯一身份（同店铺多 MSKU、跨店铺/跨站点同 ASIN、父子体）。
 */

export type ProductRecord = {
  product_id?: string | null;
  integration_key?: string | null;
  store_id?: string | null;
  marketplace?: string | null;
  asin?: string | null;
  sku?: string | null;
  msku?: string | null;
  fnsku?: string | null;
  parent_product_id?: string | null;
  parent_asin?: string | null;
  is_parent?: boolean | number | null;
  status?: string | null;
};

export type ProductIdentityQuery = {
  product_id?: string | null;
  integration_key?: string | null;
  store_id?: string | null;
  marketplace?: string | null;
  asin?: string | null;
  sku?: string | null;
  msku?: string | null;
  fnsku?: string | null;
};

export type IdentityFailureCode =
  | "MISSING_IDENTITY"
  | "PRODUCT_NOT_FOUND"
  | "PRODUCT_IDENTITY_MULTIPLE"
  | "PRODUCT_IDENTITY_CONFLICT"
  | "NOT_AUTHORIZED";

export type ProductIdentityResult =
  | { status: "ok"; match: ProductRecord; relation: ProductRelation }
  | { status: "error"; code: IdentityFailureCode; message: string; candidates?: ProductRecord[] };

export type ProductRelation = "parent" | "child" | "standalone" | "unknown";

function norm(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function upper(value: unknown): string {
  return norm(value).toUpperCase();
}

export function storeScopeKey(integrationKey: unknown, storeId: unknown): string {
  return `${norm(integrationKey)}::${norm(storeId)}`;
}

export function describeProductRelation(row: ProductRecord): ProductRelation {
  const isParent = row.is_parent === true || row.is_parent === 1;
  if (isParent) return "parent";
  if (norm(row.parent_product_id) || norm(row.parent_asin)) return "child";
  if (row.is_parent === false || row.is_parent === 0) return "standalone";
  return "unknown";
}

/**
 * 解析唯一商品身份。
 * authorizedScopes：调用方已授权的 `${integration_key}::${store_id}` 集合；
 * 提供该参数时，范围外记录视为未授权；不存在任何授权范围且命中范围外数据时返回 NOT_AUTHORIZED。
 */
export function resolveProductIdentity(
  rows: ProductRecord[],
  query: ProductIdentityQuery,
  authorizedScopes?: Iterable<string>
): ProductIdentityResult {
  const q = {
    productId: norm(query.product_id),
    integrationKey: norm(query.integration_key),
    storeId: norm(query.store_id),
    marketplace: upper(query.marketplace),
    asin: upper(query.asin),
    sku: upper(query.sku),
    msku: upper(query.msku),
    fnsku: upper(query.fnsku)
  };

  const scopes = authorizedScopes ? new Set(Array.from(authorizedScopes, (s) => norm(s))) : null;
  const inScope = (row: ProductRecord): boolean => {
    if (!scopes) return true;
    const key = storeScopeKey(row.integration_key, row.store_id);
    return scopes.has(key);
  };

  const hasStoreScope = Boolean(q.integrationKey || q.storeId || q.marketplace);
  const hasCode = Boolean(q.asin || q.sku || q.msku || q.fnsku);
  if (!q.productId && (!hasStoreScope || !hasCode)) {
    return {
      status: "error",
      code: "MISSING_IDENTITY",
      message: q.asin
        ? "仅凭 ASIN 无法确定商品唯一身份：需要店铺/站点范围，或提供 product_id、MSKU/SKU/FNSKU"
        : "商品身份信息缺失：需要 product_id，或店铺范围 + ASIN/SKU/MSKU/FNSKU"
    };
  }

  const matchesQuery = (row: ProductRecord): boolean => {
    if (q.productId) return norm(row.product_id) === q.productId;
    if (q.integrationKey && norm(row.integration_key) !== q.integrationKey) return false;
    if (q.storeId && norm(row.store_id) !== q.storeId) return false;
    if (q.marketplace && upper(row.marketplace) !== q.marketplace) return false;
    if (q.asin && upper(row.asin) !== q.asin) return false;
    if (q.sku && upper(row.sku) !== q.sku) return false;
    if (q.msku && upper(row.msku) !== q.msku) return false;
    if (q.fnsku && upper(row.fnsku) !== q.fnsku) return false;
    return true;
  };

  const matched = rows.filter(matchesQuery);
  if (matched.length === 0) {
    return { status: "error", code: "PRODUCT_NOT_FOUND", message: "未找到匹配的商品身份记录" };
  }

  const allowed = matched.filter(inScope);
  if (scopes && allowed.length === 0) {
    return { status: "error", code: "NOT_AUTHORIZED", message: "商品不属于当前业务主体已授权的店铺范围" };
  }

  const pool = allowed;
  // 同一 product_id 的多条记录（如父子体/多站点视图）只有在指向同一 product_id 时才算一致
  const ids = new Set(pool.map((r) => norm(r.product_id) || `__row_${pool.indexOf(r)}`));
  if (pool.length > 1 && ids.size > 1) {
    const distinctPids = new Set(pool.map((r) => norm(r.product_id)).filter(Boolean));
    if (distinctPids.size > 1) {
      return {
        status: "error",
        code: "PRODUCT_IDENTITY_MULTIPLE",
        message: `匹配到 ${distinctPids.size} 个不同商品，请补充 MSKU/SKU/FNSKU 或站点`,
        candidates: pool
      };
    }
  }

  if (q.productId) {
    const target = pool.find((r) => norm(r.product_id) === q.productId);
    if (!target) {
      return { status: "error", code: "PRODUCT_NOT_FOUND", message: "指定的 product_id 不存在或已停用" };
    }
    if (q.storeId && norm(target.store_id) !== q.storeId) {
      return { status: "error", code: "PRODUCT_IDENTITY_CONFLICT", message: "product_id 与店铺不匹配" };
    }
    if (q.asin && upper(target.asin) !== q.asin) {
      return { status: "error", code: "PRODUCT_IDENTITY_CONFLICT", message: "product_id 与 ASIN 不匹配" };
    }
    if (target.status && /disabled|inactive|停用/.test(target.status)) {
      return { status: "error", code: "PRODUCT_NOT_FOUND", message: "商品已停用" };
    }
    return { status: "ok", match: target, relation: describeProductRelation(target) };
  }

  // 非 product_id 查询：要求唯一记录，且不允许同一 ASIN 多 MSKU 被随意取第一条
  const uniqueById = new Map<string, ProductRecord>();
  for (const row of pool) {
    const key = norm(row.product_id) || `${storeScopeKey(row.integration_key, row.store_id)}::${upper(row.msku || row.sku || row.fnsku || row.asin)}::${pool.indexOf(row)}`;
    uniqueById.set(key, row);
  }
  if (uniqueById.size > 1) {
    return {
      status: "error",
      code: "PRODUCT_IDENTITY_MULTIPLE",
      message: "匹配到多条商品记录（同 ASIN 多 MSKU / 跨站点 / 父子体），请补充 MSKU、FNSKU 或 site",
      candidates: Array.from(uniqueById.values())
    };
  }
  const match = Array.from(uniqueById.values())[0];
  if (match.status && /disabled|inactive|停用/.test(match.status)) {
    return { status: "error", code: "PRODUCT_NOT_FOUND", message: "商品已停用" };
  }
  return { status: "ok", match, relation: describeProductRelation(match) };
}

/** 将 product_catalog 行映射为统一 ProductRecord */
export function fromCatalogRow(row: Record<string, unknown>): ProductRecord {
  return {
    product_id: norm(row.id),
    integration_key: norm(row.integration_key),
    store_id: norm(row.store_id),
    asin: norm(row.asin),
    sku: norm(row.sku),
    msku: norm(row.sku),
    fnsku: norm(row.fnsku),
    parent_product_id: norm(row.parent_id) || null,
    parent_asin: norm(row.parent_asin) || null,
    is_parent: row.node_type === "parent" ? true : row.node_type === "child" ? false : null,
    status: row.is_active === 0 ? "disabled" : "active"
  };
}

/* ------------------------------------------------------------------ */
/* 授权：业务主体 ↔ 连接 ↔ 店铺                                         */
/* ------------------------------------------------------------------ */

export type StoreBinding = {
  entity_id: string;
  entity_status?: string | null;
  integration_key: string;
  store_id: string;
  marketplace?: string | null;
  status?: string | null;
  connection_enabled?: number | boolean | null;
  connection_status?: string | null;
};

export type StoreAccessRequest = {
  entity_id: string;
  integration_key: string;
  store_id: string;
  marketplace?: string | null;
};

export type StoreAccessFailureCode =
  | "UNMAPPED_BUSINESS_ENTITY"
  | "BUSINESS_ENTITY_DISABLED"
  | "STORE_NOT_AUTHORIZED"
  | "STORE_BINDING_DISABLED"
  | "CONNECTION_DISABLED"
  | "SITE_NOT_AUTHORIZED";

export type StoreAccessResult =
  | { allowed: true; binding: StoreBinding }
  | { allowed: false; code: StoreAccessFailureCode; message: string };

export function evaluateStoreAuthorization(
  bindings: StoreBinding[],
  request: StoreAccessRequest
): StoreAccessResult {
  const entityId = norm(request.entity_id);
  const integrationKey = norm(request.integration_key);
  const storeId = norm(request.store_id);
  if (!entityId) {
    return { allowed: false, code: "UNMAPPED_BUSINESS_ENTITY", message: "缺少业务主体标识，禁止使用默认客户" };
  }
  const entityBindings = bindings.filter((b) => norm(b.entity_id) === entityId);
  if (entityBindings.length === 0) {
    return { allowed: false, code: "UNMAPPED_BUSINESS_ENTITY", message: "业务主体不存在或未登记" };
  }
  if (entityBindings.every((b) => (b.entity_status || "active") !== "active")) {
    return { allowed: false, code: "BUSINESS_ENTITY_DISABLED", message: "业务主体已停用" };
  }
  if (!integrationKey || !storeId) {
    return { allowed: false, code: "STORE_NOT_AUTHORIZED", message: "缺少连接或店铺标识，禁止使用默认店铺/连接" };
  }
  const candidates = entityBindings.filter(
    (b) => norm(b.integration_key) === integrationKey && norm(b.store_id) === storeId
  );
  if (candidates.length === 0) {
    return { allowed: false, code: "STORE_NOT_AUTHORIZED", message: "该店铺未授权给当前业务主体" };
  }
  const active = candidates.filter((b) => (b.status || "active") === "active");
  if (active.length === 0) {
    return { allowed: false, code: "STORE_BINDING_DISABLED", message: "店铺授权关系已停用" };
  }
  const market = upper(request.marketplace);
  const siteFiltered = market ? active.filter((b) => upper(b.marketplace) === market) : active;
  if (market && siteFiltered.length === 0) {
    return { allowed: false, code: "SITE_NOT_AUTHORIZED", message: "该站点未授权给当前业务主体" };
  }
  const chosen = siteFiltered.find((b) => b.connection_enabled !== 0 && b.connection_enabled !== false && (b.connection_status || "") !== "disabled");
  if (!chosen) {
    return { allowed: false, code: "CONNECTION_DISABLED", message: "对应连接凭证已停用或不可用" };
  }
  return { allowed: true, binding: chosen };
}

type D1Like = {
  prepare(sql: string): {
    bind(...args: unknown[]): { all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>; first<T = Record<string, unknown>>(): Promise<T | null> };
    all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  };
};

export async function listEntityBindings(db: D1Like, entityId: string): Promise<StoreBinding[]> {
  const res = await db
    .prepare(
      `SELECT b.entity_id, e.status AS entity_status, b.integration_key, b.store_id, b.marketplace, b.status,
              i.enabled AS connection_enabled, i.status AS connection_status
         FROM business_entity_stores b
         JOIN business_entities e ON e.id = b.entity_id
         LEFT JOIN integrations i ON i.key = b.integration_key
        WHERE b.entity_id = ?`
    )
    .bind(entityId)
    .all<StoreBinding>();
  return res.results ?? [];
}


export type StoreScopeResolution =
  | { ok: true; entity_id: string; integration_key: string; store_id: string; marketplace: string }
  | { ok: false; status: "unauthorized" | "identity_conflict" | "incomplete"; code: string; message: string };

async function listStoreBindingsByScope(db: D1Like, integrationKey: string, storeId: string): Promise<StoreBinding[]> {
  const res = await db
    .prepare(
      `SELECT b.entity_id, e.status AS entity_status, b.integration_key, b.store_id, b.marketplace, b.status,
              i.enabled AS connection_enabled, i.status AS connection_status
         FROM business_entity_stores b
         JOIN business_entities e ON e.id = b.entity_id
         LEFT JOIN integrations i ON i.key = b.integration_key
        WHERE b.integration_key = ? AND b.store_id = ?`
    )
    .bind(integrationKey, storeId)
    .all<StoreBinding>();
  return res.results ?? [];
}

/**
 * 服务端按连接+店铺解析授权业务主体：
 *  - 无映射：未授权；
 *  - 唯一有效映射：自动建立上下文（可缺省 entity_id）；
 *  - 多个有效映射且未指定 entity_id：identity_conflict，禁止默认取第一项；
 *  - 连接缺失/系统表缺失：fail-closed。
 */
export async function resolveStoreScope(
  db: D1Like,
  request: { entity_id?: string | null; integration_key?: string | null; store_id?: string | null; marketplace?: string | null }
): Promise<StoreScopeResolution> {
  const integrationKey = norm(request.integration_key);
  const storeId = norm(request.store_id);
  const requestedEntity = norm(request.entity_id);
  if (!integrationKey || !storeId) {
    return { ok: false, status: "incomplete", code: "CONNECTION_REQUIRED", message: "缺少连接或店铺标识，禁止默认使用未经确认的连接/店铺" };
  }
  let bindings: StoreBinding[];
  try {
    bindings = await listStoreBindingsByScope(db, integrationKey, storeId);
  } catch (e) {
    return { ok: false, status: "incomplete", code: "AUTH_SCHEMA_MISSING", message: "业务主体授权表尚未初始化或不可用，已拒绝访问" };
  }
  if (!bindings.length) {
    return { ok: false, status: "unauthorized", code: "UNMAPPED_BUSINESS_ENTITY", message: "该店铺未映射业务主体（客户），未授权" };
  }
  const entities = Array.from(new Set(bindings.map((b) => norm(b.entity_id)).filter(Boolean)));
  if (!requestedEntity && entities.length > 1) {
    return { ok: false, status: "identity_conflict", code: "BUSINESS_ENTITY_CONFLICT", message: "该店铺关联多个业务主体，请明确选择合法业务主体" };
  }
  const entityId = requestedEntity || entities[0];
  const evaluated = evaluateStoreAuthorization(bindings, {
    entity_id: entityId,
    integration_key: integrationKey,
    store_id: storeId,
    marketplace: request.marketplace || null
  });
  if (!evaluated.allowed) {
    if (evaluated.code === "CONNECTION_DISABLED") {
      return { ok: false, status: "incomplete", code: evaluated.code, message: evaluated.message };
    }
    return { ok: false, status: "unauthorized", code: evaluated.code, message: evaluated.message };
  }
  return {
    ok: true,
    entity_id: entityId,
    integration_key: integrationKey,
    store_id: storeId,
    marketplace: upper(evaluated.binding.marketplace || request.marketplace)
  };
}

export async function authorizeStoreAccess(
  db: D1Like,
  request: StoreAccessRequest
): Promise<StoreAccessResult> {
  const bindings = await listEntityBindings(db, norm(request.entity_id));
  return evaluateStoreAuthorization(bindings, request);
}

/**
 * 归属检查（只读）：列出 product_stores / product_catalog 中出现、但尚未映射到任何业务主体的店铺。
 * 不自动写入归属，仅输出检查结果供安全迁移决策。
 */
export async function auditUnmappedStores(db: D1Like): Promise<{
  mapped: Array<{ integration_key: string; store_id: string; entity_ids: string[] }>;
  unmapped: Array<{ integration_key: string; store_id: string; referenced_by: string[]; product_count: number }>;
}> {
  const mappings = await db
    .prepare(`SELECT entity_id, integration_key, store_id FROM business_entity_stores WHERE status = 'active'`)
    .all<{ entity_id: string; integration_key: string; store_id: string }>();
  const mappedMap = new Map<string, string[]>();
  for (const m of mappings.results ?? []) {
    const key = storeScopeKey(m.integration_key, m.store_id);
    const list = mappedMap.get(key) ?? [];
    if (!list.includes(m.entity_id)) list.push(m.entity_id);
    mappedMap.set(key, list);
  }

  const stores = await db
    .prepare(`SELECT integration_key, store_id FROM product_stores`)
    .all<{ integration_key: string; store_id: string }>();
  const catalogCounts = await db
    .prepare(`SELECT integration_key, store_id, COUNT(*) AS cnt FROM product_catalog GROUP BY integration_key, store_id`)
    .all<{ integration_key: string; store_id: string; cnt: number }>();
  const counts = new Map<string, number>();
  for (const c of catalogCounts.results ?? []) {
    counts.set(storeScopeKey(c.integration_key, c.store_id), Number(c.cnt))
  }

  const mapped: Array<{ integration_key: string; store_id: string; entity_ids: string[] }> = [];
  const unmapped: Array<{ integration_key: string; store_id: string; referenced_by: string[]; product_count: number }> = [];
  const seen = new Set<string>();
  for (const s of stores.results ?? []) {
    const key = storeScopeKey(s.integration_key, s.store_id);
    if (seen.has(key)) continue;
    seen.add(key);
    const entityIds = mappedMap.get(key);
    if (entityIds && entityIds.length > 0) {
      mapped.push({ integration_key: s.integration_key, store_id: s.store_id, entity_ids: entityIds });
    } else {
      unmapped.push({
        integration_key: s.integration_key,
        store_id: s.store_id,
        referenced_by: ["product_stores", "product_catalog"],
        product_count: counts.get(key) ?? 0
      });
    }
  }
  return { mapped, unmapped };
}
