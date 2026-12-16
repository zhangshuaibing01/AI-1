import { describe, expect, it } from "vitest";
import {
  auditUnmappedStores,
  describeProductRelation,
  evaluateStoreAuthorization,
  resolveStoreScope,
  fromCatalogRow,
  resolveProductIdentity,
  storeScopeKey,
  type ProductRecord,
  type StoreBinding
} from "../../src/business-identity";
import { guardStoreScope } from "../../src/scope-auth";
import { checkBudgetPolicy, computeUsageCost, estimatePromptTokens, summarizeUsage } from "../../src/model-budget";

const rows: ProductRecord[] = [
  { product_id: "p-store2-a", integration_key: "lingxing", store_id: "2", marketplace: "UK", asin: "B001", msku: "MSKU-A", is_parent: true },
  { product_id: "p-store2-b", integration_key: "lingxing", store_id: "2", marketplace: "UK", asin: "B001", msku: "MSKU-B", parent_asin: "B001", is_parent: false },
  { product_id: "p-store3-a", integration_key: "lingxing", store_id: "3", marketplace: "US", asin: "B001", msku: "MSKU-A" },
  { product_id: "p-store2-us", integration_key: "lingxing", store_id: "2", marketplace: "US", asin: "B001", msku: "MSKU-C" }
];

describe("product identity resolution", () => {
  it("never treats ASIN alone as unique identity", () => {
    const res = resolveProductIdentity(rows, { asin: "B001" });
    expect(res.status).toBe("error");
    if (res.status === "error") expect(res.code).toBe("MISSING_IDENTITY");
  });
  it("separates the same ASIN across stores", () => {
    const r2 = resolveProductIdentity(rows, { store_id: "2", asin: "B001", msku: "MSKU-A" });
    const r3 = resolveProductIdentity(rows, { store_id: "3", asin: "B001", msku: "MSKU-A" });
    expect(r2.status === "ok" && r2.match.product_id).toBe("p-store2-a");
    expect(r3.status === "ok" && r3.match.product_id).toBe("p-store3-a");
  });
  it("reports multiple when same store has same ASIN with several MSKUs", () => {
    const res = resolveProductIdentity(rows, { store_id: "2", asin: "B001" });
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.code).toBe("PRODUCT_IDENTITY_MULTIPLE");
      expect(res.candidates?.length).toBeGreaterThan(1);
    }
    // 明确指定 MSKU 后可唯一定位父/子体
    const parent = resolveProductIdentity(rows, { store_id: "2", asin: "B001", msku: "MSKU-A" });
    const child = resolveProductIdentity(rows, { store_id: "2", asin: "B001", msku: "MSKU-B" });
    expect(parent.status === "ok" && parent.relation).toBe("parent");
    expect(child.status === "ok" && child.relation).toBe("child");
  });
  it("separates marketplaces in the same store", () => {
    const uk = resolveProductIdentity(rows, { store_id: "2", marketplace: "UK", asin: "B001", msku: "MSKU-A" });
    const us = resolveProductIdentity(rows, { store_id: "2", marketplace: "US", asin: "B001", msku: "MSKU-A" });
    expect(uk.status).toBe("ok");
    expect(us.status).toBe("error");
  });
  it("resolves by product_id and detects conflicts", () => {
    const okRes = resolveProductIdentity(rows, { product_id: "p-store3-a" });
    expect(okRes.status === "ok" && okRes.match.store_id).toBe("3");
    const conflict = resolveProductIdentity(rows, { product_id: "p-store3-a", store_id: "2" });
    expect(conflict.status).toBe("error");
    if (conflict.status === "error") expect(conflict.code).toBe("PRODUCT_IDENTITY_CONFLICT");
  });
  it("refuses unauthorized stores and never falls back to a default", () => {
    const scoped = [storeScopeKey("lingxing", "2")];
    const res = resolveProductIdentity(rows, { product_id: "p-store3-a" }, scoped);
    expect(res.status).toBe("error");
    if (res.status === "error") expect(res.code).toBe("NOT_AUTHORIZED");
    const within = resolveProductIdentity(rows, { store_id: "2", marketplace: "UK", asin: "B001", msku: "MSKU-A" }, scoped);
    expect(within.status).toBe("ok");
  });
  it("reports missing records and disabled products", () => {
    const missing = resolveProductIdentity(rows, { store_id: "2", asin: "NOPE" });
    expect(missing.status === "error" && missing.code).toBe("PRODUCT_NOT_FOUND");
    const disabled = resolveProductIdentity([{ ...rows[0], product_id: "p-x", status: "disabled" }], { product_id: "p-x" });
    expect(disabled.status === "error" && disabled.code).toBe("PRODUCT_NOT_FOUND");
  });
  it("maps catalog rows and relation", () => {
    const rec = fromCatalogRow({ id: "c1", integration_key: "lingxing", store_id: "2", asin: "b1", sku: "m1", fnsku: "f1", parent_asin: "b1", node_type: "child", is_active: 1 });
    expect(rec.product_id).toBe("c1");
    expect(rec.msku).toBe("m1");
    expect(describeProductRelation(rec)).toBe("child");
    expect(describeProductRelation({})).toBe("unknown");
  });
});

