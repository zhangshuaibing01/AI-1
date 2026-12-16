/**
 * 产品资料库：从领星 MCP 读取多店铺 Listing，整理为 店铺 → 父 ASIN → 子 ASIN。
 * 只使用读取类工具（erp_listing / amazon_marketplace_store_options），不调用任何写入工具。
 */
import { sha256Hex } from "./crypto";
import { callUpstream } from "./gateway";
import { captureListingMetrics } from "./operations";
import type { Env } from "./types";

export const INTEGRATION_KEY = "lingxing-mcp";
const PAGE_SIZE = 200;

/* ------------------------------ 类型 ------------------------------ */

export interface StoreRow {
  id: string;
  integration_key: string;
  store_id: string;
  store_name: string;
  marketplace_id: string | null;
  country_code: string | null;
  seller_id: string | null;
  product_count: number;
  parent_count: number;
  last_synced_at: string | null;
  sync_status: string;
  last_error: string | null;
}

export interface ProductRow {
  id: string;
  integration_key: string;
  store_id: string;
  record_key: string;
  node_type: string;
  parent_asin: string | null;
  asin: string | null;
  sku: string | null;
  fnsku: string | null;
  display_name: string | null;
  parent_id: string | null;
  upstream_id: string | null;
  is_active: number;
  first_seen_at: string;
  last_seen_at: string;
}

export interface TagRow {
  id: string;
  name: string;
  color: string;
}

export interface ListingRow {
  msku?: string;
  asin?: string;
  parent_asin?: string;
  fnsku?: string;
  product_id?: number | string;
  status_text?: string;
  [key: string]: unknown;
}

/* --------------------------- 基础工具 --------------------------- */

export function nowIso(): string {
  return new Date().toISOString();
}

export async function productId(integrationKey: string, storeId: string, recordKey: string): Promise<string> {
  const h = await sha256Hex(`${integrationKey}|${storeId}|${recordKey}`);
  return `pc_${h.slice(0, 24)}`;
}

export function classifyListing(row: ListingRow): {
  nodeType: "child" | "standalone" | "pending";
  parentAsin: string | null;
} {
  const asin = (row.asin || "").trim();
  const parent = (row.parent_asin || "").trim();
  if (!parent) return { nodeType: "pending", parentAsin: null };
  if (parent === asin) return { nodeType: "standalone", parentAsin: parent };
  return { nodeType: "child", parentAsin: parent };
}

export function recordKeyOf(row: ListingRow): string | null {
  const msku = (row.msku || "").trim();
  if (msku) return `msku:${msku}`;
  const asin = (row.asin || "").trim();
  const fnsku = (row.fnsku || "").trim();
  if (asin && fnsku) return `asin:${asin}:fnsku:${fnsku}`;
  return null;
}

/* --------------------------- 上游读取 --------------------------- */

function extractText(result: unknown): string {
  const content = (result as { content?: unknown })?.content;
  if (!Array.isArray(content)) return "";
  let out = "";
  for (const item of content) {
    const t = (item as { text?: unknown })?.text;
    if (typeof t === "string") out += t;
  }
  return out;
}

export async function fetchStores(env: Env): Promise<
  { storeId: string; storeName: string; marketplaceId: string; country: string; sellerId: string }[]
> {
  const res = await callUpstream(env, INTEGRATION_KEY, "action", {
    toolId: "amazon_marketplace_store_options",
    params: {}
  });
  if (!res.ok || !res.result) throw new Error("STORE_LIST_UPSTREAM_FAILED");
  const parsed = JSON.parse(extractText(res.result)) as {
    code?: number;
    data?: { data?: { marketplace_store_list?: { store_list?: Record<string, unknown>[] }[] } };
  };
  if (parsed.code !== 1) throw new Error("STORE_LIST_UPSTREAM_ERROR");
  const groups = parsed.data?.data?.marketplace_store_list ?? [];
  const out: { storeId: string; storeName: string; marketplaceId: string; country: string; sellerId: string }[] = [];
  for (const g of groups) {
    for (const s of g.store_list ?? []) {
      const storeId = String(s.store_id ?? "").trim();
      if (!storeId) continue;
      out.push({
        storeId,
        storeName: String(s.store_name ?? storeId),
        marketplaceId: String(s.marketplace_id ?? ""),
        country: String(s.country_code ?? ""),
        sellerId: String(s.seller_id ?? "")
      });
    }
  }
  return out;
}

