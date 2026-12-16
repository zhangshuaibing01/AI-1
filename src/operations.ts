/**
 * 产品运营管理中心：人工品名、运营日历、价格计划、运营日志、库存预测、竞品监控。
 * 所有数据写入 AI-1 自己的 D1；产品指标读取领星 MCP 的 Listing 字段，不调用任何写入工具。
 */
import { sha256Hex } from "./crypto";
import { callUpstream } from "./gateway";
import type { Env } from "./types";

export const INTEGRATION_KEY = "lingxing-mcp";
const DEFAULT_TZ = "Asia/Shanghai";

export const EVENT_COLORS: Record<string, string> = {
  coupon: "#dc2626",
  promotion: "#d97706",
  festival: "#7c3aed",
  new_product: "#2563eb",
  clearance: "#6b7280",
  price_plan: "#0f766e",
  operation_log: "#0891b2",
  inventory_forecast: "#b45309",
  competitor_activity: "#be185d",
  other: "#475569"
};

export const EVENT_TYPES = [
  { id: "coupon", name: "优惠券活动" },
  { id: "promotion", name: "限时促销" },
  { id: "festival", name: "节日活动" },
  { id: "new_product", name: "新品推广" },
  { id: "clearance", name: "清仓活动" },
  { id: "other", name: "其他活动" }
];

export const LOG_TYPES = [
  { id: "price", name: "调整售价" },
  { id: "ads", name: "调整广告" },
  { id: "listing", name: "优化 Listing" },
  { id: "image", name: "修改图片" },
  { id: "keyword", name: "修改关键词" },
  { id: "start_activity", name: "开启活动" },
  { id: "stop_activity", name: "停止活动" },
  { id: "restock", name: "补货" },
  { id: "other", name: "其他操作" }
];

/* ------------------------------ 工具 ------------------------------ */

export function nowIso(): string {
  return new Date().toISOString();
}

function n(v: unknown, fallback = 0): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : fallback;
}

function nullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.ceil(days));
  return d.toISOString().slice(0, 10);
}

function validDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
}

async function newId(prefix: string, seed: string): Promise<string> {
  const h = await sha256Hex(`${seed}|${Date.now()}|${Math.random()}`);
  return `${prefix}_${h.slice(0, 16)}`;
}

export interface ProductRow {
  integration_key: string;
  id: string;
  store_id: string;
  node_type: string;
  parent_asin: string | null;
  asin: string | null;
  sku: string | null;
  fnsku: string | null;
  display_name: string | null;
  parent_id: string | null;
  is_active: number;
}

export async function getProduct(env: Env, id: string): Promise<ProductRow | null> {
  return await env.DB.prepare("SELECT * FROM product_catalog WHERE id = ?").bind(id).first<ProductRow>();
}

async function productScope(env: Env, product: ProductRow): Promise<{ ids: string[]; children: ProductRow[] }> {
  if (product.node_type !== "parent") return { ids: [product.id], children: [] };
  const { results } = await env.DB
    .prepare("SELECT * FROM product_catalog WHERE parent_id = ? AND is_active = 1 AND node_type='child' AND store_id=? AND integration_key=? ORDER BY sku")
    .bind(product.id, product.store_id, product.integration_key)
    .all<ProductRow>();
  const children = results ?? [];
  return { ids: [product.id, ...children.map((c) => c.id)], children };
}

/* --------------------------- 人工品名 --------------------------- */

export async function updateDisplayName(env: Env, productIdValue: string, name: string): Promise<void> {
  const value = name.trim();
  if (value.length > 120) throw new Error("NAME_TOO_LONG");
  await env.DB
    .prepare("UPDATE product_catalog SET display_name = ? WHERE id = ?")
    .bind(value || null, productIdValue)
    .run();
}

/* --------------------------- 指标采集 --------------------------- */

export interface ListingMetricsRow {
  afn_fulfillable_quantity?: unknown;
  afn_reserved_quantity?: unknown;
  afn_inbound_working_quantity?: unknown;
  afn_inbound_shipped_quantity?: unknown;
  afn_inbound_receiving_quantity?: unknown;
  afn_unsellable_quantity?: unknown;
  seven_volume?: unknown;
  fourteen_volume?: unknown;
  thirty_volume?: unknown;
  average_seven_volume?: unknown;
  average_fourteen_volume?: unknown;
  average_thirty_volume?: unknown;
  listing_price?: unknown;
  regular_price?: unknown;
  list_price?: unknown;
  listing_price_currency_code?: unknown;
  stars?: unknown;
  reviews_num?: unknown;
}