const bindings: StoreBinding[] = [
  { entity_id: "ent-a", entity_status: "active", integration_key: "lingxing", store_id: "2", marketplace: "UK", status: "active", connection_enabled: 1, connection_status: "connected" },
  { entity_id: "ent-a", entity_status: "active", integration_key: "lingxing", store_id: "3", marketplace: "US", status: "disabled", connection_enabled: 1, connection_status: "connected" },
  { entity_id: "ent-b", entity_status: "active", integration_key: "lingxing", store_id: "9", marketplace: "UK", status: "active", connection_enabled: 0, connection_status: "disabled" }
];

describe("store authorization", () => {
  it("allows an active mapped store", () => {
    const res = evaluateStoreAuthorization(bindings, { entity_id: "ent-a", integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(res.allowed).toBe(true);
  });
  it("blocks other entity's store and disabled bindings", () => {
    const cross = evaluateStoreAuthorization(bindings, { entity_id: "ent-a", integration_key: "lingxing", store_id: "9" });
    expect(cross.allowed).toBe(false);
    if (!cross.allowed) expect(cross.code).toBe("STORE_NOT_AUTHORIZED");
    const disabled = evaluateStoreAuthorization(bindings, { entity_id: "ent-a", integration_key: "lingxing", store_id: "3" });
    expect(disabled.allowed).toBe(false);
    if (!disabled.allowed) expect(disabled.code).toBe("STORE_BINDING_DISABLED");
  });
  it("blocks disabled connections, unauthorized sites and unknown entities", () => {
    const conn = evaluateStoreAuthorization(bindings, { entity_id: "ent-b", integration_key: "lingxing", store_id: "9" });
    expect(conn.allowed).toBe(false);
    if (!conn.allowed) expect(conn.code).toBe("CONNECTION_DISABLED");
    const site = evaluateStoreAuthorization(bindings, { entity_id: "ent-a", integration_key: "lingxing", store_id: "2", marketplace: "US" });
    expect(site.allowed).toBe(false);
    if (!site.allowed) expect(site.code).toBe("SITE_NOT_AUTHORIZED");
    const unknown = evaluateStoreAuthorization(bindings, { entity_id: "", integration_key: "lingxing", store_id: "2" });
    expect(unknown.allowed).toBe(false);
    if (!unknown.allowed) expect(unknown.code).toBe("UNMAPPED_BUSINESS_ENTITY");
    const ghost = evaluateStoreAuthorization(bindings, { entity_id: "ent-z", integration_key: "lingxing", store_id: "2" });
    expect(ghost.allowed).toBe(false);
    if (!ghost.allowed) expect(ghost.code).toBe("UNMAPPED_BUSINESS_ENTITY");
  });
});

describe("unmapped store audit is read-only and never defaults ownership", () => {
  it("separates mapped and unmapped stores", async () => {
    const db = {
      prepare(sql: string) {
        return {
          bind(..._args: unknown[]) {
            return this;
          },
          async all<T = unknown>(): Promise<{ results: T[] }> {
            if (sql.includes("FROM business_entity_stores")) return { results: [{ entity_id: "ent-a", integration_key: "lingxing", store_id: "2" }] as T[] };
            if (sql.includes("FROM product_stores")) return { results: [{ integration_key: "lingxing", store_id: "2" }, { integration_key: "lingxing", store_id: "7" }] as T[] };
            if (sql.includes("FROM product_catalog")) return { results: [{ integration_key: "lingxing", store_id: "7", cnt: 12 }] as T[] };
            return { results: [] };
          },
          async first<T = unknown>(): Promise<T | null> {
            return null;
          }
        };
      }
    };
    const audit = await auditUnmappedStores(db);
    expect(audit.mapped).toEqual([{ integration_key: "lingxing", store_id: "2", entity_ids: ["ent-a"] }]);
    expect(audit.unmapped[0]).toMatchObject({ store_id: "7", product_count: 12 });
  });
});

const budget = {
  price_input_per_mtok: 1,
  price_output_per_mtok: 4,
  daily_budget: 1,
  monthly_budget: 10,
  max_requests_per_day: 100,
  max_concurrency: 2,
  currency: "USD"
};

describe("model budget and usage", () => {
  it("refuses when price or budget is not configured", () => {
    for (const patch of [{ daily_budget: null }, { monthly_budget: null }, { price_input_per_mtok: null }, { price_output_per_mtok: null }]) {
      const d = checkBudgetPolicy({ ...budget, ...patch }, { dailyCost: 0, monthlyCost: 0, todayRequests: 0, inFlight: 0 }, { promptTokens: 100, maxOutputTokens: 100 });
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe("MODEL_BUDGET_NOT_CONFIGURED");
    }
  });
  it("stops when daily budget would be exceeded, including concurrent estimates", () => {
    const okDecision = checkBudgetPolicy(budget, { dailyCost: 0, monthlyCost: 0, todayRequests: 0, inFlight: 0 }, { promptTokens: 1000, maxOutputTokens: 1000 });
    expect(okDecision.allowed).toBe(true);
    const exceeded = checkBudgetPolicy(budget, { dailyCost: 0.999, monthlyCost: 0, todayRequests: 0, inFlight: 0 }, { promptTokens: 1000, maxOutputTokens: 1000 });
    expect(exceeded.allowed).toBe(false);
    if (!exceeded.allowed) expect(exceeded.code).toBe("MODEL_BUDGET_EXCEEDED");
  });
  it("enforces daily request limit and concurrency", () => {
    const d1 = checkBudgetPolicy(budget, { dailyCost: 0, monthlyCost: 0, todayRequests: 100, inFlight: 0 }, { promptTokens: 10, maxOutputTokens: 10 });
    expect(!d1.allowed && d1.code).toBe("MODEL_DAILY_REQUEST_LIMIT");
    const d2 = checkBudgetPolicy(budget, { dailyCost: 0, monthlyCost: 0, todayRequests: 0, inFlight: 2 }, { promptTokens: 10, maxOutputTokens: 10 });
    expect(!d2.allowed && d2.code).toBe("MODEL_CONCURRENCY_LIMIT");
  });
  it("computes estimated cost only with real token counts and prices", () => {
    expect(computeUsageCost({ prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }, budget)).toEqual({ cost_status: "estimated", cost_amount: 5, currency: "USD" });
    expect(computeUsageCost({ prompt_tokens: null, completion_tokens: 10 }, budget).cost_status).toBe("unknown");
    expect(computeUsageCost({ prompt_tokens: 10, completion_tokens: 10 }, { price_input_per_mtok: null, price_output_per_mtok: 1, currency: "USD" }).cost_status).toBe("unknown");
  });
  it("estimates prompt tokens and summarizes usage without inventing missing values", () => {
    expect(estimatePromptTokens([{ role: "user", content: "12345678" }])).toBeGreaterThan(0);
    const s = summarizeUsage([
      { status: "success", prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost_status: "estimated", cost_amount: 0.001, duration_ms: 100 },
      { status: "success", prompt_tokens: null, completion_tokens: null, total_tokens: null, cost_status: "unknown", cost_amount: null, duration_ms: 300 },
      { status: "error", prompt_tokens: null, completion_tokens: null, total_tokens: null, cost_status: "unknown", cost_amount: null, duration_ms: 50 }
    ]);
    expect(s.requests).toBe(3);
    expect(s.succeeded).toBe(2);
    expect(s.failed).toBe(1);
    expect(s.total_tokens).toBe(15);
    expect(s.unknown_cost_requests).toBe(1);
    expect(s.avg_duration_ms).toBe(150);
  });
});

describe("服务端 resolveStoreScope 多业务主体授权", () => {
  const rows = [
    { entity_id: "ent-a", entity_status: "active", integration_key: "lingxing", store_id: "2", marketplace: "UK", status: "active", connection_enabled: 1, connection_status: "connected" },
    { entity_id: "ent-b", entity_status: "active", integration_key: "lingxing", store_id: "2", marketplace: "UK", status: "active", connection_enabled: 1, connection_status: "connected" }
  ];
  const dbOf = (data: unknown[] | Error) => ({
    prepare(_sql: string) {
      return { bind(..._args: unknown[]) { return this; }, async all() { if (data instanceof Error) throw data; return { results: data }; } };
    }
  }) as any;
  it("多个有效映射且未选择主体时返回 identity_conflict，禁止默认取第一项", async () => {
    const res = await resolveStoreScope(dbOf(rows), { integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(res.ok).toBe(false);
    if (!res.ok) { expect(res.status).toBe("identity_conflict"); expect(res.code).toBe("BUSINESS_ENTITY_CONFLICT"); }
  });
  it("明确选择主体后可建立上下文，唯一映射可自动建立", async () => {
    const chosen = await resolveStoreScope(dbOf(rows), { entity_id: "ent-b", integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(chosen.ok).toBe(true);
    if (chosen.ok) expect(chosen.entity_id).toBe("ent-b");
    const single = await resolveStoreScope(dbOf([rows[0]]), { integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(single.ok).toBe(true);
    if (single.ok) expect(single.entity_id).toBe("ent-a");
  });
  it("无映射未授权、连接缺失拒绝默认连接、0012 表缺失 fail-closed", async () => {
    const none = await resolveStoreScope(dbOf([]), { integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(none.ok).toBe(false);
    if (!none.ok) { expect(none.status).toBe("unauthorized"); expect(none.code).toBe("UNMAPPED_BUSINESS_ENTITY"); }
    const noConn = await resolveStoreScope(dbOf(rows), { integration_key: "", store_id: "2", marketplace: "UK" });
    expect(noConn.ok).toBe(false);
    if (!noConn.ok) { expect(noConn.status).toBe("incomplete"); expect(noConn.code).toBe("CONNECTION_REQUIRED"); }
    const missing = await resolveStoreScope(dbOf(new Error("no such table: business_entity_stores")), { integration_key: "lingxing", store_id: "2", marketplace: "UK" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) { expect(missing.code).toBe("AUTH_SCHEMA_MISSING"); }
  });
  it("服务端守卫对冲突返回 409、对未初始化返回 503、唯一/选定映射放行", async () => {
    const envOf = (data: unknown[] | Error) => ({
      DB: {
        prepare(sql: string) {
          return {
            bind(..._args: unknown[]) {
              return {
                async first() { if (sql.includes("product_stores")) return { integration_key: "lingxing", marketplace_id: "UK", country_code: "UK" }; return null; },
                async all() { if (data instanceof Error) throw data; return { results: data }; }
              };
            }
          };
        }
      }
    }) as any;
    const req = (entity?: string) => new Request("https://example.invalid/api/products?store_id=2", { headers: entity ? { "x-ai1-entity-id": entity, "x-ai1-integration-key": "lingxing", "x-ai1-marketplace": "UK" } : {} });
    const conflict = await guardStoreScope(envOf(rows), req(), { store_id: "2" });
    expect(conflict?.status).toBe(409);
    const missing = await guardStoreScope(envOf(new Error("no such table")), req(), { store_id: "2" });
    expect(missing?.status).toBe(503);
    expect(await guardStoreScope(envOf([rows[0]]), req(), { store_id: "2" })).toBeNull();
    const selected = await guardStoreScope(envOf(rows), req("ent-b"), { store_id: "2" });
    expect(selected).toBeNull();
  });
});