export async function refreshStores(env: Env): Promise<number> {
  const stores = await fetchStores(env);
  const ts = nowIso();
  const stmts = stores.map((s) =>
    env.DB.prepare(
      `INSERT INTO product_stores (id, integration_key, store_id, store_name, marketplace_id, country_code, seller_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (integration_key, store_id) DO UPDATE SET
         store_name = excluded.store_name,
         marketplace_id = excluded.marketplace_id,
         country_code = excluded.country_code,
         seller_id = excluded.seller_id,
         updated_at = excluded.updated_at`
    ).bind(
      `ps_${s.storeId}`,
      INTEGRATION_KEY,
      s.storeId,
      s.storeName,
      s.marketplaceId,
      s.country,
      s.sellerId,
      ts,
      ts
    )
  );
  if (stmts.length) await env.DB.batch(stmts);
  return stores.length;
}

export async function listStores(env: Env): Promise<StoreRow[]> {
  const { results } = await env.DB
    .prepare("SELECT * FROM product_stores WHERE integration_key = ? ORDER BY store_name")
    .bind(INTEGRATION_KEY)
    .all<StoreRow>();
  return results ?? [];
}

/* --------------------------- 同步 --------------------------- */

export interface SyncProgress {
  store_id: string;
  job_id: string;
  offset: number;
  total: number;
  processed: number;
  done: boolean;
}

async function upsertListing(env: Env, storeId: string, row: ListingRow, ts: string): Promise<void> {
  const key = recordKeyOf(row);
  if (!key) return;
  const { nodeType, parentAsin } = classifyListing(row);
  const asin = (row.asin || "").trim() || null;
  const sku = (row.msku || "").trim() || null;
  const fnsku = (row.fnsku || "").trim() || null;
  const upstreamId = row.product_id != null ? String(row.product_id) : null;
  const id = await productId(INTEGRATION_KEY, storeId, key);

  let parentId: string | null = null;
  if (nodeType === "child" && parentAsin) {
    const pKey = `parent:${parentAsin}`;
    parentId = await productId(INTEGRATION_KEY, storeId, pKey);
    await env.DB
      .prepare(
        `INSERT INTO product_catalog (id, integration_key, store_id, record_key, node_type, parent_asin, asin, sku, fnsku, parent_id, upstream_id, is_synthetic, is_active, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, 'parent', ?, ?, NULL, NULL, NULL, NULL, 1, 1, ?, ?)
         ON CONFLICT (integration_key, store_id, record_key) DO UPDATE SET
           node_type = 'parent', parent_asin = excluded.parent_asin, asin = excluded.asin,
           sku = NULL, fnsku = NULL, is_synthetic = 1, is_active = 1, last_seen_at = excluded.last_seen_at`
      )
      .bind(parentId, INTEGRATION_KEY, storeId, pKey, parentAsin, parentAsin, ts, ts)
      .run();
  }

  await env.DB
    .prepare(
      `INSERT INTO product_catalog (id, integration_key, store_id, record_key, node_type, parent_asin, asin, sku, fnsku, parent_id, upstream_id, is_synthetic, is_active, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
       ON CONFLICT (integration_key, store_id, record_key) DO UPDATE SET
         node_type = excluded.node_type,
         parent_asin = excluded.parent_asin,
         asin = excluded.asin,
         sku = excluded.sku,
         fnsku = excluded.fnsku,
         parent_id = excluded.parent_id,
         upstream_id = excluded.upstream_id,
         is_synthetic = 0,
         is_active = 1,
         last_seen_at = excluded.last_seen_at`
    )
    .bind(id, INTEGRATION_KEY, storeId, key, nodeType, parentAsin, asin, sku, fnsku, parentId, upstreamId, ts, ts)
    .run();

  // 真实 Listing 记录指标；采集失败不影响产品档案同步。
  try {
    await captureListingMetrics(env, storeId, id, row as unknown as Parameters<typeof captureListingMetrics>[3], ts);
  } catch {
    // 指标采集失败不影响产品档案同步
  }
}

export async function startSync(env: Env, storeId: string): Promise<string> {
  const id = `psj_${(await sha256Hex(`${storeId}|${Date.now()}`)).slice(0, 16)}`;
  await env.DB
    .prepare(
      `INSERT INTO product_sync_jobs (id, integration_key, store_id, status, total, processed, started_at)
       VALUES (?, ?, ?, 'running', 0, 0, ?)`
    )
    .bind(id, INTEGRATION_KEY, storeId, nowIso())
    .run();
  await env.DB
    .prepare("UPDATE product_stores SET sync_status = 'syncing', last_error = NULL, updated_at = ? WHERE integration_key = ? AND store_id = ?")
    .bind(nowIso(), INTEGRATION_KEY, storeId)
    .run();
  return id;
}