export async function captureListingMetrics(
  env: Env,
  storeId: string,
  productIdValue: string,
  row: ListingMetricsRow,
  ts: string
): Promise<void> {
  const date = ts.slice(0, 10);
  const available = n(row.afn_fulfillable_quantity);
  const reserved = n(row.afn_reserved_quantity);
  const inbound = n(row.afn_inbound_working_quantity) + n(row.afn_inbound_shipped_quantity) + n(row.afn_inbound_receiving_quantity);
  const unsellable = n(row.afn_unsellable_quantity);
  const s7 = nullableNum(row.seven_volume);
  const s14 = nullableNum(row.fourteen_volume);
  const s30 = nullableNum(row.thirty_volume);
  const a7 = nullableNum(row.average_seven_volume);
  const a14 = nullableNum(row.average_fourteen_volume);
  const a30 = nullableNum(row.average_thirty_volume);
  const currency = str(row.listing_price_currency_code) || null;
  const price = nullableNum(row.listing_price);
  const regular = nullableNum(row.regular_price ?? row.list_price);
  const id = `pis_${(await sha256Hex(`${productIdValue}|${date}|lingxing`)).slice(0, 16)}`;
  await env.DB
    .prepare(
      `INSERT INTO product_inventory_snapshots
       (id, product_id, store_id, available_qty, reserved_qty, inbound_qty, unsellable_qty, sales_7, sales_14, sales_30, avg_7, avg_14, avg_30, rating, reviews, currency, observed_at, business_date, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lingxing', ?)
       ON CONFLICT (product_id, business_date, source) DO UPDATE SET
         available_qty = excluded.available_qty, reserved_qty = excluded.reserved_qty, inbound_qty = excluded.inbound_qty,
         unsellable_qty = excluded.unsellable_qty, sales_7 = excluded.sales_7, sales_14 = excluded.sales_14,
         sales_30 = excluded.sales_30, avg_7 = excluded.avg_7, avg_14 = excluded.avg_14, avg_30 = excluded.avg_30,
         rating = excluded.rating, reviews = excluded.reviews,
         currency = excluded.currency, observed_at = excluded.observed_at, created_at = excluded.created_at`
    )
    .bind(id, productIdValue, storeId, available, reserved, inbound, unsellable, s7, s14, s30, a7, a14, a30, nullableNum(row.stars), row.reviews_num == null ? null : Math.round(n(row.reviews_num)), currency, ts, date, ts)
    .run();

  if (price !== null) {
    const pid = `ppo_${(await sha256Hex(`${productIdValue}|${date}|listing|lingxing`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO product_price_observations (id, product_id, store_id, price, currency, price_type, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, ?, 'listing', ?, ?, 'lingxing', ?)
         ON CONFLICT (product_id, business_date, price_type, source) DO UPDATE SET
           price = excluded.price, currency = excluded.currency, observed_at = excluded.observed_at`
      )
      .bind(pid, productIdValue, storeId, price, currency, ts, date, ts)
      .run();
    if (regular !== null && regular > 0) {
      const rid = `ppo_${(await sha256Hex(`${productIdValue}|${date}|regular|lingxing`)).slice(0, 16)}`;
      await env.DB
        .prepare(
          `INSERT INTO product_price_observations (id, product_id, store_id, price, currency, price_type, observed_at, business_date, source, created_at)
           VALUES (?, ?, ?, ?, ?, 'regular', ?, ?, 'lingxing', ?)
           ON CONFLICT (product_id, business_date, price_type, source) DO UPDATE SET
             price = excluded.price, currency = excluded.currency, observed_at = excluded.observed_at`
        )
        .bind(rid, productIdValue, storeId, regular, currency, ts, date, ts)
        .run();
    }
  }
}

/* --------------------------- 库存预测 --------------------------- */

export function calcForecast(available: number, avg: number | null, businessDate: string): { days: number | null; expected: string | null; basis: string } {
  if (available <= 0) return { days: 0, expected: businessDate || todayUtc(), basis: "out_of_stock" };
  if (avg === null || avg <= 0) return { days: null, expected: null, basis: "no_sales" };
  const days = available / avg;
  return { days, expected: addDays(businessDate || todayUtc(), days), basis: `available ${available} / avg ${avg.toFixed(2)}` };
}

export interface ForecastResult {
  period_days: number;
  avg_daily_sales: number | null;
  available_qty: number;
  days_left: number | null;
  expected_date: string | null;
  basis: string;
  computed_at: string;
  snapshot: Record<string, unknown> | null;
  scope?: "self" | "children";
  children?: Record<string, unknown>[];
}

export async function computeForecast(env: Env, productIdValue: string, periodDays = 14): Promise<ForecastResult> {
  const period = [7, 14, 30].includes(periodDays) ? periodDays : 14;
  const productRow = await getProduct(env, productIdValue);
  const tsNow = nowIso();
  if (productRow?.node_type === "parent") {
    const { results } = await env.DB
      .prepare(
        `SELECT s.*, p.display_name, p.sku, p.asin FROM product_inventory_snapshots s
         JOIN product_catalog p ON p.id = s.product_id
         WHERE p.parent_id = ? AND p.is_active = 1 AND p.node_type='child'
           AND p.store_id=? AND p.integration_key=? ORDER BY s.business_date DESC`
      )
      .bind(productRow.id, productRow.store_id, productRow.integration_key)
      .all<Record<string, unknown>>();
    const seen = new Set<string>();
    const latest: Record<string, unknown>[] = [];
    for (const r of results ?? []) {
      const pid = str(r.product_id);
      if (seen.has(pid)) continue;
      seen.add(pid);
      latest.push(r);
    }
    if (!latest.length) {
      return { period_days: period, avg_daily_sales: null, available_qty: 0, days_left: null, expected_date: null, basis: "no_data", computed_at: tsNow, snapshot: null, scope: "children", children: [] };
    }
    let available = 0;
    let avg = 0;
    let hasAvg = false;
    let businessDate = "";
    for (const r of latest) {
      available += n(r.available_qty);
      const a = nullableNum(r[`avg_${period}`]);
      const sales = nullableNum(r[`sales_${period}`]);
      const one = a !== null && a > 0 ? a : sales !== null ? sales / period : null;
      if (one !== null) { avg += one; hasAvg = true; }
      const bd = str(r.business_date);
      if (bd > businessDate) businessDate = bd;
    }
    const avgValue = hasAvg ? avg : null;
    const calc = calcForecast(available, avgValue, businessDate);
    return {
      period_days: period, avg_daily_sales: avgValue, available_qty: available,
      days_left: calc.days, expected_date: calc.expected,
      basis: calc.basis === "out_of_stock" || calc.basis === "no_sales" ? calc.basis : `children ${latest.length} aggregate / avg ${period}d ${avgValue === null ? 0 : avgValue.toFixed(2)}`,
      computed_at: tsNow, snapshot: null, scope: "children", children: latest
    };
  }
  const snap = await env.DB
    .prepare("SELECT * FROM product_inventory_snapshots WHERE product_id = ? ORDER BY business_date DESC LIMIT 1")
    .bind(productIdValue)
    .first<Record<string, unknown>>();
  const ts = nowIso();
  if (!snap) {
    return { period_days: period, avg_daily_sales: null, available_qty: 0, days_left: null, expected_date: null, basis: "no_data", computed_at: ts, snapshot: null };
  }
  const available = n(snap.available_qty);
  const sales = nullableNum(snap[`sales_${period}`]);
  const avgField = nullableNum(snap[`avg_${period}`]);
  const avg = avgField !== null && avgField > 0 ? avgField : sales !== null ? sales / period : null;
  const calc = calcForecast(available, avg, str(snap.business_date));
  const days = calc.days;
  const expected = calc.expected;
  const basis = calc.basis === "out_of_stock" || calc.basis === "no_sales" ? calc.basis : `available ${available} / avg ${period}d ${avg === null ? 0 : avg.toFixed(2)}`;
  const id = await newId("pif", `${productIdValue}|${period}|${ts}`);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM product_inventory_forecasts WHERE product_id = ? AND period_days = ?").bind(productIdValue, period),
    env.DB
      .prepare(
        `INSERT INTO product_inventory_forecasts (id, product_id, store_id, period_days, avg_daily_sales, available_qty, days_left, expected_date, basis, computed_at, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lingxing')`
      )
      .bind(id, productIdValue, str(snap.store_id), period, avg, available, days, expected, basis, ts)
  ]);
  return { period_days: period, avg_daily_sales: avg, available_qty: available, days_left: days, expected_date: expected, basis, computed_at: ts, snapshot: snap };
}

