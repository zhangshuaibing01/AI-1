/**
 * 服务端请求授权范围校验：供产品、运营、情报等店铺/商品数据 API 强制使用。
 * 不信任前端默认项：缺少连接/店铺或在多业务主体下未明确选择主体一律拒绝。
 */
import { resolveStoreScope } from "./business-identity";
import type { Env } from "./types";

export type ResolvedScope =
  | { ok: true; entity_id: string; integration_key: string; store_id: string; marketplace: string }
  | { ok: false; status: "unauthorized" | "identity_conflict" | "incomplete"; code: string; message: string };

function failJson(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ success: false, code, message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export async function resolveRequestStoreScope(
  env: Env,
  request: Request,
  input: { store_id?: string | null; integration_key?: string | null; marketplace?: string | null }
): Promise<ResolvedScope> {
  const storeId = String(input.store_id || "").trim();
  if (!storeId) {
    return { ok: false, status: "incomplete", code: "STORE_REQUIRED", message: "缺少 store_id，禁止使用默认店铺" };
  }
  let integrationKey = String(input.integration_key || request.headers.get("x-ai1-integration-key") || "").trim();
  let marketplace = String(input.marketplace || request.headers.get("x-ai1-marketplace") || "").trim();
  if (!integrationKey || !marketplace) {
    try {
      const row = await env.DB.prepare(
        "SELECT integration_key, marketplace_id, country_code FROM product_stores WHERE store_id = ? LIMIT 1"
      ).bind(storeId).first<{ integration_key?: string; marketplace_id?: string; country_code?: string }>();
      if (!integrationKey && row?.integration_key) integrationKey = String(row.integration_key).trim();
      if (!marketplace && row) marketplace = String(row.marketplace_id || row.country_code || "").trim();
    } catch {
      // 后续 resolveStoreScope 会按 fail-closed 处理
    }
  }
  if (!integrationKey) {
    return { ok: false, status: "incomplete", code: "CONNECTION_REQUIRED", message: "连接身份缺失，禁止默认使用未经确认的连接" };
  }
  return resolveStoreScope(env.DB as unknown as Parameters<typeof resolveStoreScope>[0], {
    entity_id: request.headers.get("x-ai1-entity-id") || "",
    integration_key: integrationKey,
    store_id: storeId,
    marketplace: marketplace || null
  });
}

export async function guardStoreScope(
  env: Env,
  request: Request,
  input: { store_id?: string | null; integration_key?: string | null; marketplace?: string | null }
): Promise<Response | null> {
  const result = await resolveRequestStoreScope(env, request, input);
  if (result.ok) return null;
  if (result.status === "identity_conflict") return failJson(409, result.code, result.message);
  if (result.code === "AUTH_SCHEMA_MISSING") return failJson(503, result.code, result.message);
  return failJson(403, result.code, result.message);
}

export async function productStoreOf(env: Env, productId: string): Promise<{ store_id: string; integration_key: string } | null> {
  if (!productId) return null;
  try {
    const row = await env.DB.prepare(
      "SELECT store_id, integration_key FROM product_catalog WHERE id = ? LIMIT 1"
    ).bind(productId).first<{ store_id?: string; integration_key?: string }>();
    if (!row || !row.store_id) return null;
    return { store_id: String(row.store_id), integration_key: String(row.integration_key || "") };
  } catch {
    return null;
  }
}

/** 服务端填充授权范围：用于只返回已授权店铺概览（不返回未映射店铺指标）。 */
export async function listAuthorizedStoreKeys(env: Env): Promise<Array<{ integration_key: string; store_id: string }>> {
  try {
    const res = await env.DB.prepare(
      "SELECT DISTINCT integration_key, store_id FROM business_entity_stores WHERE status = 'active'"
    ).all<{ integration_key?: string; store_id?: string }>();
    return (res.results ?? [])
      .filter((x) => x.integration_key && x.store_id)
      .map((x) => ({ integration_key: String(x.integration_key), store_id: String(x.store_id) }));
  } catch {
    return [];
  }
}

export async function guardProductScope(
  env: Env,
  request: Request,
  productId: string
): Promise<{ blocked: Response | null; found: boolean }> {
  const p = await productStoreOf(env, productId);
  if (!p) return { blocked: null, found: false };
  const blocked = await guardStoreScope(env, request, { store_id: p.store_id, integration_key: p.integration_key });
  return { blocked, found: true };
}