// Validate the entire page before updating any product or deactivating old rows.
export function validateListingPage(store: string, offset: number, limit: number,
  page?: { total?: unknown; list?: ListingRow[] }, expected?: number) {
  const rows = page?.list;
  const count = page?.total;
  const total = typeof count === "string" && /^\d+$/.test(count) ? Number(count) : count;
  if (!Array.isArray(rows) || !Number.isSafeInteger(offset) || offset < 0 ||
      typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 ||
      rows.length > limit || !rows.length || offset + rows.length > total ||
      (offset > 0 && expected !== total)) throw Error("SYNC_PAGE_INCOMPLETE");
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row || !store.trim() || ![row.store_id, row.sid].filter(v => v !== undefined)
      .every(v => (typeof v === "string" || typeof v === "number") && String(v) === store)
      || row.store_id === undefined) throw Error("SYNC_STORE_MISMATCH");
    const key = recordKeyOf(row);
    if (!key || keys.has(key)) throw Error("SYNC_IDENTITY_AMBIGUOUS");
    keys.add(key);
  }
  return { rows, total };
}

export async function syncBatch(env: Env, storeId: string, offset: number, jobId: string, limit = PAGE_SIZE): Promise<SyncProgress> {
  const job = await env.DB.prepare(
    "SELECT total FROM product_sync_jobs WHERE id=? AND integration_key=? AND store_id=? AND processed=? AND status='running'"
  ).bind(jobId, INTEGRATION_KEY, storeId, offset).first<{total:number}>();
  if (!job) throw Error("SYNC_JOB_MISMATCH");
  const res = await callUpstream(env, INTEGRATION_KEY, "action", {
    toolId: "erp_listing",
    params: { offset, length: limit, pvi_ids: "", sids: storeId }
  });
  if (!res.ok || !res.result) throw new Error("UPSTREAM_PAGE_FAILED");
  const parsed = JSON.parse(extractText(res.result)) as {
    code?: number;
    msg?: string;
    data?: { data?: { total?: number; list?: ListingRow[] } };
  };
  if (parsed.code !== 1) throw new Error(`UPSTREAM_ERROR_${parsed.code ?? "UNKNOWN"}`);
  const {rows,total} = validateListingPage(storeId, offset, limit, parsed.data?.data, job.total);
  const ts = nowIso();
  for (const row of rows) {
    await upsertListing(env, storeId, row, ts);
  }
  const processed = offset + rows.length;
  const done = processed === total;

  await env.DB
    .prepare("UPDATE product_sync_jobs SET total = ?, processed = ? WHERE id = ?")
    .bind(total, processed, jobId)
    .run();

  if (done) {
    await finalizeSync(env, storeId, jobId, total);
  }
  return { store_id: storeId, job_id: jobId, offset: processed, total, processed, done };
}

async function finalizeSync(env: Env, storeId: string, jobId: string, total: number): Promise<void> {
  const job = await env.DB.prepare("SELECT started_at FROM product_sync_jobs WHERE id = ?").bind(jobId).first<{ started_at: string }>();
  if (!job) throw Error("SYNC_JOB_MISMATCH");
  const startedAt = job.started_at;
  const seen = await env.DB.prepare(
    "SELECT COUNT(*) n FROM product_catalog WHERE integration_key=? AND store_id=? AND node_type!='parent' AND last_seen_at>=?"
  ).bind(INTEGRATION_KEY,storeId,startedAt).first<{n:number}>();
  if (seen?.n !== total) throw Error("SYNC_COUNT_MISMATCH");
  await env.DB.batch([
    env.DB
      .prepare(
        "UPDATE product_catalog SET is_active = 0 WHERE integration_key = ? AND store_id = ? AND last_seen_at < ?"
      )
      .bind(INTEGRATION_KEY, storeId, startedAt),
    env.DB
      .prepare(
        "UPDATE product_catalog SET is_active = 0 WHERE integration_key = ? AND store_id = ? AND node_type = 'parent' AND id NOT IN (SELECT DISTINCT parent_id FROM product_catalog WHERE integration_key = ? AND store_id = ? AND parent_id IS NOT NULL AND is_active = 1)"
      )
      .bind(INTEGRATION_KEY, storeId, INTEGRATION_KEY, storeId)
  ]);
  const counts = await env.DB
    .prepare(
      `SELECT
         SUM(CASE WHEN node_type != 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS products,
         SUM(CASE WHEN node_type = 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS parents
       FROM product_catalog WHERE integration_key = ? AND store_id = ?`
    )
    .bind(INTEGRATION_KEY, storeId)
    .first<{ products: number; parents: number }>();
  const finished = nowIso();
  await env.DB.batch([
    env.DB
      .prepare("UPDATE product_stores SET product_count = ?, parent_count = ?, last_synced_at = ?, sync_status = 'idle', last_error = NULL, updated_at = ? WHERE integration_key = ? AND store_id = ?")
      .bind(counts?.products ?? 0, counts?.parents ?? 0, finished, finished, INTEGRATION_KEY, storeId),
    env.DB.prepare("UPDATE product_sync_jobs SET status = 'completed', finished_at = ? WHERE id = ?").bind(finished, jobId)
  ]);
}

