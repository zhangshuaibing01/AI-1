/**
 * 产品运营管理中心 API（管理员会话 + CSRF + 同源校验由 api.ts 统一处理）。
 */
import * as ops from "./operations";
import * as products from "./products";
import type { Env } from "./types";
import { guardProductScope, guardStoreScope } from "./scope-auth";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ok = (data: Record<string, unknown>) => json({ success: true, ...data });
const fail = (status: number, code: string, message: string) => json({ success: false, code, message }, status);

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  try {
    const b = await request.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    throw new Error("BAD_JSON");
  }
}

export async function handleOperationsApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const q = url.searchParams;

  async function guardProduct(productId: string): Promise<Response | null> {
    if (!productId) return fail(400, "PRODUCT_REQUIRED", "缺少 product_id");
    const pg = await guardProductScope(env, request, productId);
    return pg.blocked;
  }
  async function guardStore(storeId: string): Promise<Response | null> {
    if (!storeId) return fail(400, "STORE_REQUIRED", "缺少 store_id");
    return guardStoreScope(env, request, { store_id: storeId });
  }

  if (path === "/api/operations/product-options" && method === "GET") {
    const storeId = q.get("store_id") || "";
    if (!storeId) return ok({ items: [] });
    const sb = await guardStore(storeId); if (sb) return sb;
    const kw = (q.get("q") || "").trim();
    const like = `%${kw}%`;
    const { results } = await env.DB
      .prepare(
        `SELECT id, store_id, node_type, display_name, sku, asin, fnsku, parent_asin FROM product_catalog
         WHERE store_id = ? AND is_active = 1${kw ? " AND (display_name LIKE ? OR sku LIKE ? OR asin LIKE ? OR fnsku LIKE ?)" : ""}
         ORDER BY CASE node_type WHEN 'parent' THEN 0 WHEN 'standalone' THEN 1 WHEN 'child' THEN 2 ELSE 3 END, sku LIMIT 500`
      )
      .bind(storeId, ...(kw ? [like, like, like, like] : []))
      .all<Record<string, unknown>>();
    return ok({ items: results ?? [] });
  }

  if (path === "/api/operations/overview" && method === "GET") {
    return ok({
      stores: await products.listStores(env),
      tags: await products.listTags(env),
      event_types: ops.EVENT_TYPES,
      log_types: ops.LOG_TYPES,
      settings: await ops.getAutoSyncSettings(env),
      sync_jobs: await ops.listSyncJobs(env, 10)
    });
  }

  if (path === "/api/operations/settings") {
    if (method === "GET") return ok({ settings: await ops.getAutoSyncSettings(env) });
    if (method === "PATCH" || method === "PUT") {
      const b = await bodyOf(request);
      for (const key of ["auto_sync_enabled", "auto_sync_time", "auto_sync_timezone"]) {
        if (b[key] !== undefined) await ops.setSetting(env, key, String(b[key]));
      }
      return ok({ settings: await ops.getAutoSyncSettings(env) });
    }
  }

  if (path === "/api/operations/sync-jobs" && method === "GET") {
    return ok({ jobs: await ops.listSyncJobs(env, 30) });
  }

  if (path === "/api/operations/sync" && method === "POST") {
    const b = await bodyOf(request);
    if (String(b.scope) === "competitors") {
      try {
        const r = await ops.syncAllCompetitors(env);
        return ok({ result: r });
      } catch (e) {
        return fail(502, "COMPETITOR_SYNC_FAILED", e instanceof Error ? e.message : "竞品同步失败");
      }
    }
    const productId = String(b.product_id || "");
    if (!productId) return fail(400, "PRODUCT_REQUIRED", "缺少 product_id");
    const pb = await guardProduct(productId); if (pb) return pb;
    const forecast = await ops.computeForecast(env, productId, Number(b.period || 14));
    return ok({ forecast });
  }

  const nameMatch = path.match(/^\/api\/operations\/product\/([A-Za-z0-9_]+)\/name$/);
  if (nameMatch && (method === "PATCH" || method === "PUT")) {
    const b = await bodyOf(request);
    const pb = await guardProduct(nameMatch[1]); if (pb) return pb;
    try {
      await ops.updateDisplayName(env, nameMatch[1], String(b.name ?? ""));
      return ok({ updated: true, display_name: String(b.name ?? "").trim() || null });
    } catch (e) {
      return fail(400, "NAME_INVALID", e instanceof Error ? e.message : "品名保存失败");
    }
  }

  const detailMatch = path.match(/^\/api\/operations\/product\/([A-Za-z0-9_]+)$/);
  if (detailMatch && method === "GET") {
    const pb = await guardProduct(detailMatch[1]); if (pb) return pb;
    const period = Number(q.get("period") || 14);
    const detail = await ops.getProductDetail(env, detailMatch[1], period);
    if (!detail) return fail(404, "PRODUCT_NOT_FOUND", "产品不存在");
    return ok({ detail });
  }

  if (path === "/api/operations/calendar" && method === "GET") {
    const from = q.get("from") || "";
    const to = q.get("to") || from;
    if (q.get("store_id")) { const sb = await guardStore(q.get("store_id") as string); if (sb) return sb; }
    if (q.get("product_id")) { const pb = await guardProduct(q.get("product_id") as string); if (pb) return pb; }
    try {
      const items = await ops.listCalendar(env, {
        from,
        to,
        storeId: q.get("store_id") || undefined,
        productId: q.get("product_id") || undefined,
        tagId: q.get("tag_id") || undefined,
        types: (q.get("types") || "").split(",").filter(Boolean),
        includeCompetitor: q.get("competitor") !== "0"
      });
      return ok({ items, from, to });
    } catch (e) {
      return fail(400, "CALENDAR_QUERY_INVALID", e instanceof Error ? e.message : "查询失败");
    }
  }

  if (path === "/api/operations/calendar" && method === "POST") {
    const b = await bodyOf(request);
    const gb = b.product_id ? await guardProduct(String(b.product_id)) : await guardStore(String(b.store_id || ""));
    if (gb) return gb;
    try {
      const id = await ops.createEvent(env, {
        store_id: String(b.store_id || ""),
        product_id: String(b.product_id || ""),
        title: String(b.title || ""),
        event_type: String(b.event_type || "other"),
        start_date: String(b.start_date || ""),
        end_date: String(b.end_date || b.start_date || ""),
        status: String(b.status || "pending"),
        color: b.color ? String(b.color) : undefined,
        notes: b.notes ? String(b.notes) : undefined
      });
      return ok({ id });
    } catch (e) {
      return fail(400, "EVENT_INVALID", e instanceof Error ? e.message : "创建失败");
    }
  }

  const eventMatch = path.match(/^\/api\/operations\/calendar\/([A-Za-z0-9_]+)$/);
  if (eventMatch) {
    if (method === "PATCH" || method === "PUT") {
      try {
        await ops.updateEvent(env, eventMatch[1], await bodyOf(request));
        return ok({ updated: true });
      } catch (e) {
        return fail(400, "EVENT_UPDATE_FAILED", e instanceof Error ? e.message : "更新失败");
      }
    }
    if (method === "DELETE") {
      await ops.deleteEvent(env, eventMatch[1]);
      return ok({ deleted: true });
    }
  }

  if (path === "/api/operations/price-plans" && method === "GET") {
    const productId = q.get("product_id") || "";
    if (!productId) return fail(400, "PRODUCT_REQUIRED", "缺少 product_id");
    const pb = await guardProduct(productId); if (pb) return pb;
    const { results } = await env.DB.prepare("SELECT * FROM product_price_plans WHERE product_id=? ORDER BY start_date DESC").bind(productId).all();
    return ok({ items: results ?? [] });
  }

  if (path === "/api/operations/price-plans" && method === "POST") {
    const b = await bodyOf(request);
    const gb = b.product_id ? await guardProduct(String(b.product_id)) : await guardStore(String(b.store_id || ""));
    if (gb) return gb;
    try {
      const r = await ops.createPricePlan(env, {
        store_id: String(b.store_id || ""),
        product_id: String(b.product_id || ""),
        start_date: String(b.start_date || ""),
        end_date: String(b.end_date || ""),
        price: Number(b.price || 0),
        currency: String(b.currency || "USD"),
        price_type: String(b.price_type || "listing"),
        notes: b.notes ? String(b.notes) : undefined
      });
      return ok({ id: r.id, conflicts: r.conflicts });
    } catch (e) {
      return fail(400, "PRICE_PLAN_INVALID", e instanceof Error ? e.message : "创建失败");
    }
  }

  const planMatch = path.match(/^\/api\/operations\/price-plans\/([A-Za-z0-9_]+)$/);
  if (planMatch) {
    if (method === "PATCH" || method === "PUT") {
      await ops.updatePricePlan(env, planMatch[1], await bodyOf(request));
      return ok({ updated: true });
    }
    if (method === "DELETE") {
      await ops.deletePricePlan(env, planMatch[1]);
      return ok({ deleted: true });
    }
  }

  if (path === "/api/operations/logs" && method === "GET") {
    const productId = q.get("product_id") || "";
    if (!productId) return fail(400, "PRODUCT_REQUIRED", "缺少 product_id");
    const pb = await guardProduct(productId); if (pb) return pb;
    return ok({ items: await ops.listLogs(env, productId, Number(q.get("limit") || 50)) });
  }

  if (path === "/api/operations/logs" && method === "POST") {
    const b = await bodyOf(request);
    const gb = b.product_id ? await guardProduct(String(b.product_id)) : await guardStore(String(b.store_id || ""));
    if (gb) return gb;
    try {
      const id = await ops.createLog(env, {
        store_id: String(b.store_id || ""),
        product_id: String(b.product_id || ""),
        op_at: b.op_at ? String(b.op_at) : undefined,
        title: String(b.title || ""),
        op_type: String(b.op_type || "other"),
        description: b.description ? String(b.description) : undefined,
        reason: b.reason ? String(b.reason) : undefined,
        before_state: b.before_state ? String(b.before_state) : undefined,
        after_state: b.after_state ? String(b.after_state) : undefined,
        follow_up: b.follow_up ? String(b.follow_up) : undefined,
        source: String(b.source || "manual")
      });
      return ok({ id });
    } catch (e) {
      return fail(400, "LOG_INVALID", e instanceof Error ? e.message : "创建失败");
    }
  }

  const revMatch = path.match(/^\/api\/operations\/logs\/([A-Za-z0-9_]+)\/revisions$/);
  if (revMatch && method === "GET") {
    return ok({ items: await ops.getLogRevisions(env, revMatch[1]) });
  }

  const logMatch = path.match(/^\/api\/operations\/logs\/([A-Za-z0-9_]+)$/);
  if (logMatch) {
    if (method === "PATCH" || method === "PUT") {
      try {
        await ops.updateLog(env, logMatch[1], await bodyOf(request));
        return ok({ updated: true });
      } catch (e) {
        return fail(400, "LOG_UPDATE_FAILED", e instanceof Error ? e.message : "更新失败");
      }
    }
    if (method === "DELETE") {
      await ops.deleteLog(env, logMatch[1]);
      return ok({ deleted: true });
    }
  }

  const invHistoryMatch = path.match(/^\/api\/operations\/inventory\/([A-Za-z0-9_]+)\/history$/);
  if (invHistoryMatch && method === "GET") {
    const pb = await guardProduct(invHistoryMatch[1]); if (pb) return pb;
    return ok({ items: await ops.inventoryHistory(env, invHistoryMatch[1], Number(q.get("days") || 30)) });
  }

  const invMatch = path.match(/^\/api\/operations\/inventory\/([A-Za-z0-9_]+)$/);
  if (invMatch && method === "GET") {
    const pb = await guardProduct(invMatch[1]); if (pb) return pb;
    return ok({ forecast: await ops.computeForecast(env, invMatch[1], Number(q.get("period") || 14)) });
  }

  if (path === "/api/operations/competitors" && method === "GET") {
    const productId = q.get("product_id") || "";
    if (!productId) return fail(400, "PRODUCT_REQUIRED", "缺少 product_id");
    const pb = await guardProduct(productId); if (pb) return pb;
    return ok({ items: await ops.listCompetitors(env, productId) });
  }

  if (path === "/api/operations/competitors" && method === "POST") {
    const b = await bodyOf(request);
    const gb = b.product_id ? await guardProduct(String(b.product_id)) : await guardStore(String(b.store_id || ""));
    if (gb) return gb;
    try {
      const r = await ops.addCompetitor(env, {
        asin: String(b.asin || ""),
        marketplace: b.marketplace ? String(b.marketplace) : undefined,
        country_code: b.country_code ? String(b.country_code) : undefined,
        note_name: b.note_name ? String(b.note_name) : undefined,
        product_id: b.product_id ? String(b.product_id) : undefined,
        store_id: b.store_id ? String(b.store_id) : undefined,
        note: b.note ? String(b.note) : undefined
      });
      return ok(r);
    } catch (e) {
      return fail(400, "COMPETITOR_INVALID", e instanceof Error ? e.message : "添加失败");
    }
  }

  const compHistoryMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)\/history$/);
  if (compHistoryMatch && method === "GET") {
    if (q.get("product_id")) { const pb = await guardProduct(q.get("product_id") as string); if (pb) return pb; }
    return ok({ history: await ops.competitorHistory(env, compHistoryMatch[1], Number(q.get("days") || 30), q.get("product_id") || "") });
  }

  const compSyncMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)\/sync$/);
  if (compSyncMatch && method === "POST") {
    try {
      return ok({ result: await ops.syncCompetitor(env, compSyncMatch[1]) });
    } catch (e) {
      return fail(502, "COMPETITOR_SYNC_FAILED", e instanceof Error ? e.message : "同步失败");
    }
  }

  const compUnlinkMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)\/unlink$/);
  if (compUnlinkMatch && method === "POST") {
    const b = await bodyOf(request);
    const linkId = String(b.link_id || "");
    if (!linkId) return fail(400, "LINK_REQUIRED", "缺少 link_id");
    await ops.unlinkCompetitor(env, linkId);
    return ok({ unlinked: true });
  }

  const compObsMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)\/observations$/);
  if (compObsMatch && method === "POST") {
    const b = await bodyOf(request);
    try {
      return ok(await ops.recordCompetitorObservation(env, compObsMatch[1], {
        price: b.price == null || b.price === "" ? null : Number(b.price),
        currency: b.currency ? String(b.currency) : undefined,
        price_type: b.price_type ? String(b.price_type) : undefined,
        rating: b.rating == null || b.rating === "" ? null : Number(b.rating),
        reviews: b.reviews == null || b.reviews === "" ? null : Number(b.reviews),
        observed_at: b.observed_at ? String(b.observed_at) : undefined,
        activity_type: b.activity_type ? String(b.activity_type) : undefined,
        activity_description: b.activity_description ? String(b.activity_description) : undefined,
        discount: b.discount ? String(b.discount) : undefined
      }));
    } catch (e) {
      return fail(400, "COMPETITOR_OBSERVATION_FAILED", e instanceof Error ? e.message : "保存失败");
    }
  }

  const compActivityMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)\/activities$/);
  if (compActivityMatch && method === "POST") {
    const b = await bodyOf(request);
    b.competitor_id = compActivityMatch[1];
    try {
      return ok({ id: await ops.createCompetitorActivity(env, b) });
    } catch (e) {
      return fail(400, "ACTIVITY_INVALID", e instanceof Error ? e.message : "创建失败");
    }
  }

  const compMatch = path.match(/^\/api\/operations\/competitors\/([A-Za-z0-9_]+)$/);
  if (compMatch && (method === "PATCH" || method === "PUT")) {
    const b = await bodyOf(request);
    await ops.updateCompetitor(env, compMatch[1], {
      note_name: b.note_name !== undefined ? String(b.note_name) : undefined,
      status: b.status !== undefined ? String(b.status) : undefined,
      note: b.note !== undefined ? String(b.note) : undefined,
      link_id: b.link_id !== undefined ? String(b.link_id) : undefined
    });
    return ok({ updated: true });
  }

  return fail(404, "NOT_FOUND", "接口不存在");
}