/* --------------------------- 产品运营详情 --------------------------- */

export async function getProductDetail(env: Env, productIdValue: string, periodDays = 14): Promise<Record<string, unknown> | null> {
  const product = await getProduct(env, productIdValue);
  if (!product) return null;
  const scope = await productScope(env, product);
  const candidate = product.parent_id ? await getProduct(env, product.parent_id) : null;
  const parent = candidate?.is_active && candidate.node_type === "parent" &&
    candidate.store_id === product.store_id && candidate.integration_key === product.integration_key ? candidate : null;
  const tags = await env.DB
    .prepare("SELECT t.id,t.name,t.color FROM product_tag_assignments a JOIN product_tags t ON t.id=a.tag_id WHERE a.product_id=?")
    .bind(product.id)
    .all();
  const snap = await env.DB
    .prepare("SELECT * FROM product_inventory_snapshots WHERE product_id=? ORDER BY business_date DESC LIMIT 1")
    .bind(product.id)
    .first<Record<string, unknown>>();
  const forecast = await computeForecast(env, product.id, periodDays);
  let childrenInventory: Record<string, unknown>[] = [];
  if (product.node_type === "parent") {
    const { results } = await env.DB
      .prepare(
        `SELECT s.*, p.display_name, p.sku, p.asin FROM product_inventory_snapshots s
         JOIN product_catalog p ON p.id = s.product_id
         WHERE p.parent_id = ? AND p.is_active = 1 AND p.node_type='child'
           AND p.store_id=? AND p.integration_key=? ORDER BY s.business_date DESC`
      )
      .bind(product.id, product.store_id, product.integration_key)
      .all<Record<string, unknown>>();
    const seen = new Set<string>();
    for (const r of results ?? []) {
      const pid = str(r.product_id);
      if (seen.has(pid)) continue;
      seen.add(pid);
      childrenInventory.push(r);
    }
  }
  const priceRow = await env.DB.prepare("SELECT price, currency, business_date FROM product_price_observations WHERE product_id=? AND price_type='listing' ORDER BY business_date DESC LIMIT 1").bind(product.id).first<Record<string, unknown>>();
  const plans = await env.DB
    .prepare("SELECT * FROM product_price_plans WHERE product_id=? ORDER BY start_date DESC LIMIT 20")
    .bind(product.id)
    .all();
  const logs = await env.DB
    .prepare("SELECT * FROM product_operation_logs WHERE product_id=? ORDER BY op_at DESC LIMIT 20")
    .bind(product.id)
    .all();
  const competitors = await listCompetitors(env, product.id);
  return {
    product,
    parent,
    children: scope.children,
    tags: tags.results ?? [],
    snapshot: snap ? { ...snap, latest_price: priceRow?.price ?? null, latest_currency: priceRow?.currency ?? null, price_date: priceRow?.business_date ?? null } : null,
    forecast,
    price_plans: plans.results ?? [],
    logs: logs.results ?? [],
    competitors,
    children_inventory: childrenInventory
  };
}

async function resolveStoreId(env: Env, productIdValue: string, storeId?: string): Promise<string> {
  const p = await env.DB.prepare("SELECT store_id FROM product_catalog WHERE id=? AND is_active=1").bind(productIdValue).first<{ store_id: string }>();
  if (storeId && storeId !== p?.store_id) throw new Error("PRODUCT_STORE_MISMATCH");
  return p?.store_id || "";
}

/* --------------------------- 日历 --------------------------- */

export interface CalendarQuery {
  from: string;
  to: string;
  storeId?: string;
  productId?: string;
  tagId?: string;
  types?: string[];
  includeCompetitor?: boolean;
}

function eventColor(type: string): string {
  return EVENT_COLORS[type] || EVENT_COLORS.other;
}

export async function createEvent(
  env: Env,
  input: {
    store_id: string;
    product_id: string;
    title: string;
    event_type?: string;
    start_date: string;
    end_date: string;
    status?: string;
    color?: string;
    notes?: string;
  }
): Promise<string> {
  const title = input.title.trim();
  if (!title) throw new Error("TITLE_REQUIRED");
  if (!validDate(input.start_date) || !validDate(input.end_date)) throw new Error("DATE_INVALID");
  if (input.end_date < input.start_date) throw new Error("DATE_RANGE_INVALID");
  const id = await newId("pce", `${input.product_id}|${input.start_date}|${title}`);
  const ts = nowIso();
  const storeId = await resolveStoreId(env, input.product_id, input.store_id);
  if (!storeId) throw new Error("PRODUCT_NOT_FOUND");
  const type = input.event_type || "other";
  await env.DB
    .prepare(
      `INSERT INTO product_calendar_events (id, store_id, product_id, title, event_type, start_date, end_date, status, actual_status, color, notes, data_nature, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unknown', ?, ?, 'plan', 'manual', ?, ?)`
    )
    .bind(id, storeId, input.product_id, title, type, input.start_date, input.end_date, input.status || "pending", input.color || eventColor(type), input.notes || null, ts, ts)
    .run();
  return id;
}