export async function failSync(env: Env, storeId: string, jobId: string, error: string): Promise<void> {
  const ts = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE product_sync_jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").bind(error.slice(0, 200), ts, jobId),
    env.DB
      .prepare("UPDATE product_stores SET sync_status = 'error', last_error = ?, updated_at = ? WHERE integration_key = ? AND store_id = ?")
      .bind(error.slice(0, 200), ts, INTEGRATION_KEY, storeId)
  ]);
}

/* --------------------------- 查询 --------------------------- */

export interface ProductListItem extends ProductRow {
  child_count: number;
  tags: TagRow[];
}

async function attachTags(env: Env, rows: ProductRow[]): Promise<Map<string, TagRow[]>> {
  const map = new Map<string, TagRow[]>();
  if (!rows.length) return map;
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");
  const { results } = await env.DB
    .prepare(
      `SELECT a.product_id, t.id, t.name, t.color FROM product_tag_assignments a
       JOIN product_tags t ON t.id = a.tag_id WHERE a.product_id IN (${placeholders})`
    )
    .bind(...ids)
    .all<{ product_id: string; id: string; name: string; color: string }>();
  for (const r of results ?? []) {
    const arr = map.get(r.product_id) ?? [];
    arr.push({ id: r.id, name: r.name, color: r.color });
    map.set(r.product_id, arr);
  }
  return map;
}

export async function listTopProducts(
  env: Env,
  storeId: string,
  opts: { q?: string; tagId?: string; offset: number; limit: number }
): Promise<{ items: ProductListItem[]; total: number }> {
  const where: string[] = ["c.integration_key = ?", "c.store_id = ?", "c.is_active = 1", "c.node_type IN ('parent','standalone','pending')"];
  const binds: unknown[] = [INTEGRATION_KEY, storeId];
  const q = (opts.q || "").trim();
  if (q) {
    where.push(
      "(c.display_name LIKE ? OR c.sku LIKE ? OR c.asin LIKE ? OR c.fnsku LIKE ? OR EXISTS (SELECT 1 FROM product_catalog k WHERE k.parent_id = c.id AND k.store_id = c.store_id AND k.integration_key = c.integration_key AND k.is_active = 1 AND (k.display_name LIKE ? OR k.sku LIKE ? OR k.asin LIKE ? OR k.fnsku LIKE ?)))"
    );
    const like = `%${q}%`;
    binds.push(like, like, like, like, like, like, like, like);
  }
  if (opts.tagId) {
    where.push("EXISTS (SELECT 1 FROM product_tag_assignments a WHERE a.product_id = c.id AND a.tag_id = ?)");
    binds.push(opts.tagId);
  }
  const whereSql = where.join(" AND ");
  const totalRow = await env.DB
    .prepare(`SELECT COUNT(*) AS n FROM product_catalog c WHERE ${whereSql}`)
    .bind(...binds)
    .first<{ n: number }>();
  const { results } = await env.DB
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM product_catalog k WHERE k.parent_id = c.id AND k.store_id = c.store_id AND k.integration_key = c.integration_key AND k.is_active = 1) AS child_count
       FROM product_catalog c WHERE ${whereSql}
       ORDER BY CASE c.node_type WHEN 'parent' THEN 0 WHEN 'standalone' THEN 1 ELSE 2 END, c.asin
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, opts.limit, opts.offset)
    .all<ProductRow & { child_count: number }>();
  const rows = results ?? [];
  const tagMap = await attachTags(env, rows);
  return {
    items: rows.map((r) => ({ ...r, tags: tagMap.get(r.id) ?? [] })),
    total: totalRow?.n ?? 0
  };
}

