/**
 * 产品资料库管理 API（管理员会话 + CSRF + 同源校验由上层统一处理）。
 * 同步只调用领星读取类工具，不触达任何写入能力。
 */
import * as products from "./products";
import type { Env } from "./types";
import { guardProductScope, guardStoreScope, listAuthorizedStoreKeys } from "./scope-auth";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
const ok = (data: Record<string, unknown>) => json({ success: true, ...data });
const fail = (status: number, code: string, message: string) => json({ success: false, code, message }, status);

export async function handleProductsApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const q = url.searchParams;

  if (path === "/api/products/overview" && method === "GET") {
    const allowed = await listAuthorizedStoreKeys(env);
    const allStores = await products.listStores(env);
    const stores = allStores.filter((s) => allowed.some((a) => a.store_id === s.store_id && a.integration_key === (s as any).integration_key));
    let stats: Record<string, number> = { parents: 0, children: 0, standalone: 0, pending: 0, products: 0, parent_with_fnsku: 0 };
    if (allowed.length) {
      try {
        const conds = allowed.map(() => "(integration_key = ? AND store_id = ?)").join(" OR ");
        const binds: unknown[] = [];
        allowed.forEach((a) => binds.push(a.integration_key, a.store_id));
        const row = await env.DB.prepare(
          `SELECT SUM(CASE WHEN node_type = 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS parents,
                  SUM(CASE WHEN node_type = 'child' AND is_active = 1 THEN 1 ELSE 0 END) AS children,
                  SUM(CASE WHEN node_type = 'standalone' AND is_active = 1 THEN 1 ELSE 0 END) AS standalone,
                  SUM(CASE WHEN node_type = 'pending' AND is_active = 1 THEN 1 ELSE 0 END) AS pending,
                  SUM(CASE WHEN node_type != 'parent' AND is_active = 1 THEN 1 ELSE 0 END) AS products,
                  SUM(CASE WHEN node_type = 'parent' AND is_active = 1 AND fnsku IS NOT NULL AND fnsku != '' THEN 1 ELSE 0 END) AS parent_with_fnsku
             FROM product_catalog WHERE (${conds})`
        ).bind(...binds).first<Record<string, number>>();
        stats = {
          parents: Number(row?.parents ?? 0), children: Number(row?.children ?? 0), standalone: Number(row?.standalone ?? 0),
          pending: Number(row?.pending ?? 0), products: Number(row?.products ?? 0), parent_with_fnsku: Number(row?.parent_with_fnsku ?? 0)
        };
      } catch { /* fail-closed stats remain zero */ }
    }
    return ok({
      stores,
      tags: await products.listTags(env),
      stats,
      integration: { key: products.INTEGRATION_KEY, name: "领星 MCP", source_tool: "erp_listing" }
    });
  }

  if (path === "/api/products/stores/refresh" && method === "POST") {
    try {
      const n = await products.refreshStores(env);
      return ok({ count: n, stores: await products.listStores(env) });
    } catch (e) {
      return fail(502, "STORE_REFRESH_FAILED", `店铺列表获取失败：${e instanceof Error ? e.message : "未知错误"}`);
    }
  }

  if (path === "/api/products/sync" && method === "POST") {
    let body: { store_id?: string; offset?: number; job_id?: string } = {};
    try {
      body = await request.json();
    } catch {
      return fail(400, "BAD_JSON", "请求体不是合法 JSON");
    }
    const storeId = (body.store_id || "").trim();
    if (!storeId) return fail(400, "STORE_REQUIRED", "缺少 store_id");
    const scopeBlocked = await guardStoreScope(env, request, { store_id: storeId });
    if (scopeBlocked) return scopeBlocked;
    const offset = Number(body.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && !body.job_id)) {
      return fail(400, "SYNC_OFFSET_INVALID", "分页位置或任务编号无效");
    }
    let jobId = body.job_id || "";
    try {
      if (offset === 0) jobId = await products.startSync(env, storeId);
      const progress = await products.syncBatch(env, storeId, offset, jobId);
      return ok({ progress });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "同步失败";
      if (jobId && msg !== "SYNC_JOB_MISMATCH") await products.failSync(env, storeId, jobId, msg);
      return fail(502, "SYNC_FAILED", `同步失败：${msg}`);
    }
  }

  if (path === "/api/products/tags" && method === "GET") {
    return ok({ tags: await products.listTags(env) });
  }

  if (path === "/api/products/tags" && method === "POST") {
    let body: { name?: string; color?: string } = {};
    try {
      body = await request.json();
    } catch {
      return fail(400, "BAD_JSON", "请求体不是合法 JSON");
    }
    const name = (body.name || "").trim();
    if (!name) return fail(400, "NAME_REQUIRED", "标签名称不能为空");
    if (name.length > 20) return fail(400, "NAME_TOO_LONG", "标签名称不超过 20 字");
    const color = /^#[0-9a-fA-F]{6}$/.test(body.color || "") ? (body.color as string) : "#2563eb";
    try {
      return ok({ tag: await products.createTag(env, name, color) });
    } catch {
      return fail(409, "TAG_EXISTS", "标签名称已存在");
    }
  }

  const tagMatch = path.match(/^\/api\/products\/tags\/([A-Za-z0-9_]+)$/);
  if (tagMatch) {
    const id = tagMatch[1];
    if (method === "PATCH" || method === "PUT") {
      let body: { name?: string; color?: string } = {};
      try {
        body = await request.json();
      } catch {
        return fail(400, "BAD_JSON", "请求体不是合法 JSON");
      }
      const name = (body.name || "").trim();
      if (!name) return fail(400, "NAME_REQUIRED", "标签名称不能为空");
      const color = /^#[0-9a-fA-F]{6}$/.test(body.color || "") ? (body.color as string) : "#2563eb";
      await products.updateTag(env, id, name, color);
      return ok({ updated: true });
    }
    if (method === "DELETE") {
      await products.deleteTag(env, id);
      return ok({ deleted: true });
    }
  }

  const childrenMatch = path.match(/^\/api\/products\/([A-Za-z0-9_]+)\/children$/);
  if (childrenMatch && method === "GET") {
    const pg = await guardProductScope(env, request, childrenMatch[1]);
    if (pg.blocked) return pg.blocked;
    const offset = Math.max(0, Number(q.get("offset") ?? 0));
    const limit = Math.min(200, Math.max(1, Number(q.get("limit") ?? 100)));
    return ok(await products.listChildren(env, childrenMatch[1], offset, limit));
  }

  const assignMatch = path.match(/^\/api\/products\/([A-Za-z0-9_]+)\/tags(?:\/([A-Za-z0-9_]+))?$/);
  if (assignMatch) {
    const productId = assignMatch[1];
    const tagId = assignMatch[2] || "";
    const product = await products.getProduct(env, productId);
    if (!product) return fail(404, "PRODUCT_NOT_FOUND", "产品不存在");
    const pg = await guardProductScope(env, request, productId);
    if (pg.blocked) return pg.blocked;
    if (method === "POST" && !tagId) {
      let body: { tag_id?: string } = {};
      try {
        body = await request.json();
      } catch {
        return fail(400, "BAD_JSON", "请求体不是合法 JSON");
      }
      if (!body.tag_id) return fail(400, "TAG_REQUIRED", "缺少 tag_id");
      await products.assignTag(env, productId, body.tag_id);
      return ok({ assigned: true });
    }
    if (method === "DELETE" && tagId) {
      await products.removeTag(env, productId, tagId);
      return ok({ removed: true });
    }
  }

  const detailMatch = path.match(/^\/api\/products\/([A-Za-z0-9_]+)$/);
  if (detailMatch && method === "GET") {
    const row = await products.getProduct(env, detailMatch[1]);
    if (!row) return fail(404, "PRODUCT_NOT_FOUND", "产品不存在");
    const pg = await guardProductScope(env, request, detailMatch[1]);
    if (pg.blocked) return pg.blocked;
    return ok({ product: row });
  }

  if (path === "/api/products" && method === "GET") {
    const storeId = (q.get("store_id") || "").trim();
    if (!storeId) return fail(400, "STORE_REQUIRED", "请先选择店铺");
    const scopeBlocked = await guardStoreScope(env, request, { store_id: storeId });
    if (scopeBlocked) return scopeBlocked;
    const offset = Math.max(0, Number(q.get("offset") ?? 0));
    const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 50)));
    const result = await products.listTopProducts(env, storeId, {
      q: q.get("q") || "",
      tagId: q.get("tag_id") || "",
      offset,
      limit
    });
    return ok(result);
  }

  return fail(404, "NOT_FOUND", "接口不存在");
}