export async function updateEvent(env: Env, id: string, patch: Record<string, unknown>): Promise<void> {
  const allowed: Record<string, string> = {
    title: "title", event_type: "event_type", start_date: "start_date", end_date: "end_date",
    status: "status", actual_status: "actual_status", color: "color", notes: "notes"
  };
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, col] of Object.entries(allowed)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); binds.push(patch[k]); }
  }
  if (!sets.length) return;
  sets.push("updated_at = ?"); binds.push(nowIso(), id);
  await env.DB.prepare(`UPDATE product_calendar_events SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
}

export async function deleteEvent(env: Env, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM product_calendar_events WHERE id = ?").bind(id).run();
}

export async function listCalendar(env: Env, q: CalendarQuery): Promise<Record<string, unknown>[]> {
  if (!validDate(q.from) || !validDate(q.to)) throw new Error("DATE_INVALID");
  let scopeIds: string[] | null = null;
  if (q.productId) {
    const p = await getProduct(env, q.productId);
    if (!p) return [];
    scopeIds = (await productScope(env, p)).ids;
  }
  const filterFor = (alias: string) => {
    const w: string[] = [];
    const b: unknown[] = [];
    if (q.storeId) { w.push(`${alias}.store_id = ?`); b.push(q.storeId); }
    if (scopeIds) { w.push(`${alias}.product_id IN (${scopeIds.map(() => "?").join(",")})`); b.push(...scopeIds); }
    if (q.tagId) { w.push(`${alias}.product_id IN (SELECT product_id FROM product_tag_assignments WHERE tag_id = ?)`); b.push(q.tagId); }
    return { sql: w.length ? ` AND ${w.join(" AND ")}` : "", binds: b };
  };
  const typeFilter = q.types?.length ? q.types : null;
  const out: Record<string, unknown>[] = [];

  if (!typeFilter || typeFilter.some((t) => EVENT_TYPES.some((e) => e.id === t))) {
    const f = filterFor("c");
    const { results } = await env.DB
      .prepare(
        `SELECT c.*, p.display_name, p.sku, p.asin, p.node_type FROM product_calendar_events c
         JOIN product_catalog p ON p.id = c.product_id
         WHERE c.start_date <= ? AND c.end_date >= ?${f.sql}`
      )
      .bind(q.to, q.from, ...f.binds)
      .all<Record<string, unknown>>();
    for (const r of results ?? []) {
      out.push({
        id: r.id, kind: "event", event_type: r.event_type, title: r.title, start: r.start_date, end: r.end_date,
        color: r.color, status: r.status, data_nature: "plan", product_id: r.product_id, store_id: r.store_id,
        product_label: r.display_name || r.sku || r.asin || "", notes: r.notes, editable: true, actual_status: r.actual_status
      });
    }
  }

  if (!typeFilter || typeFilter.includes("price_plan")) {
    const f = filterFor("c");
    const { results } = await env.DB
      .prepare(
        `SELECT c.*, p.display_name, p.sku, p.asin FROM product_price_plans c
         JOIN product_catalog p ON p.id = c.product_id
         WHERE c.start_date <= ? AND c.end_date >= ?${f.sql}`
      )
      .bind(q.to, q.from, ...f.binds)
      .all<Record<string, unknown>>();
    for (const r of results ?? []) {
      out.push({
        id: r.id, kind: "price_plan", event_type: "price_plan", title: `${r.price_type === "regular" ? "常规价" : "售价"} ${r.currency || ""} ${Number(r.price).toFixed(2)}`,
        start: r.start_date, end: r.end_date, color: EVENT_COLORS.price_plan, status: r.status, data_nature: "plan",
        product_id: r.product_id, store_id: r.store_id, product_label: r.display_name || r.sku || r.asin || "",
        notes: r.notes, editable: false, price: r.price, currency: r.currency, price_type: r.price_type
      });
    }
  }

  if (!typeFilter || typeFilter.includes("operation_log")) {
    const f = filterFor("c");
    const { results } = await env.DB
      .prepare(
        `SELECT c.*, p.display_name, p.sku, p.asin FROM product_operation_logs c
         JOIN product_catalog p ON p.id = c.product_id
         WHERE substr(c.op_at,1,10) BETWEEN ? AND ?${f.sql}`
      )
      .bind(q.from, q.to, ...f.binds)
      .all<Record<string, unknown>>();
    for (const r of results ?? []) {
      const d = str(r.op_at).slice(0, 10);
      out.push({
        id: r.id, kind: "operation_log", event_type: "operation_log", title: r.title, start: d, end: d,
        color: EVENT_COLORS.operation_log, status: "done", data_nature: "actual", product_id: r.product_id,
        store_id: r.store_id, product_label: r.display_name || r.sku || r.asin || "", notes: r.description, editable: false
      });
    }
  }

  if (!typeFilter || typeFilter.includes("inventory_forecast")) {
    const f = filterFor("f");
    const { results } = await env.DB
      .prepare(
        `SELECT f.*, p.display_name, p.sku, p.asin FROM product_inventory_forecasts f
         JOIN product_catalog p ON p.id = f.product_id
         WHERE f.expected_date BETWEEN ? AND ?${f.sql}`
      )
      .bind(q.from, q.to, ...f.binds)
      .all<Record<string, unknown>>();
    for (const r of results ?? []) {
      out.push({
        id: r.id, kind: "inventory_forecast", event_type: "inventory_forecast",
        title: `预计库存耗尽（${r.period_days}天口径）`, start: r.expected_date, end: r.expected_date,
        color: EVENT_COLORS.inventory_forecast, status: "forecast", data_nature: "forecast", product_id: r.product_id,
        store_id: r.store_id, product_label: r.display_name || r.sku || r.asin || "", notes: r.basis, editable: false
      });
    }
  }

  if (q.includeCompetitor && (!typeFilter || typeFilter.includes("competitor_activity"))) {
    const w: string[] = [];
    const b: unknown[] = [];
    if (q.storeId) { w.push("l.store_id = ?"); b.push(q.storeId); }
    if (scopeIds) { w.push(`l.product_id IN (${scopeIds.map(() => "?").join(",")})`); b.push(...scopeIds); }
    if (q.tagId) { w.push("l.product_id IN (SELECT product_id FROM product_tag_assignments WHERE tag_id = ?)"); b.push(q.tagId); }
    const { results } = await env.DB
      .prepare(
        `SELECT a.*, c.asin, c.note_name, l.product_id, l.store_id, p.display_name FROM competitor_activity_records a
         JOIN competitors c ON c.id = a.competitor_id
         JOIN product_competitor_links l ON l.competitor_id = c.id AND l.status = 'active'
         JOIN product_catalog p ON p.id = l.product_id
         WHERE (a.confirmed_start IS NULL OR a.confirmed_start <= ?) AND (a.confirmed_end IS NULL OR a.confirmed_end >= ?)${w.length ? " AND " + w.join(" AND ") : ""}`
      )
      .bind(q.to, q.from, ...b)
      .all<Record<string, unknown>>();
    const seen = new Set<string>();
    for (const r of results ?? []) {
      const aid = String(r.id);
      if (seen.has(aid)) continue;
      seen.add(aid);
      out.push({
        id: `cmpa:${aid}`, kind: "competitor_activity", event_type: "competitor_activity",
        title: `${r.note_name || r.asin} · ${r.description || r.activity_type}`,
        start: str(r.confirmed_start || r.first_seen_at).slice(0, 10), end: str(r.confirmed_end || r.last_seen_at || r.first_seen_at).slice(0, 10),
        color: EVENT_COLORS.competitor_activity, status: r.status, data_nature: "competitor", product_id: r.product_id,
        store_id: r.store_id, product_label: r.display_name || r.asin, notes: r.discount || "", editable: false
      });
    }
  }

  out.sort((a, b) => String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title)));
  return out;
}

/* --------------------------- 价格计划 --------------------------- */

export async function createPricePlan(
  env: Env,
  input: { store_id: string; product_id: string; start_date: string; end_date: string; price: number; currency?: string; price_type?: string; notes?: string }
): Promise<{ id: string; conflicts: Record<string, unknown>[] }> {
  if (!validDate(input.start_date) || !validDate(input.end_date) || input.end_date < input.start_date) throw new Error("DATE_RANGE_INVALID");
  if (!(input.price > 0)) throw new Error("PRICE_INVALID");
  const priceType = input.price_type || "listing";
  const storeId = await resolveStoreId(env, input.product_id, input.store_id);
  if (!storeId) throw new Error("PRODUCT_NOT_FOUND");
  const conflicts = await env.DB
    .prepare(
      `SELECT id,start_date,end_date,price,currency,price_type,status FROM product_price_plans
       WHERE product_id=? AND price_type=? AND status IN ('pending','active') AND start_date <= ? AND end_date >= ?`
    )
    .bind(input.product_id, priceType, input.end_date, input.start_date)
    .all<Record<string, unknown>>();
  const id = await newId("ppp", `${input.product_id}|${input.start_date}|${input.price}`);
  const ts = nowIso();
  await env.DB
    .prepare(
      `INSERT INTO product_price_plans (id, store_id, product_id, start_date, end_date, price, currency, price_type, status, notes, data_nature, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 'plan', 'manual', ?, ?)`
    )
    .bind(id, storeId, input.product_id, input.start_date, input.end_date, input.price, input.currency || "USD", priceType, input.notes || null, ts, ts)
    .run();
  return { id, conflicts: conflicts.results ?? [] };
}

export async function updatePricePlan(env: Env, id: string, patch: Record<string, unknown>): Promise<void> {
  const allowed: Record<string, string> = { price: "price", status: "status", notes: "notes", start_date: "start_date", end_date: "end_date", currency: "currency" };
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, col] of Object.entries(allowed)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); binds.push(patch[k]); }
  }
  if (!sets.length) return;
  sets.push("updated_at = ?"); binds.push(nowIso(), id);
  await env.DB.prepare(`UPDATE product_price_plans SET ${sets.join(", ")} WHERE id = ?`).bind(...binds).run();
}

export async function deletePricePlan(env: Env, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM product_price_plans WHERE id = ?").bind(id).run();
}

/* --------------------------- 运营日志 --------------------------- */

export async function createLog(
  env: Env,
  input: {
    store_id: string; product_id: string; op_at?: string; title: string; op_type?: string;
    description?: string; reason?: string; before_state?: string; after_state?: string; follow_up?: string; source?: string;
  }
): Promise<string> {
  const title = input.title.trim();
  if (!title) throw new Error("TITLE_REQUIRED");
  const id = await newId("pol", `${input.product_id}|${input.op_at || nowIso()}|${title}`);
  const ts = nowIso();
  const storeId = await resolveStoreId(env, input.product_id, input.store_id);
  if (!storeId) throw new Error("PRODUCT_NOT_FOUND");
  await env.DB
    .prepare(
      `INSERT INTO product_operation_logs (id, store_id, product_id, op_at, title, op_type, description, reason, before_state, after_state, follow_up, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, storeId, input.product_id, input.op_at || ts, title, input.op_type || "other", input.description || null, input.reason || null, input.before_state || null, input.after_state || null, input.follow_up || null, input.source || "manual", ts, ts)
    .run();
  return id;
}