export async function listChildren(env: Env, parentId: string, offset: number, limit: number): Promise<{ items: ProductListItem[]; total: number }> {
  const scope = `FROM product_catalog c JOIN product_catalog p ON p.id = c.parent_id
    AND p.store_id = c.store_id AND p.integration_key = c.integration_key
    WHERE p.id = ? AND p.is_active = 1 AND c.is_active = 1 AND p.node_type = 'parent' AND c.node_type = 'child'`;
  const totalRow = await env.DB
    .prepare(`SELECT COUNT(*) AS n ${scope}`)
    .bind(parentId)
    .first<{ n: number }>();
  const { results } = await env.DB
    .prepare(`SELECT c.* ${scope} ORDER BY c.sku, c.id LIMIT ? OFFSET ?`)
    .bind(parentId, limit, offset)
    .all<ProductRow>();
  const rows = results ?? [];
  const tagMap = await attachTags(env, rows);
  return { items: rows.map((r) => ({ ...r, child_count: 0, tags: tagMap.get(r.id) ?? [] })), total: totalRow?.n ?? 0 };
}

export async function getProduct(env: Env, id: string): Promise<ProductRow | null> {
  return await env.DB.prepare("SELECT * FROM product_catalog WHERE id = ?").bind(id).first<ProductRow>();
}

/* --------------------------- 标签 --------------------------- */

export async function listTags(env: Env): Promise<TagRow[]> {
  const { results } = await env.DB.prepare("SELECT id, name, color FROM product_tags ORDER BY created_at").all<TagRow>();
  return results ?? [];
}

export async function createTag(env: Env, name: string, color: string): Promise<TagRow> {
  const id = `tag_${(await sha256Hex(`${name}|${Date.now()}`)).slice(0, 12)}`;
  await env.DB
    .prepare("INSERT INTO product_tags (id, name, color, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, name, color, nowIso())
    .run();
  return { id, name, color };
}

export async function updateTag(env: Env, id: string, name: string, color: string): Promise<void> {
  await env.DB.prepare("UPDATE product_tags SET name = ?, color = ? WHERE id = ?").bind(name, color, id).run();
}

export async function deleteTag(env: Env, id: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM product_tag_assignments WHERE tag_id = ?").bind(id),
    env.DB.prepare("DELETE FROM product_tags WHERE id = ?").bind(id)
  ]);
}

export async function assignTag(env: Env, productIdValue: string, tagId: string): Promise<void> {
  const id = `pta_${(await sha256Hex(`${productIdValue}|${tagId}`)).slice(0, 16)}`;
  await env.DB
    .prepare(
      "INSERT INTO product_tag_assignments (id, product_id, tag_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(product_id, tag_id) DO NOTHING"
    )
    .bind(id, productIdValue, tagId, nowIso())
    .run();
}

export async function removeTag(env: Env, productIdValue: string, tagId: string): Promise<void> {
  await env.DB
    .prepare("DELETE FROM product_tag_assignments WHERE product_id = ? AND tag_id = ?")
    .bind(productIdValue, tagId)
    .run();
}

/* --------------------------- 统计 --------------------------- */

export async function stats(env: Env): Promise<Record<string, number>> {
  const row = await env.DB
    .prepare(
      `SELECT
        SUM(CASE WHEN node_type = 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS parents,
        SUM(CASE WHEN node_type = 'child' AND is_active = 1 THEN 1 ELSE 0 END) AS children,
        SUM(CASE WHEN node_type = 'standalone' AND is_active = 1 THEN 1 ELSE 0 END) AS standalone,
        SUM(CASE WHEN node_type = 'pending' AND is_active = 1 THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN node_type != 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS products,
        SUM(CASE WHEN node_type = 'parent' AND is_active = 1 AND fnsku IS NOT NULL AND fnsku != '' THEN 1 ELSE 0 END) AS parent_with_fnsku
       FROM product_catalog WHERE integration_key = ?`
    )
    .bind(INTEGRATION_KEY)
    .first<Record<string, number>>();
  return {
    parents: Number(row?.parents ?? 0),
    children: Number(row?.children ?? 0),
    standalone: Number(row?.standalone ?? 0),
    pending: Number(row?.pending ?? 0),
    products: Number(row?.products ?? 0),
    parent_with_fnsku: Number(row?.parent_with_fnsku ?? 0)
  };
}