export async function updateLog(env: Env, id: string, patch: Record<string, unknown>, editor = "admin"): Promise<void> {
  const old = await env.DB.prepare("SELECT * FROM product_operation_logs WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!old) throw new Error("LOG_NOT_FOUND");
  const allowed: Record<string, string> = {
    op_at: "op_at", title: "title", op_type: "op_type", description: "description", reason: "reason",
    before_state: "before_state", after_state: "after_state", follow_up: "follow_up"
  };
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [k, col] of Object.entries(allowed)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); binds.push(patch[k]); }
  }
  if (!sets.length) return;
  const revId = await newId("polr", id);
  const ts = nowIso();
  sets.push("updated_at = ?"); binds.push(ts, id);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO product_operation_log_revisions (id, log_id, snapshot_json, edited_at, editor) VALUES (?, ?, ?, ?, ?)")
      .bind(revId, id, JSON.stringify(old), ts, editor),
    env.DB.prepare(`UPDATE product_operation_logs SET ${sets.join(", ")} WHERE id = ?`).bind(...binds)
  ]);
}

export async function deleteLog(env: Env, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM product_operation_logs WHERE id = ?").bind(id).run();
}

export async function listLogs(env: Env, productIdValue: string, limit = 50): Promise<Record<string, unknown>[]> {
  const p = await getProduct(env, productIdValue);
  if (!p) return [];
  const scope = await productScope(env, p);
  const { results } = await env.DB
    .prepare(`SELECT l.*, p.display_name, p.sku, p.asin FROM product_operation_logs l JOIN product_catalog p ON p.id=l.product_id WHERE l.product_id IN (${scope.ids.map(() => "?").join(",")}) ORDER BY l.op_at DESC LIMIT ?`)
    .bind(...scope.ids, limit)
    .all<Record<string, unknown>>();
  return results ?? [];
}

export async function getLogRevisions(env: Env, logId: string): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM product_operation_log_revisions WHERE log_id=? ORDER BY edited_at DESC").bind(logId).all<Record<string, unknown>>();
  return results ?? [];
}

/* --------------------------- 竞品 --------------------------- */

export async function addCompetitor(
  env: Env,
  input: { asin: string; marketplace?: string; country_code?: string; note_name?: string; product_id?: string; store_id?: string; note?: string }
): Promise<{ competitor_id: string; link_id?: string }> {
  const asin = input.asin.trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(asin)) throw new Error("ASIN_INVALID");
  const marketplace = (input.marketplace || "US").trim().toUpperCase();
  const ts = nowIso();
  const linkStore = input.product_id ? await resolveStoreId(env, input.product_id, input.store_id) : "";
  if (input.product_id && !linkStore) throw new Error("PRODUCT_NOT_FOUND");
  let competitor = await env.DB.prepare("SELECT * FROM competitors WHERE marketplace=? AND asin=?").bind(marketplace, asin).first<{ id: string }>();
  if (!competitor) {
    const id = await newId("cmp", `${marketplace}|${asin}`);
    await env.DB
      .prepare("INSERT INTO competitors (id, asin, marketplace, country_code, note_name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)")
      .bind(id, asin, marketplace, input.country_code || marketplace, input.note_name || null, ts, ts)
      .run();
    competitor = { id };
  } else if (input.note_name) {
    await env.DB.prepare("UPDATE competitors SET note_name=?, updated_at=? WHERE id=?").bind(input.note_name, ts, competitor.id).run();
  }
  let linkId: string | undefined;
  if (input.product_id && linkStore) {
    const existing = await env.DB.prepare("SELECT id FROM product_competitor_links WHERE product_id=? AND competitor_id=?").bind(input.product_id, competitor.id).first<{ id: string }>();
    if (existing) {
      linkId = existing.id;
      await env.DB.prepare("UPDATE product_competitor_links SET status='active', note=?, updated_at=? WHERE id=?").bind(input.note || null, ts, existing.id).run();
    } else {
      linkId = await newId("pcl", `${input.product_id}|${competitor.id}`);
      await env.DB
        .prepare("INSERT INTO product_competitor_links (id, product_id, store_id, competitor_id, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)")
        .bind(linkId, input.product_id, linkStore, competitor.id, input.note || null, ts, ts)
        .run();
    }
  }
  return { competitor_id: competitor.id, link_id: linkId };
}

export async function listCompetitors(env: Env, productIdValue: string): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB
    .prepare(
      `SELECT c.*, l.id AS link_id, l.status AS link_status, l.note AS link_note, l.product_id,
        (SELECT price FROM competitor_price_snapshots s WHERE s.competitor_id=c.id ORDER BY business_date DESC, observed_at DESC LIMIT 1) AS latest_price,
        (SELECT currency FROM competitor_price_snapshots s WHERE s.competitor_id=c.id ORDER BY business_date DESC, observed_at DESC LIMIT 1) AS latest_currency,
        (SELECT rating FROM competitor_rating_snapshots s WHERE s.competitor_id=c.id ORDER BY business_date DESC, observed_at DESC LIMIT 1) AS latest_rating,
        (SELECT review_count FROM competitor_rating_snapshots s WHERE s.competitor_id=c.id ORDER BY business_date DESC, observed_at DESC LIMIT 1) AS latest_reviews,
        (SELECT MAX(observed_at) FROM competitor_price_snapshots s WHERE s.competitor_id=c.id) AS last_observed_at
       FROM product_competitor_links l JOIN competitors c ON c.id=l.competitor_id
       WHERE l.product_id=? ORDER BY l.created_at`
    )
    .bind(productIdValue)
    .all<Record<string, unknown>>();
  return results ?? [];
}

export async function competitorHistory(env: Env, competitorId: string, days = 30, productIdValue = ""): Promise<Record<string, unknown>> {
  const since = addDays(todayUtc(), -Math.max(1, days));
  const price = await env.DB.prepare("SELECT business_date, price, currency, price_type, observed_at, source FROM competitor_price_snapshots WHERE competitor_id=? AND business_date>=? ORDER BY business_date").bind(competitorId, since).all();
  const rating = await env.DB.prepare("SELECT business_date, rating, review_count, observed_at, source FROM competitor_rating_snapshots WHERE competitor_id=? AND business_date>=? ORDER BY business_date").bind(competitorId, since).all();
  const activities = await env.DB.prepare("SELECT * FROM competitor_activity_records WHERE competitor_id=? ORDER BY COALESCE(confirmed_start, first_seen_at) DESC LIMIT 50").bind(competitorId).all();
  const ownPrice = productIdValue
    ? await env.DB.prepare("SELECT business_date, price, currency, price_type, observed_at, source FROM product_price_observations WHERE product_id=? AND business_date>=? ORDER BY business_date").bind(productIdValue, since).all()
    : { results: [] };
  return { price: price.results ?? [], own_price: ownPrice.results ?? [], rating: rating.results ?? [], activities: activities.results ?? [] };
}

export async function updateCompetitor(env: Env, id: string, patch: { note_name?: string; status?: string; note?: string; link_id?: string }): Promise<void> {
  const ts = nowIso();
  if (patch.note_name !== undefined || patch.status !== undefined) {
    const sets: string[] = []; const binds: unknown[] = [];
    if (patch.note_name !== undefined) { sets.push("note_name=?"); binds.push(patch.note_name); }
    if (patch.status !== undefined) { sets.push("status=?"); binds.push(patch.status); }
    sets.push("updated_at=?"); binds.push(ts, id);
    await env.DB.prepare(`UPDATE competitors SET ${sets.join(",")} WHERE id=?`).bind(...binds).run();
  }
  if (patch.link_id && patch.note !== undefined) {
    await env.DB.prepare("UPDATE product_competitor_links SET note=?, updated_at=? WHERE id=?").bind(patch.note, ts, patch.link_id).run();
  }
}

export async function unlinkCompetitor(env: Env, linkId: string): Promise<void> {
  await env.DB.prepare("UPDATE product_competitor_links SET status='inactive', updated_at=? WHERE id=?").bind(nowIso(), linkId).run();
}

export async function syncCompetitor(env: Env, competitorId: string): Promise<{ prices: number; ratings: number; found: boolean }> {
  const c = await env.DB.prepare("SELECT * FROM competitors WHERE id=?").bind(competitorId).first<{ id: string; asin: string; marketplace: string }>();
  if (!c) throw new Error("COMPETITOR_NOT_FOUND");
  const res = await callUpstream(env, INTEGRATION_KEY, "action", {
    toolId: "query_erp_competitive_monitor",
    params: { offset: 0, length: 20, search_field: "asin", search_value: c.asin }
  });
  if (!res.ok || !res.result) throw new Error("COMPETITOR_UPSTREAM_FAILED");
  const content = (res.result as { content?: { text?: string }[] }).content ?? [];
  const text = content.map((x) => x.text || "").join("");
  const parsed = JSON.parse(text) as { code?: number; data?: { data?: { list?: Record<string, unknown>[] } } };
  if (parsed.code !== 1) throw new Error("COMPETITOR_UPSTREAM_ERROR");
  const rows = parsed.data?.data?.list ?? [];
  const row = rows.find((r) => str(r.asin).toUpperCase() === c.asin.toUpperCase()) ?? rows[0];
  const ts = nowIso();
  const date = ts.slice(0, 10);
  let prices = 0;
  let ratings = 0;
  if (!row) return { prices, ratings, found: false };
  const currency = str(row.avg_currency) || str(row.buybox_currency) || "USD";
  const trend = Array.isArray(row.trend_data) ? (row.trend_data as Record<string, unknown>[]) : [];
  for (const t of trend) {
    const p = nullableNum(t.buybox_price);
    const d = str(t.record_date);
    if (p === null || p <= 0 || !validDate(d)) continue;
    const id = `cps_${(await sha256Hex(`${competitorId}|${d}|buybox|lingxing`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO competitor_price_snapshots (id, competitor_id, price, currency, price_type, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, 'buybox', ?, ?, 'lingxing', ?)
         ON CONFLICT (competitor_id, business_date, price_type, source) DO UPDATE SET price=excluded.price, currency=excluded.currency, observed_at=excluded.observed_at`
      )
      .bind(id, competitorId, p, currency, `${d}T00:00:00.000Z`, d, ts)
      .run();
    prices += 1;
  }
  const current = nullableNum(row.price) ?? nullableNum(row.buybox_price);
  if (current !== null && current > 0) {
    const id = `cps_${(await sha256Hex(`${competitorId}|${date}|buybox|lingxing`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO competitor_price_snapshots (id, competitor_id, price, currency, price_type, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, 'buybox', ?, ?, 'lingxing', ?)
         ON CONFLICT (competitor_id, business_date, price_type, source) DO UPDATE SET price=excluded.price, currency=excluded.currency, observed_at=excluded.observed_at`
      )
      .bind(id, competitorId, current, currency, ts, date, ts)
      .run();
    prices += 1;
  }
  const rating = nullableNum(row.rating);
  const reviews = nullableNum(row.review_num);
  if (rating !== null || reviews !== null) {
    const id = `crs_${(await sha256Hex(`${competitorId}|${date}|lingxing`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO competitor_rating_snapshots (id, competitor_id, rating, review_count, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'lingxing', ?)
         ON CONFLICT (competitor_id, business_date, source) DO UPDATE SET rating=excluded.rating, review_count=excluded.review_count, observed_at=excluded.observed_at`
      )
      .bind(id, competitorId, rating, reviews === null ? null : Math.round(reviews), ts, date, ts)
      .run();
    ratings += 1;
  }
  return { prices, ratings, found: true };
}

export async function syncAllCompetitors(env: Env): Promise<{ total: number; ok: number; failed: number }> {
  const { results } = await env.DB
    .prepare("SELECT DISTINCT c.id FROM competitors c JOIN product_competitor_links l ON l.competitor_id=c.id WHERE c.status='active' AND l.status='active'")
    .all<{ id: string }>();
  let ok = 0;
  let failed = 0;
  for (const row of results ?? []) {
    try { await syncCompetitor(env, row.id); ok += 1; } catch { failed += 1; }
  }
  return { total: results?.length ?? 0, ok, failed };
}

export async function createCompetitorActivity(env: Env, input: Record<string, unknown>): Promise<string> {
  const competitorId = str(input.competitor_id);
  if (!competitorId) throw new Error("COMPETITOR_REQUIRED");
  const id = await newId("car", competitorId);
  await env.DB
    .prepare(
      `INSERT INTO competitor_activity_records (id, competitor_id, activity_type, description, discount, first_seen_at, last_seen_at, confirmed_start, confirmed_end, status, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`
    )
    .bind(id, competitorId, str(input.activity_type) || "other", str(input.description) || null, str(input.discount) || null,
      str(input.first_seen_at) || nowIso(), str(input.last_seen_at) || nowIso(), str(input.confirmed_start) || null,
      str(input.confirmed_end) || null, str(input.status) || "observing", nowIso())
    .run();
  return id;
}

/* --------------------------- 设置 --------------------------- */

export async function getSetting(env: Env, key: string): Promise<string> {
  const row = await env.DB.prepare("SELECT value FROM operation_settings WHERE key=?").bind(key).first<{ value: string }>();
  return row?.value ?? "";
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB
    .prepare("INSERT INTO operation_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .bind(key, value, nowIso())
    .run();
}

export async function getAutoSyncSettings(env: Env): Promise<Record<string, string>> {
  const keys = ["auto_sync_enabled", "auto_sync_time", "auto_sync_timezone", "auto_sync_last_run", "auto_sync_next_run", "auto_sync_last_result"];
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = (await getSetting(env, k)) || (k === "auto_sync_time" ? "01:15" : k === "auto_sync_timezone" ? DEFAULT_TZ : k === "auto_sync_enabled" ? "0" : "");
  return out;
}

export async function listSyncJobs(env: Env, limit = 20): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM operation_sync_jobs ORDER BY started_at DESC LIMIT ?").bind(limit).all<Record<string, unknown>>();
  return results ?? [];
}

/* --------------------------- 竞品关联与扩展读取 --------------------------- */

export async function linkCompetitor(env: Env, productIdValue: string, storeId: string, competitorId: string, note?: string): Promise<string> {
  const ts = nowIso();
  const resolvedStore = await resolveStoreId(env, productIdValue, storeId);
  if (!resolvedStore) throw new Error("PRODUCT_NOT_FOUND");
  const existing = await env.DB.prepare("SELECT id FROM product_competitor_links WHERE product_id=? AND competitor_id=?").bind(productIdValue, competitorId).first<{ id: string }>();
  if (existing) {
    await env.DB.prepare("UPDATE product_competitor_links SET status='active', note=?, updated_at=? WHERE id=?").bind(note || null, ts, existing.id).run();
    return existing.id;
  }
  const id = await newId("pcl", `${productIdValue}|${competitorId}`);
  await env.DB.prepare("INSERT INTO product_competitor_links (id, product_id, store_id, competitor_id, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?)")
    .bind(id, productIdValue, resolvedStore, competitorId, note || null, ts, ts).run();
  return id;
}

export async function listKeywordObservations(env: Env, asin: string, days = 30): Promise<Record<string, unknown>[]> {
  const since = addDays(todayUtc(), -Math.max(1, days));
  const { results } = await env.DB.prepare("SELECT * FROM keyword_observations WHERE asin=? AND business_date>=? ORDER BY business_date DESC LIMIT 500").bind(asin.toUpperCase(), since).all<Record<string, unknown>>();
  return results ?? [];
}

export async function inventoryHistory(env: Env, productIdValue: string, days = 30): Promise<Record<string, unknown>[]> {
  const since = addDays(todayUtc(), -Math.max(1, days));
  const { results } = await env.DB
    .prepare("SELECT * FROM product_inventory_snapshots WHERE product_id=? AND business_date>=? ORDER BY business_date")
    .bind(productIdValue, since)
    .all<Record<string, unknown>>();
  return results ?? [];
}

/* --------------------------- 竞品人工观察 --------------------------- */

export async function recordCompetitorObservation(
  env: Env,
  competitorId: string,
  input: {
    price?: number | null;
    currency?: string;
    price_type?: string;
    rating?: number | null;
    reviews?: number | null;
    observed_at?: string;
    activity_type?: string;
    activity_description?: string;
    discount?: string;
  }
): Promise<{ prices: number; ratings: number; activity_id: string | null }> {
  const c = await env.DB.prepare("SELECT * FROM competitors WHERE id=?").bind(competitorId).first<Record<string, unknown>>();
  if (!c) throw new Error("COMPETITOR_NOT_FOUND");
  const ts = input.observed_at ? new Date(input.observed_at).toISOString() : nowIso();
  const date = ts.slice(0, 10);
  const currency = (input.currency || "USD").toUpperCase().slice(0, 8);
  let prices = 0;
  let ratings = 0;
  if (input.price != null && Number(input.price) > 0) {
    const price = Number(input.price);
    const priceType = input.price_type || "buybox";
    const id = `cps_${(await sha256Hex(`${competitorId}|${date}|${priceType}|manual`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO competitor_price_snapshots (id, competitor_id, price, currency, price_type, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)
         ON CONFLICT (competitor_id, business_date, price_type, source) DO UPDATE SET
           price = excluded.price, currency = excluded.currency, observed_at = excluded.observed_at, created_at = excluded.created_at`
      )
      .bind(id, competitorId, price, currency, priceType, ts, date, ts)
      .run();
    prices = 1;
  }
  if (input.rating != null && Number(input.rating) >= 0 && Number(input.rating) <= 5) {
    const rating = Number(input.rating);
    const reviews = input.reviews == null ? null : Math.max(0, Math.round(Number(input.reviews)));
    const id = `crs_${(await sha256Hex(`${competitorId}|${date}|manual`)).slice(0, 16)}`;
    await env.DB
      .prepare(
        `INSERT INTO competitor_rating_snapshots (id, competitor_id, rating, review_count, observed_at, business_date, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)
         ON CONFLICT (competitor_id, business_date, source) DO UPDATE SET
           rating = excluded.rating, review_count = excluded.review_count, observed_at = excluded.observed_at, created_at = excluded.created_at`
      )
      .bind(id, competitorId, rating, reviews, ts, date, ts)
      .run();
    ratings = 1;
  }
  let activityId: string | null = null;
  if (input.activity_description || input.activity_type) {
    activityId = await createCompetitorActivity(env, {
      competitor_id: competitorId,
      activity_type: input.activity_type || "other",
      description: input.activity_description || "人工观察",
      discount: input.discount || null,
      first_seen_at: ts,
      last_seen_at: ts,
      status: "observing",
      source: "manual"
    });
  }
  return { prices, ratings, activity_id: activityId };
}
