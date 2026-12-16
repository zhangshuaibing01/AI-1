/**
 * P06-001 AI 智能运营中枢：任务中心、巡检中心、知识库、AI 助手与计划版本。
 * 所有写入只作用于 AI-1 D1；不转发亚马逊/领星写入。
 */
import * as ops from "./operations";
import * as products from "./products";
import * as live from "./lingxing-live";
import type { Env } from "./types";

export const TASK_TYPES = [
  { key: "business_analysis", name: "经营分析" },
  { key: "inventory_risk", name: "库存风险分析" },
  { key: "competitor_analysis", name: "竞品分析" },
  { key: "inspection", name: "执行巡检" },
  { key: "sync_store", name: "同步店铺产品" },
  { key: "sync_product", name: "更新产品预测" }
];
export const TASK_STATUSES = ["pending", "running", "completed", "failed", "cancelled", "paused", "insufficient"];
export const INSPECTION_RESULTS = ["normal", "warning", "critical", "insufficient", "pending"];

export function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}
export function nowIso(): string { return new Date().toISOString(); }
export function today(): string { return nowIso().slice(0, 10); }
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
function json(v: unknown): string { return JSON.stringify(v ?? null); }
function parseJson<T>(v: unknown, fallback: T): T {
  try { return v ? (JSON.parse(String(v)) as T) : fallback; } catch { return fallback; }
}
function s(v: unknown): string { return v == null ? "" : String(v); }
function n(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v); return Number.isFinite(x) ? x : null;
}
function clamp(nv: number, min: number, max: number): number { return Math.max(min, Math.min(max, nv)); }

const COUNTRY_CURRENCY: Record<string, string> = {
  US: "USD", CA: "CAD", MX: "MXN", BR: "BRL", UK: "GBP", GB: "GBP",
  DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", NL: "EUR", BE: "EUR", IE: "EUR",
  SE: "SEK", PL: "PLN", TR: "TRY", AE: "AED", SA: "SAR", JP: "JPY", AU: "AUD"
};
const MID_BY_COUNTRY: Record<string, number> = {
  US: 1, CA: 2, MX: 3, BR: 7, UK: 4, GB: 4, DE: 5, FR: 6, IT: 8, ES: 9,
  NL: 15, SE: 18, PL: 20, BE: 21, IE: 22, TR: 19, AE: 13, SA: 16, JP: 10, AU: 12
};

export interface LiveProductContext {
  product: Record<string, unknown>;
  productName: string;
  storeId: string;
  storeName: string;
  countryCode: string;
  currency: string;
  asin: string;
  parentAsin: string;
  mid: number | null;
  marketplace: string;
}

async function getLiveContext(env: Env, productIdValue: string): Promise<LiveProductContext | null> {
  const product = await env.DB.prepare("SELECT * FROM product_catalog WHERE id=? AND integration_key=? AND is_active=1")
    .bind(productIdValue, products.INTEGRATION_KEY).first<Record<string, unknown>>();
  if (!product) return null;
  const storeId = s(product.store_id);
  const store = await env.DB.prepare("SELECT * FROM product_stores WHERE store_id=? AND integration_key=?")
    .bind(storeId, products.INTEGRATION_KEY).first<Record<string, unknown>>();
  if (!store) return null;
  const countryCode = s(store?.country_code).toUpperCase();
  return {
    product,
    productName: s(product.display_name) || s(product.sku) || s(product.asin) || productIdValue,
    storeId,
    storeName: s(store?.store_name),
    countryCode,
    currency: COUNTRY_CURRENCY[countryCode] || "USD",
    asin: s(product.asin).toUpperCase(),
    parentAsin: s(product.parent_asin).toUpperCase(),
    mid: MID_BY_COUNTRY[countryCode] ?? null,
    marketplace: countryCode
  };
}

export async function fetchLiveForProduct(env: Env, productIdValue: string, include?: string[]): Promise<live.LiveProductSnapshot | null> {
  const ctx = await getLiveContext(env, productIdValue);
  if (!ctx || !ctx.asin) return null;
  return await live.fetchLiveProduct(env, { productId: productIdValue, storeId: ctx.storeId, asin: ctx.asin, msku: s(ctx.product.sku), mid: ctx.mid, currency: ctx.currency, include });
}

function liveErrorText(errors: live.LiveError[]): string {
  return errors.length ? errors.map((e) => `${e.section}: ${e.message}（${e.code}）`).join("；") : "无";
}

function liveSnapshotSummary(snap: live.LiveProductSnapshot, ctx: LiveProductContext): string {
  const parts: string[] = [];
  if (snap.listing) {
    const l = snap.listing;
    parts.push(`售价 ${l.price ?? "—"} ${l.currency || ctx.currency}；可售 ${l.available_qty ?? "—"}；小类排名 ${l.small_rank.length ? l.small_rank.map((x) => `${x.category} #${x.rank}`).join("、") : "—"}`);
  }
  if (snap.performance) {
    const p = snap.performance;
    parts.push(`近30天销售额 ${p.amount ?? "—"}；会话 ${p.sessions ?? "—"}；Buy Box 占比 ${p.buy_box_percentage ?? "—"}%`);
  }
  if (snap.profit) {
    const p = snap.profit;
    parts.push(`近90天利润 ${p.gross_profit ?? "—"} ${p.currency}；毛利率 ${p.gross_margin === null ? "—" : `${(p.gross_margin * 100).toFixed(1)}%`}（领星口径）`);
  }
  if (snap.ads) {
    const a = snap.ads;
    parts.push(`近30天广告花费 ${a.spend_total ?? "—"}；广告销售额 ${a.sales_total ?? "—"}；ACOS ${a.acos === null ? "—" : `${(a.acos * 100).toFixed(1)}%`}`);
  }
  if (!parts.length) return "本次 MCP 未返回可用字段";
  return parts.join("；");
}

/* ------------------------------ 任务中心 ------------------------------ */

export interface TaskInput {
  name: string; task_type: string; description?: string; scope_type?: string;
  store_id?: string; product_id?: string; trigger_mode?: string; frequency?: string;
  schedule_time?: string; schedule_day?: number; run_date?: string; timezone?: string;
  data_source?: string; config_json?: unknown; enabled?: number;
}

// Resolve business wall time with IANA rules. A repeated hour runs once at
// its first occurrence. A missing spring hour shifts by the transition gap.
export function computeNextRun(task: Pick<TaskInput, "frequency" | "schedule_time" | "schedule_day" | "run_date" | "timezone">, from = new Date()): string | null {
  const time = task.schedule_time || "09:00";
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isFinite(from.getTime())) return null;
  const [hour, minute] = time.split(":").map(Number);
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: task.timezone || "Asia/Shanghai", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
    });
  } catch { return null; }
  const wall = (at: number) => {
    const v = Object.fromEntries(format.formatToParts(at).map(p => [p.type, Number(p.value)]));
    return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute);
  };
  const day = 86400000;
  const resolve = (target: number) => {
    const candidates = [target - day, target + day].map(at => target - (wall(at) - at));
    const exact = candidates.filter(at => wall(at) === target);
    return exact.length ? Math.min(...exact) : Math.max(...candidates);
  };
  const local = new Date(wall(from.getTime()));
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, minute);
  if (task.frequency === "once") {
    if (!task.run_date || !/^\d{4}-\d\d-\d\d$/.test(task.run_date)) return null;
    const date = new Date(task.run_date + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== task.run_date) return null;
    const at = resolve(date.getTime() + (hour * 60 + minute) * 60000);
    return at > from.getTime() ? new Date(at).toISOString() : null;
  }
  const target = Number(task.schedule_day ?? 1);
  for (let i = 0; i <= 31; i++) {
    const date = new Date(start + i * day);
    if (task.frequency === "weekly" && date.getUTCDay() !== clamp(target,0,6)) continue;
    if (task.frequency === "monthly" && date.getUTCDate() !== clamp(target,1,28)) continue;
    if (!["daily","weekly","monthly"].includes(task.frequency || "")) return null;
    const at = resolve(date.getTime());
    if (at > from.getTime()) return new Date(at).toISOString();
  }
  return null;
}

export async function listTasks(env: Env): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare(
    `SELECT t.*,
      (SELECT status FROM ai_task_runs r WHERE r.task_id=t.id ORDER BY started_at DESC LIMIT 1) AS last_status,
      (SELECT summary FROM ai_task_runs r WHERE r.task_id=t.id ORDER BY started_at DESC LIMIT 1) AS last_summary
     FROM ai_tasks t ORDER BY t.updated_at DESC LIMIT 300`
  ).all<Record<string, unknown>>();
  return results ?? [];
}

export async function getTask(env: Env, id: string): Promise<Record<string, unknown> | null> {
  return await env.DB.prepare("SELECT * FROM ai_tasks WHERE id=?").bind(id).first<Record<string, unknown>>();
}

export async function createTask(env: Env, input: TaskInput): Promise<string> {
  const id = uid("task");
  const ts = nowIso();
  const rawTrigger = input.trigger_mode === "scheduled" ? "schedule" : input.trigger_mode;
  const trigger = ["schedule", "manual", "hybrid"].includes(rawTrigger || "") ? rawTrigger! : "manual";
  const frequency = ["once", "daily", "weekly", "monthly"].includes(input.frequency || "") ? input.frequency! : "daily";
  const next = trigger === "manual" ? null : computeNextRun({ frequency, schedule_time: input.schedule_time, schedule_day: input.schedule_day, run_date: input.run_date, timezone: input.timezone });
  await env.DB.prepare(
    `INSERT INTO ai_tasks (id,name,task_type,description,scope_type,store_id,product_id,trigger_mode,frequency,schedule_time,schedule_day,run_date,timezone,data_source,config_json,enabled,status,next_run_at,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    id, input.name.trim(), input.task_type, input.description || null, input.scope_type || "global",
    input.store_id || null, input.product_id || null, trigger, frequency, input.schedule_time || "09:00",
    input.schedule_day ?? null, input.run_date || null, input.timezone || "Asia/Shanghai", input.data_source || null,
    json(input.config_json ?? {}), input.enabled === 0 ? 0 : 1, "pending", next, ts, ts
  ).run();
  return id;
}

export async function updateTask(env: Env, id: string, patch: Record<string, unknown>): Promise<void> {
  const current = await getTask(env, id);
  if (!current) throw new Error("TASK_NOT_FOUND");
  const trigger = s(patch.trigger_mode || current.trigger_mode);
  const frequency = s(patch.frequency || current.frequency);
  const timezone = s(patch.timezone || current.timezone);
  const scheduleTime = s(patch.schedule_time || current.schedule_time);
  const scheduleDay = patch.schedule_day !== undefined ? n(patch.schedule_day) : n(current.schedule_day);
  const runDate = s(patch.run_date || current.run_date || "");
  const enabled = patch.enabled !== undefined ? (Number(patch.enabled) ? 1 : 0) : Number(current.enabled);
  const next = trigger === "manual" || !enabled ? null : computeNextRun({ frequency, schedule_time: scheduleTime, schedule_day: scheduleDay ?? undefined, run_date: runDate, timezone });
  const sets: string[] = []; const binds: unknown[] = [];
  for (const k of ["name", "task_type", "description", "scope_type", "store_id", "product_id", "trigger_mode", "frequency", "schedule_time", "timezone", "data_source"]) {
    if (patch[k] !== undefined) { sets.push(`${k}=?`); binds.push(patch[k] === "" ? null : patch[k]); }
  }
  if (patch.schedule_day !== undefined) { sets.push("schedule_day=?"); binds.push(patch.schedule_day); }
  if (patch.run_date !== undefined) { sets.push("run_date=?"); binds.push(patch.run_date || null); }
  if (patch.config_json !== undefined) { sets.push("config_json=?"); binds.push(typeof patch.config_json === "string" ? patch.config_json : json(patch.config_json)); }
  if (patch.enabled !== undefined) { sets.push("enabled=?"); binds.push(enabled); }
  if (patch.status !== undefined) { sets.push("status=?"); binds.push(patch.status); }
  sets.push("next_run_at=?","updated_at=?"); binds.push(next, nowIso(), id);
  await env.DB.prepare(`UPDATE ai_tasks SET ${sets.join(",")} WHERE id=?`).bind(...binds).run();
}

export async function listTaskRuns(env: Env, taskId?: string, limit = 100): Promise<Record<string, unknown>[]> {
  const where = taskId ? "WHERE r.task_id=?" : "";
  const { results } = await env.DB.prepare(
    `SELECT r.*, t.name AS task_name, t.task_type FROM ai_task_runs r LEFT JOIN ai_tasks t ON t.id=r.task_id ${where} ORDER BY r.started_at DESC LIMIT ?`
  ).bind(...(taskId ? [taskId, limit] : [limit])).all<Record<string, unknown>>();
  return results ?? [];
}

export async function runTask(env: Env, taskId: string, source: "manual" | "schedule" = "manual", scheduledFor?: string): Promise<Record<string, unknown>> {
  const task = await getTask(env, taskId);
  if (!task) throw new Error("TASK_NOT_FOUND");
  if (Number(task.enabled) !== 1 && source === "schedule") return { skipped: true, reason: "disabled" };
  const ts = nowIso();
  const runId = uid("trun");
  const config = parseJson<Record<string, unknown>>(task.config_json, {}) || {};
  const slot = s(task.next_run_at);
  if (source === "schedule" && (!slot || slot !== scheduledFor || slot > ts || task.trigger_mode === "manual")) {
    return { skipped: true, reason: "stale_schedule" };
  }
  const key = source === "schedule"
    ? JSON.stringify([taskId, task.store_id, task.product_id, config.item_key, config.rule_version, slot])
    : runId;
  if (source === "schedule") {
    // Keep the prior attempt and free its unique key only after two cron intervals.
    const cutoff = new Date(Date.parse(ts) - 30 * 60000).toISOString();
    await env.DB.prepare(
      "UPDATE ai_task_runs SET status='failed',finished_at=?,error='LEASE_EXPIRED',run_key=run_key||'|'||id WHERE run_key=? AND status='running' AND started_at<=?"
    ).bind(ts,key,cutoff).run();
  }
  try {
    await env.DB.prepare(
      `INSERT INTO ai_task_runs (id,task_id,run_key,trigger_source,status,started_at,data_source,data_completeness) VALUES (?,?,?,?,?,?,?,?)`
    ).bind(runId, taskId, key, source, "running", ts, task.data_source || null, null).run();
  } catch (error) {
    const existing = await env.DB.prepare("SELECT * FROM ai_task_runs WHERE run_key=?").bind(key).first();
    if (!existing) throw error;
    return { skipped: true, reason: "duplicate", run: existing };
  }
  await env.DB.prepare("UPDATE ai_tasks SET status='running', updated_at=? WHERE id=?").bind(ts, taskId).run();
  const next = source === "schedule"
      ? computeNextRun({ frequency: s(task.frequency), schedule_time: s(task.schedule_time), schedule_day: n(task.schedule_day) ?? undefined, run_date: s(task.run_date), timezone: s(task.timezone) })
    : task.next_run_at;
  let result: Record<string, unknown> = {};
  try {
    const type = s(task.task_type);

    if (type === "sync_store") {
      const storeId = s(task.store_id);
      if (!storeId) throw new Error("STORE_REQUIRED");
      const job = await products.startSync(env, storeId);
      const progress = await products.syncBatch(env, storeId, 0, job, 50);
      result = { type, ...progress, note: "单次最多 50 行，下一次继续" };
    } else if (type === "sync_product") {
      if (!task.product_id) throw new Error("PRODUCT_REQUIRED");
      result = { type, forecast: await ops.computeForecast(env, s(task.product_id), 14) };
    } else if (type === "competitor_analysis") {
      const comps = await ops.syncAllCompetitors(env);
      result = { type, competitors: comps };
    } else if (type === "inspection") {
      const itemKey = s(config.item_key) || "rhythm";
      result = { type, inspection: await runInspection(env, { itemKey, taskId, productId: s(task.product_id) || undefined, storeId: s(task.store_id) || undefined }) };
    } else {
      result = await buildAnalysis(env, type, s(task.product_id) || undefined, s(task.store_id) || undefined);
    }
    const status = result.data_completeness === "insufficient" ? "insufficient" : "completed";
    const summary = s(result.summary) || (status === "insufficient" ? "数据不足，未能形成结论" : "任务执行完成");
    const finished = nowIso();
    await env.DB.batch([
      env.DB.prepare(
      `UPDATE ai_task_runs SET status=?,finished_at=?,data_completeness=?,summary=?,problems=?,ai_conclusion=?,suggestions=?,result_json=? WHERE id=? AND run_key=?`
    ).bind(status, finished, s(result.data_completeness) || "partial", summary, s(result.problems) || null, s(result.ai_conclusion) || null, s(result.suggestions) || null, json(result), runId, key),
      env.DB.prepare("UPDATE ai_tasks SET status=?,last_run_at=?,next_run_at=?,last_result=?,last_error=NULL,updated_at=? WHERE id=? AND updated_at=? AND EXISTS(SELECT 1 FROM ai_task_runs WHERE id=? AND run_key=?)")
      .bind(status, finished, next, summary.slice(0, 500), finished, taskId, ts, runId, key)
    ]);
    return { run_id: runId, status, summary, result };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "TASK_FAILED";
    const finished = nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE ai_task_runs SET status='failed',finished_at=?,error=?,summary=? WHERE id=? AND run_key=?").bind(finished, msg.slice(0, 500), "执行失败", runId, key),
      env.DB.prepare("UPDATE ai_tasks SET status='failed',last_run_at=?,last_error=?,updated_at=?,next_run_at=? WHERE id=? AND updated_at=? AND EXISTS(SELECT 1 FROM ai_task_runs WHERE id=? AND run_key=?)").bind(finished, msg.slice(0, 500), finished, next, taskId, ts, runId, key)
    ]);
    return { run_id: runId, status: "failed", error: msg };
  }
}

export async function runDueTasks(env: Env): Promise<{ ran: number; skipped: number }> {
  const now = nowIso();
  const { results } = await env.DB.prepare(
    "SELECT id,next_run_at FROM ai_tasks WHERE enabled=1 AND trigger_mode!='manual' AND next_run_at IS NOT NULL AND next_run_at<=? ORDER BY next_run_at LIMIT 5"
  ).bind(now).all<{ id: string; next_run_at: string }>();
  let ran = 0, skipped = 0;
  for (const row of results ?? []) {
    const scheduledFor = row.next_run_at;
    const r = await runTask(env, row.id, "schedule", scheduledFor);
    if (r.skipped) skipped += 1; else ran += 1;
  }
  return { ran, skipped };
}

async function buildAnalysis(env: Env, type: string, productId?: string, storeId?: string): Promise<Record<string, unknown>> {
  if (!productId && storeId) return await buildStoreAnalysis(env, type, storeId);
  return await buildProductAnalysis(env, type, productId);
}

async function buildStoreAnalysis(env: Env, type: string, storeId: string): Promise<Record<string, unknown>> {
  const store = await env.DB.prepare("SELECT * FROM product_stores WHERE store_id=?").bind(storeId).first<Record<string, unknown>>();
  const { results } = await env.DB.prepare("SELECT id FROM product_catalog WHERE store_id=? AND is_active=1 AND node_type!='parent' ORDER BY last_seen_at DESC, asin LIMIT 5").bind(storeId).all<{ id: string }>();
  const rows = results ?? [];
  if (!rows.length) return { data_completeness: "insufficient", summary: `店铺 ${s(store?.store_name) || storeId} 暂无已同步产品`, problems: "店铺下无可用产品", ai_conclusion: "数据不足", suggestions: "先同步店铺产品，再执行经营分析" };
  const items: { product_id: string; name: string; summary: string; completeness: string; problems: string }[] = [];
  for (const row of rows) {
    const r = await buildProductAnalysis(env, type, row.id);
    items.push({ product_id: row.id, name: s((r as Record<string, unknown>).product_name) || row.id, summary: s(r.summary), completeness: s(r.data_completeness), problems: s(r.problems) });
  }
  const problems = items.filter((x) => x.problems).map((x) => `${x.name}：${x.problems}`);
  const complete = items.filter((x) => x.completeness === "complete").length;
  const completeness = complete === items.length ? "complete" : complete > 0 ? "partial" : "insufficient";
  const summary = `店铺 ${s(store?.store_name) || storeId}：本次实时读取 ${items.length} 个产品（按最近同步顺序，最多 5 个）。\n` + items.map((x) => `- ${x.name}：${x.summary}`).join("\n");
  return {
    type, store_id: storeId, data_completeness: completeness, summary,
    problems: problems.join("；"), ai_conclusion: problems.length ? `发现 ${problems.length} 项问题：${problems.join("；")}` : "本次读取的产品未发现明显异常",
    suggestions: problems.length ? "先处理实时数据缺口和异常产品，再扩展到更多产品。" : "保持现有节奏，按周复盘。",
    metrics: { store_id: storeId, product_count: items.length, products: items }
  };
}

async function buildProductAnalysis(env: Env, type: string, productId?: string): Promise<Record<string, unknown>> {
  const pid = productId || "";
  if (!pid) {
    return { data_completeness: "insufficient", summary: "缺少产品范围，无法分析", problems: "任务未关联产品，且店铺下无可用产品", ai_conclusion: "数据不足", suggestions: "请在任务中指定产品" };
  }
  const detail = await ops.getProductDetail(env, pid, 14);
  if (!detail) return { data_completeness: "insufficient", summary: "产品不存在", problems: "未找到产品档案" };
  const d = detail as Record<string, unknown>;
  const snap = (d.snapshot || null) as Record<string, unknown> | null;
  const forecast = (d.forecast || null) as Record<string, unknown> | null;
  const plans = (d.price_plans || []) as Record<string, unknown>[];
  const comps = (d.competitors || []) as Record<string, unknown>[];
  const ctx = await getLiveContext(env, pid);
  const productName = ctx?.productName || s(d.display_name) || s(d.sku) || pid;
  const liveSnap = ctx ? await live.fetchLiveProduct(env, { productId: pid, storeId: ctx.storeId, asin: ctx.asin, msku: s(ctx.product.sku), mid: ctx.mid, currency: ctx.currency, include: ["listing", "performance", "profit", "competitor"] }) : null;
  const problems: string[] = [];
  if (!snap) problems.push("缺少库存/销量快照");
  if (!forecast || forecast.available_qty === null) problems.push("库存预测不可用");
  const days = forecast ? n(forecast.days_left) : null;
  if (days !== null && days <= 15) problems.push(`预计可售 ${days.toFixed(1)} 天，存在断货风险`);
  if (snap && n(snap.available_qty) === 0) problems.push("当前无可售库存");
  if (liveSnap?.errors.length) problems.push(`实时数据缺口：${liveErrorText(liveSnap.errors)}`);
  if (liveSnap?.listing?.available_qty === 0) problems.push("领星实时可售库存为 0");
  if (liveSnap?.profit?.gross_profit !== null && liveSnap?.profit?.gross_profit !== undefined && liveSnap.profit.gross_profit < 0) problems.push(`近90天利润为负（${liveSnap.profit.gross_profit} ${liveSnap.profit.currency}）`);
  const activePlan = plans.find((p) => s(p.status) === "active" || s(p.start_date) <= today() && s(p.end_date) >= today());
  const summary = `${s(d.display_name) || s(d.sku) || pid}：${liveSnap ? liveSnapshotSummary(liveSnap, ctx!) : snap ? `可售 ${n(snap.available_qty) ?? "—"}、14 天日均 ${n(snap.avg_14) ?? "—"}` : "无库存快照"}${forecast ? `，预计 ${n(forecast.days_left)?.toFixed(1) ?? "—"} 天售罄` : ""}${activePlan ? `，当前价格计划 ${activePlan.price} ${activePlan.currency || ""}` : "，无生效价格计划"}`;
  const conclusion = problems.length ? `发现 ${problems.length} 项风险：${problems.join("；")}` : "当前未发现库存或价格计划的明显异常";
  const suggestions = problems.length ? "建议先核对实时数据缺口与异常项，再决定是否补货、调价或暂停活动。" : "保持现有节奏，按日巡检继续观察。";
  return {
    type, product_id: pid, product_name: productName, data_completeness: liveSnap ? liveSnap.completeness : snap ? "partial" : "insufficient",
    summary, problems: problems.join("；"), ai_conclusion: conclusion, suggestions,
    metrics: {
      snapshot: snap, forecast, competitor_count: comps.length,
      live: liveSnap ? {
        source: "lingxing-mcp", fetched_at: liveSnap.fetched_at, completeness: liveSnap.completeness,
        listing: liveSnap.listing ? { price: liveSnap.listing.price, available_qty: liveSnap.listing.available_qty, small_rank: liveSnap.listing.small_rank } : null,
        performance: liveSnap.performance ? { amount: liveSnap.performance.amount, sessions: liveSnap.performance.sessions, buy_box_percentage: liveSnap.performance.buy_box_percentage } : null,
        profit: liveSnap.profit ? { gross_profit: liveSnap.profit.gross_profit, gross_margin: liveSnap.profit.gross_margin, currency: liveSnap.profit.currency } : null,
        errors: liveSnap.errors
      } : null
    }
  };
}

/* ------------------------------ 巡检中心 ------------------------------ */

export async function listInspectionItems(env: Env): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM inspection_items ORDER BY builtin DESC, category, name").all<Record<string, unknown>>();
  return results ?? [];
}

export async function createInspectionItem(env: Env, input: Record<string, unknown>): Promise<string> {
  const id = uid("insp");
  const ts = nowIso();
  await env.DB.prepare(
    `INSERT INTO inspection_items (id,key,name,category,description,target_type,store_id,product_id,data_source,fields,frequency,condition_text,normal_range,warn_threshold,critical_threshold,analysis_rule,output_format,risk_level,enabled,builtin,status,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,'active',?,?)`
  ).bind(
    id, s(input.key) || `custom_${id.slice(-8)}`, s(input.name) || "自定义巡检", s(input.category) || "custom",
    s(input.description) || null, s(input.target_type) || "product", s(input.store_id) || null, s(input.product_id) || null,
    s(input.data_source) || "AI-1 D1", s(input.fields) || null, s(input.frequency) || "daily", s(input.condition_text) || null,
    s(input.normal_range) || null, s(input.warn_threshold) || null, s(input.critical_threshold) || null,
    s(input.analysis_rule) || null, s(input.output_format) || null, s(input.risk_level) || "medium",
    input.enabled === 0 ? 0 : 1, ts, ts
  ).run();
  return id;
}

export async function updateInspectionItem(env: Env, id: string, patch: Record<string, unknown>): Promise<void> {
  const sets: string[] = []; const binds: unknown[] = [];
  for (const k of ["name","category","description","target_type","store_id","product_id","data_source","fields","frequency","condition_text","normal_range","warn_threshold","critical_threshold","analysis_rule","output_format","risk_level","status"]) {
    if (patch[k] !== undefined) { sets.push(`${k}=?`); binds.push(patch[k] === "" ? null : patch[k]); }
  }
  if (patch.enabled !== undefined) { sets.push("enabled=?"); binds.push(Number(patch.enabled) ? 1 : 0); }
  if (!sets.length) return;
  sets.push("updated_at=?"); binds.push(nowIso(), id);
  await env.DB.prepare(`UPDATE inspection_items SET ${sets.join(",")} WHERE id=?`).bind(...binds).run();
}

function resultFromDiff(diffPct: number, warn = 3, critical = 10): string {
  const a = Math.abs(diffPct);
  if (a >= critical) return "critical";
  if (a >= warn) return "warning";
  return "normal";
}

async function latestSnapshots(env: Env, productId: string, limit = 2): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM product_inventory_snapshots WHERE product_id=? ORDER BY business_date DESC, observed_at DESC LIMIT ?"
  ).bind(productId, limit).all<Record<string, unknown>>();
  return results ?? [];
}

async function latestPrice(env: Env, productId: string): Promise<Record<string, unknown> | null> {
  return await env.DB.prepare(
    "SELECT * FROM product_price_observations WHERE product_id=? AND price_type='listing' ORDER BY business_date DESC, observed_at DESC LIMIT 1"
  ).bind(productId).first<Record<string, unknown>>();
}

export async function runInspection(env: Env, opts: { itemKey?: string; itemId?: string; taskId?: string; productId?: string; storeId?: string }): Promise<Record<string, unknown>> {
  const item = opts.itemId
    ? await env.DB.prepare("SELECT * FROM inspection_items WHERE id=?").bind(opts.itemId).first<Record<string, unknown>>()
    : await env.DB.prepare("SELECT * FROM inspection_items WHERE key=?").bind(opts.itemKey || "rhythm").first<Record<string, unknown>>();
  if (!item) throw new Error("INSPECTION_ITEM_NOT_FOUND");
  if (Number(item.enabled) !== 1) throw new Error("INSPECTION_ITEM_DISABLED");
  const started = nowIso();
  const runId = uid("irun");
  await env.DB.prepare("INSERT INTO inspection_runs (id,item_id,task_id,status,started_at) VALUES (?,?,?,?,?)")
    .bind(runId, item.id, opts.taskId || null, "running", started).run();
  try {
    const status = s(item.status);
    if (status === "pending") {
      await env.DB.prepare("INSERT INTO inspection_findings (id,run_id,item_id,store_id,product_id,checked_at,actual_data,rule_version,result,reason,ai_analysis,suggestion,source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uid("ifnd"), runId, item.id, opts.storeId || null, opts.productId || null, started, null, `v${n(item.version) || 1}`, "pending", "所需数据源尚未接入", "无法执行检查，未生成推断值", "接入数据源后重新巡检", item.data_source || null).run();
      await env.DB.prepare("UPDATE inspection_runs SET status='pending',finished_at=?,summary=?,findings_count=1 WHERE id=?").bind(nowIso(), "数据源待接入", runId).run();
      return { run_id: runId, status: "pending", findings: 1, summary: "数据源待接入" };
    }
    let productIds: string[] = [];
    const scanLimit = LIVE_KEYS.has(s(item.key)) ? 5 : 20;
    const oneProductOnly = STORE_LEVEL_LIVE_KEYS.has(s(item.key));
    if (opts.productId) productIds = [opts.productId];
    else if (opts.storeId) {
      const { results } = await env.DB.prepare("SELECT id FROM product_catalog WHERE store_id=? AND is_active=1 AND node_type!='parent' ORDER BY asin LIMIT ?").bind(opts.storeId, scanLimit).all<{ id: string }>();
      productIds = (results ?? []).map((r) => r.id);
    } else {
      const { results } = await env.DB.prepare("SELECT id FROM product_catalog WHERE is_active=1 AND node_type!='parent' ORDER BY last_seen_at DESC LIMIT ?").bind(scanLimit).all<{ id: string }>();
      productIds = (results ?? []).map((r) => r.id);
    }
    if (oneProductOnly) productIds = productIds.slice(0, 1);
    let findings = 0;
    for (const pid of productIds) {
      const f = await evaluateItem(env, item, pid);
      if (!f) continue;
      await env.DB.prepare("INSERT INTO inspection_findings (id,run_id,item_id,store_id,product_id,checked_at,actual_data,rule_version,result,reason,ai_analysis,suggestion,source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uid("ifnd"), runId, item.id, opts.storeId || null, pid, started, json(f.actual), `v${n(item.version) || 1}`, f.result, f.reason || null, f.analysis || null, f.suggestion || null, item.data_source || null).run();
      findings += 1;
    }
    const summary = findings ? `已检查 ${findings} 个产品` : "没有可检查的产品";
    await env.DB.prepare("UPDATE inspection_runs SET status='completed',finished_at=?,summary=?,findings_count=? WHERE id=?").bind(nowIso(), summary, findings, runId).run();
    return { run_id: runId, status: "completed", findings, summary };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "INSPECTION_FAILED";
    await env.DB.prepare("UPDATE inspection_runs SET status='failed',finished_at=?,error=? WHERE id=?").bind(nowIso(), msg.slice(0, 300), runId).run();
    return { run_id: runId, status: "failed", error: msg };
  }
}

const LIVE_KEYS = new Set(["buybox", "profit", "ranking", "inventory_age", "ad_budget", "ad_group", "ad_share", "search_term", "shipment", "promotion_words", "traffic"]);
const STORE_LEVEL_LIVE_KEYS = new Set(["ad_budget", "ad_group"]);

function itemThreshold(item: Record<string, unknown>, key: string): number | null {
  return n(item[key]);
}

async function evaluateLiveItem(env: Env, item: Record<string, unknown>, productIdValue: string, key: string): Promise<{ result: string; actual: unknown; reason?: string; analysis?: string; suggestion?: string }> {
  const ctx = await getLiveContext(env, productIdValue);
  if (!ctx || !ctx.asin) return { result: "insufficient", actual: null, reason: "产品缺少 ASIN，无法调用领星 MCP", suggestion: "先同步产品资料" };
  const checkedAt = nowIso();
  if (key === "buybox") {
    const [perf, comp] = await Promise.all([
      live.fetchPerformance(env, ctx.storeId, ctx.asin, ctx.mid, 30, ctx.currency),
      live.fetchCompetitor(env, ctx.asin)
    ]);
    const p = perf.data, c = comp.data;
    if (!p && !c) return { result: "insufficient", actual: { errors: [perf.error, comp.error] }, reason: `Buy Box 数据读取失败：${[perf.error?.message, comp.error?.message].filter(Boolean).join("；") || "上游无返回"}`, suggestion: "检查领星 MCP 连接后重试" };
    const price = c?.buybox_price ?? null;
    const pct = p?.buy_box_percentage ?? null;
    const threshold = itemThreshold(item, "warn_threshold");
    let result = "normal";
    let reason = "已读取 Buy Box 价格与占比";
    if (pct === 0) { result = "warning"; reason = "Buy Box 占比为 0"; }
    else if (threshold !== null && pct !== null && pct < threshold) { result = "warning"; reason = `Buy Box 占比 ${pct}% 低于阈值 ${threshold}%`; }
    return {
      result, actual: { buybox_price: price, buybox_percentage: pct, price: p?.amount ?? null, fba_seller_num: c?.fba_seller_num ?? null, fbm_seller_num: c?.fbm_seller_num ?? null, small_rank: c?.small_ranks ?? [], checked_at: checkedAt, completeness: "partial" },
      reason, analysis: "领星当前可返回 Buy Box 价格、趋势、卖家数量与 Buy Box 占比；未返回购物车归属卖家/是否本店获得购物车，不能判定购物车归属。", suggestion: pct === 0 ? "核对 Listing 价格、配送方式与竞品价格" : "继续观察 Buy Box 占比与价格变化"
    };
  }
  if (key === "profit") {
    const r = await live.fetchProfit(env, ctx.storeId, ctx.asin, 90, ctx.currency);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得利润字段", suggestion: "确认领星成本、佣金与广告费用是否完整" };
    const p = r.data;
    if (p.gross_profit === null || p.gross_margin === null) return { result: "insufficient", actual: { gross_profit: p.gross_profit, gross_margin: p.gross_margin }, reason: "利润字段不完整", suggestion: "补齐成本后重试" };
    const threshold = itemThreshold(item, "warn_threshold");
    let result = p.gross_profit < 0 ? "critical" : "normal";
    let reason = `近90天利润 ${p.gross_profit} ${p.currency}，毛利率 ${(p.gross_margin * 100).toFixed(1)}%（领星口径）`;
    if (result === "normal" && threshold !== null && p.gross_margin * 100 < threshold) { result = "warning"; reason = `毛利率 ${(p.gross_margin * 100).toFixed(1)}% 低于阈值 ${threshold}%`; }
    return { result, actual: { gross_profit: p.gross_profit, gross_margin: p.gross_margin, unit_profit: p.unit_profit, amount: p.amount, volume: p.volume, purchase_costs: p.purchase_costs, logistics_costs: p.logistics_costs, fulfillment_fee: p.fulfillment_fee, selling_fee: p.selling_fee, ad_spend: p.ad_spend, currency: p.currency, basis: p.basis, checked_at: checkedAt }, reason, analysis: "按领星订单利润口径汇总销售价、采购成本、物流成本、平台费用与广告费用；不等同于亚马逊官方利润口径。", suggestion: p.gross_profit < 0 ? "优先核对采购、物流、FBA 与广告费用，暂停亏损放量" : "保持成本监控" };
  }
  if (key === "ranking") {
    const r = await live.fetchListing(env, ctx.storeId, ctx.asin, s(ctx.product.sku));
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得小类排名", suggestion: "稍后重试或检查 Listing 是否可读" };
    const l = r.data;
    if (!l.small_rank.length) return { result: "insufficient", actual: { asin: l.asin, small_rank: [] }, reason: "上游未返回该 ASIN 所属商品小类排名", suggestion: "稍后重试，不得用自然排名或大类排名代替" };
    const first = l.small_rank[0];
    const threshold = itemThreshold(item, "warn_threshold");
    const result = threshold !== null && first.rank > threshold ? "warning" : "normal";
    return { result, actual: { asin: l.asin, small_rank: l.small_rank, cate_rank: l.cate_rank, category: first.category, rank: first.rank, checked_at: checkedAt }, reason: `ASIN ${l.asin} 在商品小类「${first.category}」排名 #${first.rank}`, analysis: "小类排名定义为该 ASIN 在其所属商品小类中的排名；本结果不使用自然排名、广告排名或大类排名替代。", suggestion: threshold !== null && first.rank > threshold ? "排查流量、转化与竞品动作" : "保持观察" };
  }
  if (key === "inventory_age") {
    const r = await live.fetchInventoryAge(env, ctx.storeId, ctx.mid, ctx.asin);
    if (!r.ok || !r.data || !r.data.available) return { result: "insufficient", actual: { error: r.error }, reason: "库龄工具当前返回空数据，无法判断库龄区间", suggestion: "确认该店铺是否开通库龄报表权限；在取得数据前保持待接入" };
    const buckets = r.data.buckets;
    const long = buckets.some((b) => /365|360|270|181/.test(b.label) && (b.quantity ?? 0) > 0);
    return { result: long ? "warning" : "normal", actual: { buckets, checked_at: checkedAt }, reason: long ? "存在 181 天以上库龄库存" : "已读取库龄区间", analysis: "库龄字段按领星返回的区间汇总；区间含义以领星报表为准。", suggestion: long ? "评估长期仓储费与清仓节奏" : "保持观察" };
  }
  if (key === "ad_budget" || key === "ad_group") {
    const r = await live.fetchAds(env, ctx.storeId, ctx.asin, 30);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得广告数据", suggestion: "确认广告账号已授权并绑定该店铺" };
    const a = r.data;
    if (key === "ad_budget") {
      if (!a.campaign_count) return { result: "insufficient", actual: { campaign_count: 0 }, reason: "近30天该店铺没有广告活动记录", suggestion: "确认广告活动是否关联该 ASIN" };
      if (a.budget_total === null || a.spend_total === null) return { result: "insufficient", actual: { scope: "store" }, reason: "店铺预算或花费字段不完整", suggestion: "请核对广告报表" };
      const over = a.budget_total !== null && a.spend_total !== null && a.spend_total > a.budget_total;
      return { result: a.over_budget_count > 0 || over ? "warning" : "normal", actual: { scope: "store", store_id: ctx.storeId, asin_filter_supported: false, campaign_count: a.campaign_count, budget_total: a.budget_total, spend_total: a.spend_total, sales_total: a.sales_total, acos: a.acos, roas: a.roas, over_budget_count: a.over_budget_count, top_campaigns: a.campaigns.slice(0, 3), note: a.note, checked_at: checkedAt }, reason: (a.over_budget_count > 0 || over ? "存在超预算或预算使用异常" : "广告活动预算与花费已读取") + "（店铺级，领星无法按 ASIN 过滤）", analysis: "按店铺活动预算与实际花费对比；领星返回的汇总空行已跳过。该报表不能按 ASIN 隔离。", suggestion: a.over_budget_count > 0 ? "核对超预算活动并调整预算或竞价" : "保持每日预算监控" };
    }
    if (!a.group_count) return { result: "insufficient", actual: { group_count: 0 }, reason: "近30天该店铺没有广告组记录", suggestion: "确认广告组是否关联该 ASIN" };
    if (a.groups.some(g => g.spend === null || g.orders === null)) return { result: "insufficient", actual: { scope: "store" }, reason: "店铺广告组花费或订单不完整", suggestion: "请核对广告组报表" };
    const zeroOrder = a.groups.filter(g => g.spend !== null && g.spend > 0 && g.orders === 0);
    return { result: zeroOrder.length ? "warning" : "normal", actual: { scope: "store", store_id: ctx.storeId, asin_filter_supported: false, group_count: a.group_count, zero_order_spend_groups: zeroOrder.length, top_groups: a.groups.slice(0, 5), note: a.note, checked_at: checkedAt }, reason: (zeroOrder.length ? `${zeroOrder.length} 个广告组有花费但无订单` : "广告组曝光、点击、花费与转化已读取") + "（店铺级，领星无法按 ASIN 过滤）", analysis: "按店铺广告组汇总曝光、点击、花费、订单、ACOS、ROAS；不调整广告，不能声称按 ASIN 隔离。", suggestion: zeroOrder.length ? "检查搜索词与否定词，必要时降低无效花费" : "保持观察" };
  }
  if (key === "ad_share") {
    const r = await live.fetchPerformance(env, ctx.storeId, ctx.asin, ctx.mid, 30, ctx.currency);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得销售与广告字段", suggestion: "稍后重试" };
    const p = r.data;
    if (p.amount === null || p.amount <= 0) return { result: "insufficient", actual: { amount: p.amount, ad_sales: p.ad_sales, ad_spend: p.ad_spend }, reason: "总销售额为 0，ACOS/TACOS 无法计算", suggestion: "确认统计周期内是否有成交" };
    const adSales = p.ad_sales ?? 0, spend = p.ad_spend ?? 0;
    const acos = adSales ? spend / adSales : null;
    const tacos = spend / p.amount;
    const adShare = adSales / p.amount;
    const threshold = itemThreshold(item, "warn_threshold");
    const result = threshold !== null && tacos * 100 > threshold ? "warning" : "normal";
    return { result, actual: { amount: p.amount, ad_sales: adSales, ad_spend: spend, acos, tacos, ad_sales_share: adShare, formulas: { acos: "广告花费/广告销售额", tacos: "广告花费/总销售额", ad_sales_share: "广告销售额/总销售额" }, checked_at: checkedAt }, reason: `ACOS ${acos === null ? "—" : `${(acos * 100).toFixed(1)}%`}，TACOS ${(tacos * 100).toFixed(1)}%，广告销售占比 ${(adShare * 100).toFixed(1)}%`, analysis: "ACOS、TACOS、广告销售占比均按本次 MCP 返回字段现场计算；字段缺失时不输出确定值。", suggestion: threshold !== null && tacos * 100 > threshold ? "检查广告花费结构与自然流量" : "保持观察" };
  }
  if (key === "search_term") {
    if (!ctx.parentAsin) return { result: "insufficient", actual: { parent_asin: null }, reason: "缺少父 ASIN，无法按产品过滤搜索词", suggestion: "先同步父子 ASIN 关系" };
    const r = await live.fetchSearchTerms(env, ctx.storeId, ctx.parentAsin, 30);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得搜索词报告", suggestion: "确认广告账号授权与日期范围" };
    if (!r.data.terms.length) return { result: "insufficient", actual: { total: 0, scope: r.data.scope }, reason: "近30天没有搜索词记录", suggestion: "确认广告活动是否投放搜索词" };
    const waste = r.data.terms.filter((t) => (t.spend ?? 0) > 0 && (t.orders ?? 0) === 0);
    return { result: waste.length ? "warning" : "normal", actual: { total: r.data.total, sample_count: r.data.terms.length, waste_count: waste.length, top_terms: r.data.terms.slice(0, 5), scope: r.data.scope, checked_at: checkedAt }, reason: waste.length ? `${waste.length} 个搜索词有花费无订单` : "已读取搜索词表现", analysis: "搜索词报告中的 searchrank 是搜索词报告排名字段，不能等同于自然排名。", suggestion: waste.length ? "检查搜索词相关性并添加否定词" : "保持观察" };
  }
  if (key === "shipment") {
    const r = await live.fetchShipments(env, ctx.storeId, ctx.mid, ctx.asin);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得货件数据", suggestion: "稍后重试" };
    if (!r.data.length) return { result: "insufficient", actual: { shipments: 0 }, reason: "近120天没有该 ASIN 的货件记录", suggestion: "确认货件是否已创建或是否属于其他店铺" };
    const overdue = r.data.filter((x) => !x.closed && x.expected_end && x.expected_end < today());
    return { result: overdue.length ? "warning" : "normal", actual: { count: r.data.length, overdue: overdue.length, shipments: r.data.slice(0, 5), checked_at: checkedAt }, reason: overdue.length ? `${overdue.length} 个货件预计送达日期已过且未关闭` : "已读取货件状态与预计送达", analysis: "按货件状态、预计送达、签收数量判断；部分货件无 expected_arrival_date，缺失时不推断。", suggestion: overdue.length ? "联系物流核对延误并更新预计到仓" : "保持跟踪" };
  }
  if (key === "promotion_words") {
    const r = await live.fetchKeywordRanking(env, ctx.asin);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得关键词监控数据", suggestion: "稍后重试" };
    if (!r.data.tracked || !r.data.keyword_count) return { result: "insufficient", actual: { tracked: false, keyword_count: 0 }, reason: "该 ASIN 未加入领星关键词监控", suggestion: "先在领星添加关键词监控" };
    return { result: "normal", actual: { tracked: true, keyword_count: r.data.keyword_count, note: "仅有监控词数量，上游未返回逐词自然排名", checked_at: checkedAt }, reason: `已监控 ${r.data.keyword_count} 个关键词`, analysis: "当前只能确认监控词数量，不能输出逐词自然排名。", suggestion: "如需逐词排名，需领星提供对应字段" };
  }
  if (key === "traffic") {
    const r = await live.fetchPerformance(env, ctx.storeId, ctx.asin, ctx.mid, 30, ctx.currency);
    if (!r.ok || !r.data) return { result: "insufficient", actual: { error: r.error }, reason: r.error?.message || "未取得流量字段", suggestion: "稍后重试" };
    const p = r.data;
    if (p.sessions === null && p.sessions_total === null) return { result: "insufficient", actual: { sessions: null }, reason: "上游未返回会话/流量字段", suggestion: "确认业务报告权限" };
    const sessions = p.sessions ?? p.sessions_total ?? 0;
    return { result: sessions === 0 ? "warning" : "normal", actual: { sessions, sessions_total: p.sessions_total, page_views: p.page_views, buy_box_percentage: p.buy_box_percentage, ad_sales: p.ad_sales, amount: p.amount, ad_sales_share: p.amount ? (p.ad_sales ?? 0) / p.amount : null, note: "领星未提供自然流量/广告流量拆分字段，不能输出流量来源结构", checked_at: checkedAt }, reason: sessions === 0 ? "近30天会话数为 0" : `近30天会话 ${sessions}`, analysis: "只展示总流量、Buy Box 占比与广告销售占比；没有自然/广告流量拆分字段。", suggestion: sessions === 0 ? "检查 Listing 是否在售、广告与流量入口" : "保持观察" };
  }
  return { result: "pending", actual: null, reason: "该巡检项需要新的数据源", suggestion: "接入数据源后启用" };
}

async function evaluateItem(env: Env, item: Record<string, unknown>, productId: string): Promise<{ result: string; actual: unknown; reason?: string; analysis?: string; suggestion?: string } | null> {
  const key = s(item.key);
  if (LIVE_KEYS.has(key)) return await evaluateLiveItem(env, item, productId, key);
  const snaps = await latestSnapshots(env, productId, 2);
  const latest = snaps[0] || null;
  const prev = snaps[1] || null;
  if (key === "price" || key === "underline") {
    const price = await latestPrice(env, productId);
    const cur = n(price?.price) ?? n(latest?.price);
    if (cur === null) return { result: "insufficient", actual: { price: null }, reason: "缺少实际售价", suggestion: "先同步产品数据" };
    if (key === "underline") {
      const reg = n(latest?.regular_price) ?? n(latest?.list_price);
      if (reg === null) return { result: "insufficient", actual: { regular_price: null, price: cur }, reason: "缺少划线价字段", suggestion: "等待上游返回 regular_price / list_price" };
      const diff = ((cur - reg) / reg) * 100;
      return { result: diff > 0 ? "warning" : "normal", actual: { price: cur, regular_price: reg, diff_pct: diff }, reason: diff > 0 ? "当前售价高于划线价" : "划线价正常", analysis: diff > 0 ? "划线价低于售价，参考价关系异常" : "划线价高于或等于售价", suggestion: diff > 0 ? "核对参考价与促销设置" : "保持观察" };
    }
    const plan = await env.DB.prepare("SELECT * FROM product_price_plans WHERE product_id=? AND start_date<=? AND end_date>=? AND status!='cancelled' ORDER BY start_date DESC LIMIT 1").bind(productId, today(), today()).first<Record<string, unknown>>();
    if (!plan) return { result: "normal", actual: { price: cur, plan: null }, reason: "无生效价格计划", analysis: "当前无计划价，按实际价观察", suggestion: "如需活动，补充价格计划" };
    const p = n(plan.price) || 0;
    const diff = p ? ((cur - p) / p) * 100 : 0;
    return { result: resultFromDiff(diff, 3, 10), actual: { price: cur, plan_price: p, diff_pct: diff }, reason: `实际价与计划价差异 ${diff.toFixed(1)}%`, analysis: "按当前有效价格计划对比实际售价", suggestion: Math.abs(diff) > 3 ? "核对计划是否已执行，必要时更新计划" : "保持执行" };
  }
  if (key === "rating" || key === "reviews") {
    const field = key === "rating" ? "rating" : "reviews";
    const a = latest ? n(latest[field]) : null;
    const b = prev ? n(prev[field]) : null;
    if (a === null) return { result: "insufficient", actual: { [field]: null }, reason: `缺少${field}`, suggestion: "等待上游返回评分/评论" };
    if (b === null) return { result: "normal", actual: { [field]: a }, reason: "首个有效观察", analysis: "已建立基线", suggestion: "继续每日观察" };
    const diff = a - b;
    if (key === "rating") {
      return { result: diff <= -0.5 ? "critical" : diff <= -0.2 ? "warning" : "normal", actual: { rating: a, previous: b, change: diff }, reason: `评分变化 ${diff.toFixed(2)}`, analysis: diff < 0 ? "评分出现下降" : "评分稳定或上升", suggestion: diff < 0 ? "检查差评与 Listing 变化" : "保持观察" };
    }
    return { result: diff < 0 ? "warning" : "normal", actual: { reviews: a, previous: b, change: diff }, reason: `评论数变化 ${diff}`, analysis: diff < 0 ? "评论数下降，需核对数据" : "评论数正常", suggestion: diff < 0 ? "检查评论是否被删除" : "保持观察" };
  }
  if (key === "sales") {
    if (!latest) return { result: "insufficient", actual: null, reason: "缺少销量快照", suggestion: "先同步产品数据" };
    const avg7 = n(latest.avg_7), avg30 = n(latest.avg_30);
    if (avg7 === null || avg30 === null) return { result: "insufficient", actual: { avg_7: avg7, avg_30: avg30 }, reason: "缺少完整周期销量", suggestion: "等待 7/30 天数据" };
    const diff = avg30 ? ((avg7 - avg30) / avg30) * 100 : 0;
    return { result: diff <= -50 ? "critical" : diff <= -20 ? "warning" : "normal", actual: { sales_7: latest.sales_7, sales_14: latest.sales_14, sales_30: latest.sales_30, avg_7: avg7, avg_30: avg30 }, reason: `7 天日均较 30 天 ${diff.toFixed(1)}%`, analysis: "短期日均与长期日均对比", suggestion: diff <= -20 ? "排查流量、广告与竞品动作" : "保持观察" };
  }
  if (key === "inventory") {
    const fc = await ops.computeForecast(env, productId, 14);
    const days = n(fc.days_left);
    if (days === null) return { result: "insufficient", actual: fc, reason: "无法计算可售天数", suggestion: "检查库存与销量数据" };
    return { result: days <= 15 ? "critical" : days <= 30 ? "warning" : "normal", actual: fc, reason: `预计可售 ${days.toFixed(1)} 天`, analysis: "按 14 天日均销量计算", suggestion: days <= 30 ? "评估补货与活动节奏" : "库存安全" };
  }
  if (key === "activity" || key === "rhythm") {
    const { results } = await env.DB.prepare(
      "SELECT * FROM product_calendar_events WHERE product_id=? AND end_date>=? ORDER BY start_date LIMIT 20"
    ).bind(productId, addDays(today(), -7)).all<Record<string, unknown>>();
    const events = results ?? [];
    if (!events.length) return { result: "normal", actual: { events: [] }, reason: "未来无活动", analysis: "没有需要衔接的活动", suggestion: "无需处理" };
    const overdue = events.filter((e) => s(e.end_date) < today() && s(e.actual_status) !== "completed" && s(e.status) !== "completed");
    if (overdue.length) return { result: "warning", actual: { overdue: overdue.length, events }, reason: "存在已结束但未确认完成的活动", analysis: "计划结束不等于实际完成", suggestion: "核对活动结果并更新实际状态" };
    if (key === "rhythm") {
      const fc = await ops.computeForecast(env, productId, 14);
      const days = n(fc.days_left);
      const nextEvent = events.find((e) => s(e.start_date) >= today());
      if (nextEvent && days !== null) {
        const gap = diffDays(today(), s(nextEvent.start_date));
        if (days < gap + 7) return { result: "critical", actual: { days_left: days, event_start: nextEvent.start_date, events }, reason: "预计库存将在活动前耗尽", analysis: "活动前 7 天库存不足", suggestion: "优先补货或下调活动力度" };
        const plan = await env.DB.prepare("SELECT * FROM product_price_plans WHERE product_id=? AND end_date>=? ORDER BY start_date LIMIT 1").bind(productId, s(nextEvent.start_date)).first();
        if (!plan) return { result: "warning", actual: { days_left: days, event_start: nextEvent.start_date }, reason: "活动前没有价格计划", analysis: "活动与价格节奏未衔接", suggestion: "补充活动价格计划" };
      }
    }
    const pending = events.filter((e) => s(e.status) === "pending" || s(e.status) === "待核实");
    return { result: pending.length ? "warning" : "normal", actual: { events, pending: pending.length }, reason: pending.length ? "存在待核实活动" : "活动状态正常", analysis: "活动计划已建立", suggestion: pending.length ? "核实活动是否执行" : "保持节奏" };
  }
  return { result: "pending", actual: null, reason: "该巡检项需要新的数据源", suggestion: "接入数据源后启用" };
}

export async function listFindings(env: Env, opts: { limit?: number; productId?: string; result?: string; itemId?: string }): Promise<Record<string, unknown>[]> {
  const where: string[] = []; const binds: unknown[] = [];
  if (opts.productId) { where.push("f.product_id=?"); binds.push(opts.productId); }
  if (opts.result) { where.push("f.result=?"); binds.push(opts.result); }
  if (opts.itemId) { where.push("f.item_id=?"); binds.push(opts.itemId); }
  const { results } = await env.DB.prepare(
    `SELECT f.*, i.name AS item_name, i.category FROM inspection_findings f LEFT JOIN inspection_items i ON i.id=f.item_id ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY f.checked_at DESC LIMIT ?`
  ).bind(...binds, Math.min(300, opts.limit || 100)).all<Record<string, unknown>>();
  return results ?? [];
}

/* ------------------------------ 知识库 ------------------------------ */

export const KNOWLEDGE_CATEGORIES = ["price", "activity", "advertising", "inventory", "sop", "experience", "platform"];
export const KNOWLEDGE_STATUSES = ["draft", "pending", "published", "disabled"];

function chunksOf(body: string): string[] {
  const parts = body.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  let buf = "";
  for (const p of parts) {
    if ((buf + "\n\n" + p).length > 900 && buf) { out.push(buf); buf = p; }
    else buf = buf ? `${buf}\n\n${p}` : p;
  }
  if (buf) out.push(buf);
  return out.slice(0, 200);
}

async function rebuildChunks(env: Env, docId: string, version: number, body: string): Promise<void> {
  await env.DB.prepare("DELETE FROM knowledge_chunks WHERE doc_id=? AND version=?").bind(docId, version).run();
  const chunks = chunksOf(body);
  for (let i = 0; i < chunks.length; i += 1) {
    const kw = chunks[i].replace(/[^\u4e00-\u9fa5A-Za-z0-9]+/g, " ").slice(0, 200);
    await env.DB.prepare("INSERT INTO knowledge_chunks (id,doc_id,version,chunk_index,content,keywords,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(uid("kch"), docId, version, i, chunks[i], kw, nowIso()).run();
  }
}

export async function listKnowledgeDocs(env: Env, opts: { category?: string; status?: string; q?: string } = {}): Promise<Record<string, unknown>[]> {
  const where: string[] = []; const binds: unknown[] = [];
  if (opts.category) { where.push("category=?"); binds.push(opts.category); }
  if (opts.status) { where.push("status=?"); binds.push(opts.status); }
  if (opts.q) { where.push("(title LIKE ? OR summary LIKE ? OR body LIKE ?)"); const like = `%${opts.q}%`; binds.push(like, like, like); }
  const { results } = await env.DB.prepare(
    `SELECT id,title,category,scope_site,scope_product_id,tags,summary,status,version,source_type,effective_from,effective_to,created_at,updated_at,published_at FROM knowledge_documents ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY updated_at DESC LIMIT 300`
  ).bind(...binds).all<Record<string, unknown>>();
  return results ?? [];
}

export async function getKnowledgeDoc(env: Env, id: string): Promise<Record<string, unknown> | null> {
  const doc = await env.DB.prepare("SELECT * FROM knowledge_documents WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!doc) return null;
  const { results } = await env.DB.prepare("SELECT version,title,status,change_note,created_at FROM knowledge_versions WHERE doc_id=? ORDER BY version DESC").bind(id).all();
  return { ...doc, versions: results ?? [] };
}

export async function createKnowledgeDoc(env: Env, input: Record<string, unknown>): Promise<string> {
  const id = uid("kdoc");
  const ts = nowIso();
  const title = s(input.title).trim();
  const body = s(input.body);
  if (!title || !body) throw new Error("TITLE_AND_BODY_REQUIRED");
  const status = KNOWLEDGE_STATUSES.includes(s(input.status)) ? s(input.status) : "draft";
  await env.DB.prepare(
    `INSERT INTO knowledge_documents (id,title,category,scope_site,scope_product_id,tags,summary,body,status,version,source_type,effective_from,effective_to,created_by,created_at,updated_at,published_at)
     VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?)`
  ).bind(id, title, s(input.category) || "sop", s(input.scope_site) || null, s(input.scope_product_id) || null,
    s(input.tags) || null, s(input.summary) || body.slice(0, 160), body, status, s(input.source_type) || "text",
    s(input.effective_from) || null, s(input.effective_to) || null, "admin", ts, ts, status === "published" ? ts : null).run();
  await env.DB.prepare("INSERT INTO knowledge_versions (id,doc_id,version,title,body,status,change_note,created_at,created_by) VALUES (?,?,1,?,?,?,?,?,?)")
    .bind(uid("kver"), id, title, body, status, "创建", ts, "admin").run();
  if (status === "published") await rebuildChunks(env, id, 1, body);
  return id;
}

export async function updateKnowledgeDoc(env: Env, id: string, patch: Record<string, unknown>): Promise<void> {
  const doc = await env.DB.prepare("SELECT * FROM knowledge_documents WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!doc) throw new Error("DOC_NOT_FOUND");
  const version = Number(doc.version || 1) + 1;
  const title = patch.title !== undefined ? s(patch.title) : s(doc.title);
  const body = patch.body !== undefined ? s(patch.body) : s(doc.body);
  const category = patch.category !== undefined ? s(patch.category) : s(doc.category);
  const status = patch.status !== undefined && KNOWLEDGE_STATUSES.includes(s(patch.status)) ? s(patch.status) : s(doc.status);
  const ts = nowIso();
  await env.DB.prepare(
    `UPDATE knowledge_documents SET title=?,category=?,scope_site=?,scope_product_id=?,tags=?,summary=?,body=?,status=?,version=?,effective_from=?,effective_to=?,updated_at=?,published_at=? WHERE id=?`
  ).bind(title, category, patch.scope_site !== undefined ? s(patch.scope_site) || null : doc.scope_site,
    patch.scope_product_id !== undefined ? s(patch.scope_product_id) || null : doc.scope_product_id,
    patch.tags !== undefined ? s(patch.tags) || null : doc.tags, patch.summary !== undefined ? s(patch.summary) : doc.summary,
    body, status, version, patch.effective_from !== undefined ? s(patch.effective_from) || null : doc.effective_from,
    patch.effective_to !== undefined ? s(patch.effective_to) || null : doc.effective_to, ts,
    status === "published" ? (doc.published_at || ts) : doc.published_at, id).run();
  await env.DB.prepare("INSERT INTO knowledge_versions (id,doc_id,version,title,body,status,change_note,created_at,created_by) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(uid("kver"), id, version, title, body, status, s(patch.change_note) || "更新", ts, "admin").run();
  if (status === "published") await rebuildChunks(env, id, version, body);
}

export async function searchKnowledge(env: Env, query: string, opts: { site?: string; productId?: string; limit?: number } = {}): Promise<{ items: Record<string, unknown>[]; citations: Record<string, unknown>[] }> {
  const words = query.replace(/[^\u4e00-\u9fa5A-Za-z0-9]+/g, " ").split(/\s+/).filter((w) => w.length >= 2).slice(0, 6);
  const where: string[] = ["d.status='published'", "(d.effective_to IS NULL OR d.effective_to='' OR d.effective_to>=?)", "(d.effective_from IS NULL OR d.effective_from='' OR d.effective_from<=?)"];
  const binds: unknown[] = [today(), today()];
  where.push("(COALESCE(d.scope_site,'') IN ('',?))", "(COALESCE(d.scope_product_id,'') IN ('',?))");
  binds.push(opts.site || "", opts.productId || "");
  if (words.length) {
    where.push("(" + words.map(() => "c.content LIKE ?").join(" OR ") + ")");
    for (const w of words) binds.push(`%${w}%`);
  }
  const { results } = await env.DB.prepare(
    `SELECT c.doc_id,c.version,c.chunk_index,c.content,d.title,d.category,d.scope_site,d.updated_at,d.effective_from,d.effective_to
     FROM knowledge_chunks c JOIN knowledge_documents d ON d.id=c.doc_id AND d.version=c.version
     WHERE ${where.join(" AND ")} ORDER BY d.updated_at DESC LIMIT ?`
  ).bind(...binds, Math.min(20, opts.limit || 8)).all<Record<string, unknown>>();
  const items = results ?? [];
  const seen = new Set<string>();
  const citations = items.filter((x) => { const id = s(x.doc_id); if (seen.has(id)) return false; seen.add(id); return true; })
    .map((x) => ({ doc_id: x.doc_id, title: x.title, version: x.version, category: x.category, updated_at: x.updated_at }));
  return { items, citations };
}

export async function listDataSources(env: Env): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM data_source_capabilities ORDER BY status, name").all<Record<string, unknown>>();
  return results ?? [];
}

type RuleScope = { site?: string; activityType?: string; productId?: string };

function applicableRules(opts: RuleScope) {
  const where = [
    "enabled=1", "COALESCE(site,'') IN ('',?)", "COALESCE(product_id,'') IN ('',?)",
    "COALESCE(activity_type,'') IN ('',?)", "COALESCE(effective_from,'')<=?",
    "(NULLIF(effective_to,'') IS NULL OR effective_to>=?)",
    `(doc_id IS NULL OR EXISTS (
      SELECT 1 FROM knowledge_documents d WHERE d.id=knowledge_rules.doc_id
      AND d.status='published' AND d.version=knowledge_rules.version
      AND COALESCE(d.scope_site,'') IN ('',?) AND COALESCE(d.scope_product_id,'') IN ('',?)
      AND COALESCE(d.effective_from,'')<=? AND (NULLIF(d.effective_to,'') IS NULL OR d.effective_to>=?)
    ))`
  ];
  const site = opts.site || "", product = opts.productId || "", date = today();
  return { where, binds: [site, product, opts.activityType || "", date, date, site, product, date, date] };
}

export async function knowledgeConflicts(env: Env, opts: RuleScope = {}): Promise<Record<string, unknown>[]> {
  const { where, binds } = applicableRules(opts);
  const { results } = await env.DB.prepare(`SELECT id,name,rule_type,site,activity_type,condition_json,action_json,priority,effective_from,effective_to FROM knowledge_rules WHERE ${where.join(" AND ")} ORDER BY priority`).bind(...binds).all<Record<string, unknown>>();
  const rows = results ?? [];
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const k = `${s(r.rule_type)}|${s(r.site)}|${s(r.activity_type)}`;
    const arr = groups.get(k) || []; arr.push(r); groups.set(k, arr);
  }
  const out: Record<string, unknown>[] = [];
  for (const [key, list] of groups) {
    if (list.length > 1 && new Set(list.map((x) => s(x.action_json))).size > 1) {
      out.push({ scope: key, message: "同一适用范围存在多条动作不同的规则，请人工确认优先级", rules: list });
    }
  }
  return out;
}

export async function checkRuleConstraints(env: Env, opts: RuleScope & { discountPct: number }): Promise<{ warnings: string[]; violations: string[]; rules: Record<string, unknown>[] }> {
  const { where, binds } = applicableRules(opts);
  where.push("rule_type IN ('activity','price')");
  const { results } = await env.DB.prepare(`SELECT * FROM knowledge_rules WHERE ${where.join(" AND ")} ORDER BY priority`).bind(...binds).all<Record<string, unknown>>();
  const warnings: string[] = []; const violations: string[] = [];
  for (const r of results ?? []) {
    let action: Record<string, unknown> = {};
    try { action = JSON.parse(s(r.action_json) || "{}") as Record<string, unknown>; } catch { continue; }
    const maxDiscount = n(action.max_discount);
    if (maxDiscount !== null) {
      const pct = maxDiscount <= 1 ? maxDiscount * 100 : maxDiscount;
      if (opts.discountPct > pct + 1e-9) violations.push(`折扣 ${opts.discountPct}% 超过规则「${s(r.name)}」上限 ${pct}%`);
      else warnings.push(`已按规则「${s(r.name)}」校验折扣上限 ${pct}%。`);
    }
    const minMargin = n(action.min_margin);
    if (minMargin !== null) warnings.push(`规则「${s(r.name)}」要求最低利润率 ${(minMargin * 100).toFixed(1)}%，但缺少真实成本，无法校验。`);
  }
  return { warnings, violations, rules: results ?? [] };
}

export async function listKnowledgeRules(env: Env): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM knowledge_rules WHERE enabled=1 ORDER BY priority, created_at DESC LIMIT 200").all<Record<string, unknown>>();
  return results ?? [];
}

export async function createKnowledgeRule(env: Env, input: Record<string, unknown>): Promise<string> {
  const id = uid("krule");
  const docId = s(input.doc_id);
  const doc = docId ? await env.DB.prepare("SELECT version FROM knowledge_documents WHERE id=?")
    .bind(docId).first<{ version: number }>() : null;
  if (docId && !doc) throw new Error("DOCUMENT_NOT_FOUND");
  await env.DB.prepare(
    `INSERT INTO knowledge_rules (id,doc_id,rule_type,name,site,product_id,activity_type,condition_json,action_json,priority,effective_from,effective_to,version,enabled,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`
  ).bind(id, s(input.doc_id) || null, s(input.rule_type) || "price", s(input.name) || "规则", s(input.site) || null,
    s(input.product_id) || null, s(input.activity_type) || null,
    typeof input.condition_json === "string" ? input.condition_json : json(input.condition_json ?? {}),
    typeof input.action_json === "string" ? input.action_json : json(input.action_json ?? {}),
    Number(input.priority) || 100, s(input.effective_from) || null, s(input.effective_to) || null, doc?.version ?? 1, nowIso()).run();
  return id;
}

/* ------------------------------ AI 助手 / 计划 ------------------------------ */

export async function listSessions(env: Env, limit = 50): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM ai_assistant_sessions ORDER BY updated_at DESC LIMIT ?").bind(limit).all<Record<string, unknown>>();
  return results ?? [];
}

export async function getSessionMessages(env: Env, sessionId: string): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare("SELECT * FROM ai_assistant_messages WHERE session_id=? ORDER BY created_at").bind(sessionId).all<Record<string, unknown>>();
  return results ?? [];
}

export async function findProducts(env: Env, query: string, storeId?: string): Promise<Record<string, unknown>[]> {
  const q = query.trim();
  if (!q) return [];
  const like = `%${q}%`;
  const binds: unknown[] = [like, like, like, like];
  let sql = "SELECT id,store_id,node_type,parent_id,display_name,sku,asin,fnsku FROM product_catalog WHERE is_active=1 AND (display_name LIKE ? OR sku LIKE ? OR asin LIKE ? OR fnsku LIKE ?)";
  if (storeId) { sql += " AND store_id=?"; binds.push(storeId); }
  sql += " ORDER BY display_name IS NULL, display_name, asin LIMIT 10";
  const { results } = await env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
  return results ?? [];
}

export interface AssistantInput {
  session_id?: string; product_id?: string; message: string; goal?: string; activity_type?: string;
  start_date?: string; end_date?: string; discount_pct?: number; store_id?: string;
}

export interface TaskPreview {
  name: string; task_type: string; description: string; scope_type: "store" | "product" | "global";
  store_id: string; product_id: string; trigger_mode: "schedule" | "manual" | "hybrid";
  frequency: "once" | "daily" | "weekly" | "monthly"; schedule_time: string; schedule_day: number | null;
  run_date: string | null; timezone: string; data_source: string; config_json: Record<string, unknown>;
}

const STORE_WORDS: { re: RegExp; code: string }[] = [
  { re: /英国|UK|United Kingdom/i, code: "UK" }, { re: /美国|US|United States/i, code: "US" },
  { re: /德国|DE|Germany/i, code: "DE" }, { re: /法国|FR|France/i, code: "FR" },
  { re: /意大利|IT|Italy/i, code: "IT" }, { re: /西班牙|ES|Spain/i, code: "ES" },
  { re: /荷兰|NL|Netherlands/i, code: "NL" }, { re: /瑞典|SE|Sweden/i, code: "SE" },
  { re: /波兰|PL|Poland/i, code: "PL" }, { re: /比利时|BE|Belgium/i, code: "BE" },
  { re: /爱尔兰|IE|Ireland/i, code: "IE" }, { re: /土耳其|TR|Turkey/i, code: "TR" },
  { re: /阿联酋|AE|UAE/i, code: "AE" }, { re: /沙特|SA|Saudi/i, code: "SA" },
  { re: /加拿大|CA|Canada/i, code: "CA" }, { re: /墨西哥|MX|Mexico/i, code: "MX" },
  { re: /巴西|BR|Brazil/i, code: "BR" }, { re: /日本|JP|Japan/i, code: "JP" },
  { re: /澳大利亚|澳洲|AU|Australia/i, code: "AU" }
];

function storeCountryFromMessage(message: string): string | null {
  for (const x of STORE_WORDS) if (x.re.test(message)) return x.code;
  return null;
}

async function resolveStore(env: Env, message: string, storeId?: string): Promise<{ row: Record<string, unknown> | null; candidates: Record<string, unknown>[] }> {
  if (storeId) {
    const row = await env.DB.prepare("SELECT * FROM product_stores WHERE store_id=?").bind(storeId).first<Record<string, unknown>>();
    return { row: row || null, candidates: [] };
  }
  const code = storeCountryFromMessage(message);
  const { results } = await env.DB.prepare("SELECT * FROM product_stores ORDER BY store_name").all<Record<string, unknown>>();
  const rows = results ?? [];
  if (!code) return { row: null, candidates: rows };
  const matched = rows.filter((r) => s(r.country_code).toUpperCase() === code);
  if (matched.length === 1) return { row: matched[0], candidates: [] };
  const byName = matched.filter((r) => message.includes(s(r.store_name)));
  if (byName.length === 1) return { row: byName[0], candidates: [] };
  return { row: null, candidates: matched };
}

async function withStoreNames(env: Env, items: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const ids = [...new Set(items.map((x) => s(x.store_id)).filter(Boolean))];
  if (!ids.length) return items;
  const { results } = await env.DB.prepare(`SELECT store_id,store_name,country_code FROM product_stores WHERE store_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<Record<string, unknown>>();
  const map = new Map((results ?? []).map((x) => [s(x.store_id), x]));
  return items.map((x) => ({ ...x, store_name: s(map.get(s(x.store_id))?.store_name), country_code: s(map.get(s(x.store_id))?.country_code) }));
}

function detectIntent(text: string): string {
  const t = text.toLowerCase();
  if (/(确认|确定|写入|执行|可以|同意)/.test(t) && /(任务|计划|方案|创建|写入)/.test(t)) return "confirm";
  if (/(每周|每天|每月|定时|任务|分析一次|自动分析|定期)/.test(t) && /(帮我|创建|安排|设置|建立|生成|分析|巡检)/.test(t)) return "task";
  if (/(计划|方案|黑五|网一|圣诞|活动|促销|折扣|定价|报名|备货)/.test(t)) return "plan";
  if (/(库存|断货|可售|补货)/.test(t)) return "inventory";
  if (/(排名|小类)/.test(t)) return "rank";
  if (/(利润|毛利|成本|佣金|广告费)/.test(t)) return "profit";
  if (/(buy\s*box|购物车)/i.test(t)) return "buybox";
  if (/(广告|acos|tacos|roas|预算|搜索词|关键词)/i.test(t)) return "ads";
  if (/(货件|物流|入仓|送达)/.test(t)) return "shipment";
  if (/(流量|会话|访问|session)/i.test(t)) return "traffic";
  if (/(推广词|监控词)/.test(t)) return "promotion_words";
  return "overview";
}

function parseTaskPreview(message: string, store: Record<string, unknown>, product: Record<string, unknown> | null, storeName: string, productName: string): TaskPreview {
  const t = message;
  let frequency: TaskPreview["frequency"] = "weekly";
  if (/每天|每日/.test(t)) frequency = "daily";
  else if (/每月/.test(t)) frequency = "monthly";
  else if (/一次|单次|今天|明天/.test(t) && !/每周|每天|每月/.test(t)) frequency = "once";
  let scheduleDay: number | null = null;
  if (frequency === "weekly") {
    const days = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    const idx = days.findIndex((d) => t.includes(d));
    scheduleDay = idx >= 0 ? idx : 1;
  } else if (frequency === "monthly") {
    const m = t.match(/(\d{1,2})\s*(号|日)/);
    scheduleDay = m ? clamp(Number(m[1]), 1, 28) : 1;
  }
  const tm = t.match(/(上午|下午|晚上)?\s*(\d{1,2})[:：点](\d{1,2})?/);
  let hour = 9, minute = 0;
  if (tm) {
    hour = Number(tm[2]);
    minute = Number(tm[3] || 0);
    if (tm[1] === "下午" || tm[1] === "晚上") hour = hour < 12 ? hour + 12 : hour;
  }
  const scheduleTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const country = s(store.country_code).toUpperCase();
  const timezone = country === "UK" ? "Europe/London" : ["US", "CA", "MX", "BR"].includes(country) ? "America/New_York" : country === "JP" ? "Asia/Tokyo" : "Asia/Shanghai";
  const isStoreScope = !product && /(所有|全部|全店|主推款|店铺|站点|英国站|美国站)/.test(t);
  const scope: TaskPreview["scope_type"] = product ? "product" : isStoreScope ? "store" : "store";
  const name = `${frequency === "weekly" ? `每周${["日", "一", "二", "三", "四", "五", "六"][scheduleDay ?? 1]}` : frequency === "daily" ? "每天" : frequency === "monthly" ? `每月${scheduleDay ?? 1}日` : "单次"} ${scheduleTime} ${product ? productName : storeName}经营分析`;
  return {
    name: name.slice(0, 80), task_type: "business_analysis",
    description: `通过领星 MCP 实时读取${product ? "该产品" : "店铺产品"}数据，结合 AI-1 知识库输出经营分析；每次执行现场查询，不保存 MCP 原始报文。`,
    scope_type: scope, store_id: s(store.store_id), product_id: product ? s(product.id) : "",
    trigger_mode: "schedule", frequency, schedule_time: scheduleTime, schedule_day: scheduleDay,
    run_date: frequency === "once" ? today() : null, timezone, data_source: "lingxing-mcp-live",
    config_json: { live: true, max_products: 5, analysis_target: scope === "store" ? "store_products" : "single_product", save_raw_payload: false }
  };
}

function planDates(message: string): { start: string; end: string; assumption: string } {
  const range = message.match(/(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}).{0,6}(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})/);
  const fmt = (x: string) => x.replace(/[/.]/g, "-").replace(/-(\d)(?=-|$)/g, "-0$1");
  if (range) return { start: fmt(range[1]), end: fmt(range[2]), assumption: "使用消息中明确日期" };
  if (/黑五|black friday/i.test(message)) {
    const y = new Date().getUTCFullYear();
    let thanksgiving = new Date(Date.UTC(y, 10, 1));
    while (thanksgiving.getUTCDay() !== 4) thanksgiving.setUTCDate(thanksgiving.getUTCDate() + 1);
    thanksgiving.setUTCDate(thanksgiving.getUTCDate() + 22);
    if (thanksgiving.getTime() < Date.now()) thanksgiving.setUTCFullYear(y + 1);
    const start = thanksgiving.toISOString().slice(0, 10);
    const end = addDays(start, 3);
    return { start, end, assumption: "未指定日期，按黑五（11月第四个星期四次日）规则推算，可修改" };
  }
  if (/圣诞/.test(message)) {
    const y = new Date().getUTCFullYear();
    let start = `${y}-12-20`;
    if (Date.parse(`${start}T00:00:00Z`) < Date.now()) start = `${y + 1}-12-20`;
    return { start, end: addDays(start, 6), assumption: "未指定日期，按圣诞前 6 天窗口，可修改" };
  }
  if (/未来两周|两周/.test(message)) return { start: addDays(today(), 1), end: addDays(today(), 14), assumption: "按未来两周窗口，可修改" };
  return { start: addDays(today(), 1), end: addDays(today(), 14), assumption: "未指定日期，暂按未来 14 天草案，可修改" };
}

async function getSession(env: Env, id: string): Promise<Record<string, unknown> | null> {
  return await env.DB.prepare("SELECT * FROM ai_assistant_sessions WHERE id=?").bind(id).first<Record<string, unknown>>();
}

async function updateSession(env: Env, id: string, patch: { product_id?: string; store_id?: string; context?: Record<string, unknown>; title?: string }): Promise<void> {
  const cur = await getSession(env, id);
  if (!cur) return;
  const context = { ...parseJson<Record<string, unknown>>(cur.context_json, {}), ...(patch.context || {}) };
  await env.DB.prepare("UPDATE ai_assistant_sessions SET product_id=?,store_id=?,context_json=?,title=?,updated_at=? WHERE id=?")
    .bind(patch.product_id || cur.product_id || null, patch.store_id || cur.store_id || null, json(context), patch.title || cur.title || "运营咨询", nowIso(), id).run();
}

async function addAssistantMessage(env: Env, sessionId: string, content: string, citations: Record<string, unknown>[] = [], toolCalls: Record<string, unknown>[] = []): Promise<void> {
  await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,tool_calls_json,created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(uid("amsg"), sessionId, "assistant", content, json(citations), toolCalls.length ? json(toolCalls) : null, nowIso()).run();
}

async function resolveProductForChat(env: Env, input: AssistantInput, session: Record<string, unknown>): Promise<{ product: Record<string, unknown> | null; candidates: Record<string, unknown>[]; usedContext: boolean }> {
  if (input.product_id) {
    const row = await env.DB.prepare("SELECT * FROM product_catalog WHERE id=?").bind(input.product_id).first<Record<string, unknown>>();
    return { product: row || null, candidates: [], usedContext: false };
  }
  const ctx = parseJson<Record<string, unknown>>(session.context_json, {});
  const explicitAsin = input.message.match(/\b[A-Z0-9]{10}\b/);
  if (explicitAsin) {
    const rows = await env.DB.prepare("SELECT * FROM product_catalog WHERE asin=? AND is_active=1 ORDER BY store_id LIMIT 10").bind(explicitAsin[0].toUpperCase()).all<Record<string, unknown>>();
    const list = await withStoreNames(env, rows.results ?? []);
    if (list.length === 1) return { product: list[0], candidates: [], usedContext: false };
    if (list.length > 1) return { product: null, candidates: list, usedContext: false };
  }
  const found = await withStoreNames(env, await findProducts(env, input.message, input.store_id));
  if (found.length === 1) return { product: found[0], candidates: [], usedContext: false };
  if (found.length > 1) return { product: null, candidates: found, usedContext: false };
  const pronoun = /(它|这个产品|该产品|此产品|刚才|上述|同款|这款)/.test(input.message);
  if (pronoun && ctx.product_id) {
    const row = await env.DB.prepare("SELECT * FROM product_catalog WHERE id=?").bind(s(ctx.product_id)).first<Record<string, unknown>>();
    if (row) return { product: row, candidates: [], usedContext: true };
  }
  return { product: null, candidates: [], usedContext: false };
}

function candidatesText(candidates: Record<string, unknown>[]): string {
  if (!candidates.length) return "没有找到匹配产品。";
  return `找到 ${candidates.length} 个匹配产品，请先选择具体产品：\n` + candidates.map((c, i) => `${i + 1}. ${s(c.display_name) || s(c.sku) || s(c.asin)}｜${s(c.store_name) || s(c.store_id)}｜ASIN ${s(c.asin) || "—"}｜SKU ${s(c.sku) || "—"}｜ID ${s(c.id)}`).join("\n");
}

function liveToolCalls(snap: live.LiveProductSnapshot): Record<string, unknown>[] {
  const calls: Record<string, unknown>[] = [];
  const push = (tool: string, ok: boolean, section: string) => calls.push({ tool: `lingxing-mcp.${tool}`, section, status: ok ? "ok" : "failed" });
  push("erp_listing", !!snap.listing, "listing");
  push("query_product_performance_asin_lists", !!snap.performance, "performance");
  push("query_order_profit_list", !!snap.profit, "profit");
  push("ad_campaign_report", !!snap.ads, "ads");
  push("query_erp_competitive_monitor", !!snap.competitor, "buybox");
  push("get_fba_shipment_list", !!snap.shipments, "shipment");
  push("query_erp_keyword_ranking_asin", !!snap.keyword, "promotion_words");
  push("business_dashboard_stock_age", !!snap.inventory_age, "inventory_age");
  return calls;
}

function formatLiveAnswer(ctx: LiveProductContext, snap: live.LiveProductSnapshot, intent: string): string {
  const lines: string[] = [`**${ctx.productName}**｜${ctx.storeName || ctx.storeId}｜ASIN ${ctx.asin}`];
  const l = snap.listing, p = snap.performance, pf = snap.profit, a = snap.ads, c = snap.competitor, ship = snap.shipments, kw = snap.keyword;
  if (intent === "rank") {
    if (l?.small_rank.length) lines.push(`小类排名：${l.small_rank.map((x) => `${x.category} #${x.rank}`).join("；")}`, `数据更新时间：${l.fetched_at}`);
    else lines.push("小类排名：数据不足。领星本次未返回该 ASIN 所属商品小类排名，不能用自然排名或大类排名代替。");
  } else if (intent === "inventory") {
    if (l) lines.push(`可售库存：${l.available_qty ?? "—"}；在途：${l.inbound_qty ?? "—"}；预留：${l.reserved_qty ?? "—"}`, `近 7 / 14 / 30 天销量：${l.sales_7 ?? "—"} / ${l.sales_14 ?? "—"} / ${l.sales_30 ?? "—"}`);
    else lines.push("库存：数据不足，领星 Listing 未返回可售库存字段。");
  } else if (intent === "profit") {
    if (pf && pf.gross_profit !== null) lines.push(`近90天利润：${pf.gross_profit} ${pf.currency}；毛利率：${pf.gross_margin === null ? "—" : `${(pf.gross_margin * 100).toFixed(1)}%`}`, `采购成本：${pf.purchase_costs ?? "—"}；物流成本：${pf.logistics_costs ?? "—"}；FBA 费用：${pf.fulfillment_fee ?? "—"}；平台佣金：${pf.selling_fee ?? "—"}；广告费：${pf.ad_spend ?? "—"}`, `口径：${pf.basis}（领星 ERP 成本口径，不等同亚马逊官方利润）`, `数据更新时间：${pf.fetched_at}`);
    else lines.push("利润：数据不足。缺少成本、佣金或广告费用字段，不能按售价和销量推测利润。");
  } else if (intent === "ads") {
    if (a) lines.push(`近30天广告活动（店铺级）：${a.campaign_count} 个；广告组（店铺级，取花费前 ${a.group_count} 个）：${a.group_count} 个`, `预算合计：${a.budget_total ?? "—"}；花费：${a.spend_total ?? "—"}；广告销售额：${a.sales_total ?? "—"}；ACOS：${a.acos === null ? "—" : `${(a.acos * 100).toFixed(1)}%`}；ROAS：${a.roas ?? "—"}`, `超预算活动：${a.over_budget_count} 个`, "说明：领星广告活动/广告组报表当前不能按 ASIN 过滤，以上为店铺级数据，不能声称已按 ASIN 隔离。", `数据更新时间：${a.fetched_at}`);
    else lines.push("广告：数据不足或该店铺广告账号未授权。");
    if (p && p.tacos !== null) lines.push(`TACOS：${(p.tacos * 100).toFixed(1)}%（广告花费/总销售额）`);
  } else if (intent === "buybox") {
    if (c) lines.push(`Buy Box 价格：${c.buybox_price ?? "—"} ${c.currency}；初始价：${c.init_buybox_price ?? "—"}`, `Buy Box 占比：${p?.buy_box_percentage ?? "—"}%`, `卖家数量：FBA ${c.fba_seller_num ?? "—"} / FBM ${c.fbm_seller_num ?? "—"}`, `说明：领星未返回购物车归属卖家/是否本店获得购物车，不能判定归属。`, `数据更新时间：${c.fetched_at}`);
    else lines.push("Buy Box：数据不足。");
  } else if (intent === "shipment") {
    if (ship?.length) {
      lines.push(`近120天货件：${ship.length} 个`);
      for (const x of ship.slice(0, 3)) lines.push(`- ${x.shipment_id}｜${x.status}｜预计 ${x.expected_start || "—"} 至 ${x.expected_end || "—"}｜入仓 ${x.destination || "—"}`);
    } else lines.push("货件：近120天没有该 ASIN 的货件记录，或数据不足。");
  } else if (intent === "promotion_words") {
    if (kw?.tracked) lines.push(`关键词监控：已监控 ${kw.keyword_count ?? "—"} 个词`, "说明：领星当前只返回监控词数量，没有逐词自然排名，不能输出“关键词自然排名第 N”。");
    else lines.push("推广词：该 ASIN 未加入领星关键词监控，无法输出逐词排名。");
  } else if (intent === "traffic") {
    if (p) lines.push(`近30天会话：${p.sessions ?? p.sessions_total ?? "—"}；浏览量：${p.page_views ?? "—"}；Buy Box 占比：${p.buy_box_percentage ?? "—"}%`, `广告销售额：${p.ad_sales ?? "—"}；总销售额：${p.amount ?? "—"}；广告销售占比：${p.amount ? `${(((p.ad_sales ?? 0) / p.amount) * 100).toFixed(1)}%` : "—"}`, "说明：领星未提供自然流量/广告流量拆分字段，不能输出流量来源结构。");
    else lines.push("流量：数据不足，领星未返回会话字段。");
  } else {
    if (l) lines.push(`售价：${l.price ?? "—"} ${l.currency || ctx.currency}；可售库存：${l.available_qty ?? "—"}；评分：${l.rating ?? "—"}（${l.reviews ?? "—"} 评）`, `小类排名：${l.small_rank.length ? l.small_rank.map((x) => `${x.category} #${x.rank}`).join("；") : "—"}`);
    if (p) lines.push(`近30天销售额：${p.amount ?? "—"}；会话：${p.sessions ?? "—"}；Buy Box 占比：${p.buy_box_percentage ?? "—"}%；ACOS：${p.acos === null ? "—" : `${(p.acos * 100).toFixed(1)}%`}`);
    if (pf && pf.gross_profit !== null) lines.push(`近90天利润：${pf.gross_profit} ${pf.currency}；毛利率：${pf.gross_margin === null ? "—" : `${(pf.gross_margin * 100).toFixed(1)}%`}（领星口径）`);
    if (a) lines.push(`近30天店铺广告花费：${a.spend_total ?? "—"}；广告销售额：${a.sales_total ?? "—"}；超预算活动：${a.over_budget_count} 个`);
  }
  lines.push(`数据来源：领星 MCP 实时读取｜本次读取时间：${snap.fetched_at}｜完整度：${snap.completeness}`);
  if (snap.errors.length) lines.push(`缺失/失败字段：${liveErrorText(snap.errors)}`);
  lines.push("说明：以上为本次 MCP 返回数据，未写入 AI-1 数据库；不会自动修改亚马逊售价、广告或库存。");
  return lines.join("\n");
}

export async function assistantChat(env: Env, input: AssistantInput): Promise<Record<string, unknown>> {
  const message = (input.message || "").trim();
  if (!message) throw new Error("MESSAGE_REQUIRED");
  const ts = nowIso();
  let sessionId = input.session_id || "";
  let session = sessionId ? await getSession(env, sessionId) : null;
  if (!session) {
    sessionId = uid("ases");
    await env.DB.prepare("INSERT INTO ai_assistant_sessions (id,title,product_id,store_id,context_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(sessionId, message.slice(0, 40) || "运营咨询", input.product_id || null, input.store_id || null, json({ goal: input.goal, activity_type: input.activity_type }), ts, ts).run();
    session = await getSession(env, sessionId);
  }
  await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,created_at) VALUES (?,?,?,?,?)")
    .bind(uid("amsg"), sessionId, "user", message, ts).run();
  const ctx = parseJson<Record<string, unknown>>(session?.context_json, {});
  const intent = detectIntent(message);

  if (intent === "confirm") {
    if (ctx.pending_task) {
      const result = await confirmTaskPreview(env, sessionId);
      return { session_id: sessionId, reply: `已创建任务：${s((result.task as Record<string, unknown>)?.name)}。可在任务中心查看、修改、暂停或恢复。`, task: result.task, action: "task_created" };
    }
    if (ctx.pending_plan_id) {
      const result = await confirmPlan(env, s(ctx.pending_plan_id));
      await addAssistantMessage(env, sessionId, `计划 ${s(ctx.pending_plan_id)} 写入结果：成功 ${result.success ?? 0} 项，失败 ${result.failed ?? 0} 项。状态：${s(result.status)}。`);
      return { session_id: sessionId, reply: `计划写入结果：成功 ${result.success ?? 0} 项，失败 ${result.failed ?? 0} 项。`, plan_result: result };
    }
    return { session_id: sessionId, reply: "当前没有待确认的任务或计划。请先生成计划或任务预览。" };
  }

  if (intent === "task") {
    const storeRes = await resolveStore(env, message, input.store_id);
    if (!storeRes.row) {
      const text = storeRes.candidates.length
        ? `找到多个可选店铺，请先指定店铺：\n${storeRes.candidates.map((x) => `- ${s(x.store_name)}（${s(x.store_id)}，${s(x.country_code)}）`).join("\n")}`
        : "请先指定店铺，例如“英国站”或具体店铺名称。";
      await addAssistantMessage(env, sessionId, text);
      return { session_id: sessionId, reply: text, stores: storeRes.candidates };
    }
    const prod = await resolveProductForChat(env, input, session ?? {});
    if (prod.candidates.length > 1) {
      const text = candidatesText(prod.candidates);
      await updateSession(env, sessionId, { context: { candidate_ids: prod.candidates.map((c) => s(c.id)), last_intent: "task" } });
      await addAssistantMessage(env, sessionId, text);
      return { session_id: sessionId, reply: text, candidates: prod.candidates, action: "select_product" };
    }
    const product = prod.product;
    const preview = parseTaskPreview(message, storeRes.row, product, s(storeRes.row.store_name), s(product?.display_name) || s(product?.sku) || s(product?.asin) || "");
    await updateSession(env, sessionId, { product_id: product ? s(product.id) : undefined, store_id: s(storeRes.row.store_id), context: { pending_task: preview, last_intent: "task" } });
    const text = `已生成任务预览，尚未写入任务中心：\n\n- 任务名称：${preview.name}\n- 类型：经营分析\n- 范围：${preview.scope_type === "product" ? `产品 ${s(product?.display_name) || s(product?.sku)}` : `店铺 ${s(storeRes.row.store_name)} 的产品（每次最多 ${preview.config_json.max_products} 个）`}\n- 频率：${preview.frequency}｜执行时间：${preview.schedule_time}｜业务时区：${preview.timezone}\n- 数据方式：执行时现场调用领星 MCP，不提前同步、不保存原始报文\n\n请确认后点击「确认创建任务」；确认前不会写入。`;
    await addAssistantMessage(env, sessionId, text, [], [{ tool: "ai1.task.preview", status: "ok" }]);
    return { session_id: sessionId, reply: text, task_preview: preview, action: "task_preview" };
  }

  if (intent === "plan") {
    const prod = await resolveProductForChat(env, input, session ?? {});
    if (prod.candidates.length > 1) {
      const text = candidatesText(prod.candidates);
      await updateSession(env, sessionId, { context: { candidate_ids: prod.candidates.map((c) => s(c.id)), last_intent: "plan" } });
      await addAssistantMessage(env, sessionId, text);
      return { session_id: sessionId, reply: text, candidates: prod.candidates, action: "select_product" };
    }
    if (!prod.product) {
      const text = "缺少产品上下文。请提供 ASIN / SKU / 人工品名，或先在页面上选择产品；同名产品会先让你确认，不会擅自选择。";
      await addAssistantMessage(env, sessionId, text);
      return { session_id: sessionId, reply: text, action: "need_product" };
    }
    const product = prod.product;
    const productIdValue = s(product.id);
    const detail = await ops.getProductDetail(env, productIdValue, 14) as Record<string, unknown> | null;
    if (!detail) throw new Error("PRODUCT_NOT_FOUND");
    const pctx = await getLiveContext(env, productIdValue);
    if (!pctx) throw new Error("PRODUCT_NOT_FOUND");
    const snapshot = await live.fetchLiveProduct(env, { productId: productIdValue, storeId: pctx.storeId, asin: pctx.asin, msku: s(pctx.product.sku), mid: pctx.mid, currency: pctx.currency, include: ["listing", "performance", "profit", "competitor"] });
    await updateSession(env, sessionId, { product_id: productIdValue, store_id: pctx.storeId, context: { last_intent: "plan", last_asin: pctx.asin, last_live_at: snapshot.fetched_at } });
    const knowledge = await searchKnowledge(env, `${input.activity_type || ""} ${input.goal || ""} ${message}`, { productId: productIdValue, site: pctx.marketplace, limit: 8 });
    const conflicts = await knowledgeConflicts(env, { productId: productIdValue, site: pctx.marketplace, activityType: input.activity_type });
    const discount = clamp(Number(input.discount_pct ?? 15), 0, 90);
    const ruleCheck = await checkRuleConstraints(env, { productId: productIdValue, site: pctx.marketplace, activityType: input.activity_type, discountPct: discount });
    const dates = (input.start_date && input.end_date) ? { start: input.start_date, end: input.end_date, assumption: "使用页面指定日期" } : planDates(message);
    const referencePrice = snapshot.listing?.price ?? snapshot.listing?.listing_price ?? n((detail.snapshot as Record<string, unknown> | null)?.latest_price) ?? n((detail.snapshot as Record<string, unknown> | null)?.price);
    if (referencePrice === null || referencePrice <= 0) {
      const text = `已读取 ${pctx.productName} 的实时数据，但缺少有效售价，无法生成价格计划。数据来源：领星 MCP；读取时间：${snapshot.fetched_at}。`;
      await addAssistantMessage(env, sessionId, text, knowledge.citations);
      return { session_id: sessionId, reply: text, citations: knowledge.citations, live_summary: snapshot };
    }
    const warnings: string[] = [];
    if (snapshot.profit?.gross_profit !== null && snapshot.profit?.gross_profit !== undefined && snapshot.profit.gross_profit < 0) warnings.push(`领星近90天利润为负（${snapshot.profit.gross_profit} ${snapshot.profit.currency}），任何折扣都会放大亏损，必须先核对成本。`);
    if (snapshot.profit?.gross_margin === null || snapshot.profit?.gross_margin === undefined) warnings.push("缺少完整利润字段，无法校验利润底线。");
    if (snapshot.errors.length) warnings.push(`实时数据缺口：${liveErrorText(snapshot.errors)}`);
    if (ruleCheck.violations.length) warnings.push(...ruleCheck.violations.map((v) => `规则违规：${v}`));
    const plan = await createPlan(env, {
      sessionId, productId: productIdValue, storeId: pctx.storeId, detail, productName: pctx.productName,
      referencePrice, referenceSource: "lingxing-mcp.erp_listing", referenceObservedAt: snapshot.listing?.fetched_at || snapshot.fetched_at,
      referenceType: "listing", activityType: input.activity_type || (/黑五|black friday/i.test(message) ? "black_friday" : "promotion"),
      startDate: dates.start, endDate: dates.end, discountPct: discount, goal: input.goal || message,
      citations: knowledge.citations, ruleViolations: ruleCheck.violations,
      liveSummary: liveSnapshotSummary(snapshot, pctx), currency: snapshot.listing?.currency || pctx.currency,
      assumption: dates.assumption
    });
    if (conflicts.length) warnings.push(`检测到 ${conflicts.length} 组知识规则冲突，请先人工确认适用范围。`);
    await updateSession(env, sessionId, { context: { pending_plan_id: plan.id, last_intent: "plan" } });
    const reply = `已生成运营计划草案 v${plan.version_no}（尚未写入日历）。\n\n${plan.summary}\n\n本次实时数据：${liveSnapshotSummary(snapshot, pctx)}\n数据来源：领星 MCP｜读取时间：${snapshot.fetched_at}｜完整度：${snapshot.completeness}\n日期说明：${dates.assumption}\n\n风险提示：\n- ${(warnings.length ? warnings : ["未发现新增风险；计划仍为 AI-1 内部草案，不代表亚马逊已执行。"]).join("\n- ")}\n\n请确认后点击「确认写入日历」；确认前不会创建正式运营事件或改价。`;
    await addAssistantMessage(env, sessionId, reply, knowledge.citations, [{ tool: "plan.generate", status: "ok", plan_id: plan.id }, ...liveToolCalls(snapshot)]);
    return { session_id: sessionId, reply, citations: knowledge.citations, warnings, conflicts, plan, live_summary: snapshot, assumptions: [dates.assumption] };
  }

  // 查询类：产品优先；无产品时，库存/流量可按店铺读取有限产品。
  const prod = await resolveProductForChat(env, input, session ?? {});
  if (prod.candidates.length > 1) {
    const text = candidatesText(prod.candidates);
    await updateSession(env, sessionId, { context: { candidate_ids: prod.candidates.map((c) => s(c.id)), last_intent: intent } });
    await addAssistantMessage(env, sessionId, text);
    return { session_id: sessionId, reply: text, candidates: prod.candidates, action: "select_product" };
  }
  if (!prod.product) {
    if (intent === "inventory" || intent === "traffic") {
      const storeRes = await resolveStore(env, message, input.store_id);
      if (storeRes.row) {
        const { results } = await env.DB.prepare("SELECT * FROM product_catalog WHERE store_id=? AND is_active=1 AND node_type!='parent' ORDER BY last_seen_at DESC LIMIT 5").bind(s(storeRes.row.store_id)).all<Record<string, unknown>>();
        const products = results ?? [];
        if (!products.length) {
          const text = `店铺 ${s(storeRes.row.store_name)} 暂无已同步产品，无法分析。请先同步店铺产品。`;
          await addAssistantMessage(env, sessionId, text);
          return { session_id: sessionId, reply: text };
        }
        const rows: string[] = [`**${s(storeRes.row.store_name)}**｜按最近同步顺序读取前 ${products.length} 个产品（每次最多 5 个）`];
        const details: Record<string, unknown>[] = [];
        for (const p of products) {
          const c = await getLiveContext(env, s(p.id));
          if (!c || !c.asin) continue;
          const snap = await live.fetchLiveProduct(env, { productId: s(p.id), storeId: c.storeId, asin: c.asin, msku: s(c.product.sku), mid: c.mid, currency: c.currency, include: ["listing", "performance"] });
          details.push({ product_id: s(p.id), display_name: c.productName, asin: c.asin, available_qty: snap.listing?.available_qty ?? null, sessions: snap.performance?.sessions ?? null, amount: snap.performance?.amount ?? null, completeness: snap.completeness, fetched_at: snap.fetched_at, errors: snap.errors });
          rows.push(`- ${c.productName}（${c.asin}）：可售 ${snap.listing?.available_qty ?? "—"}，近30天销售额 ${snap.performance?.amount ?? "—"}，会话 ${snap.performance?.sessions ?? "—"}${snap.listing?.available_qty === 0 ? "，**断货风险**" : ""}`);
        }
        rows.push("数据来源：领星 MCP 实时读取；未保存原始报文。");
        const text = rows.join("\n");
        await addAssistantMessage(env, sessionId, text, [], [{ tool: "lingxing-mcp.live_store_scan", status: "ok" }]);
        return { session_id: sessionId, reply: text, store_scan: details };
      }
    }
    const text = "缺少产品上下文。请提供 ASIN / SKU / 人工品名，或先在页面上选择产品；如果存在多个同名产品，我会先让你选择。";
    await addAssistantMessage(env, sessionId, text);
    return { session_id: sessionId, reply: text, action: "need_product" };
  }
  const pctx = await getLiveContext(env, s(prod.product.id));
  if (!pctx) throw new Error("PRODUCT_NOT_FOUND");
  const include = intent === "inventory" ? ["listing"] : intent === "rank" ? ["listing"] : intent === "profit" ? ["profit", "listing"] : intent === "ads" ? ["ads", "performance"] : intent === "buybox" ? ["competitor", "performance", "listing"] : intent === "shipment" ? ["shipments", "listing"] : intent === "promotion_words" ? ["keyword", "listing"] : intent === "traffic" ? ["performance", "listing"] : ["listing", "performance", "profit", "ads", "competitor"];
  const snapshot = await live.fetchLiveProduct(env, { productId: s(prod.product.id), storeId: pctx.storeId, asin: pctx.asin, msku: s(pctx.product.sku), mid: pctx.mid, currency: pctx.currency, include });
  await updateSession(env, sessionId, { product_id: s(prod.product.id), store_id: pctx.storeId, context: { last_intent: intent, last_asin: pctx.asin, last_live_at: snapshot.fetched_at } });
  const reply = formatLiveAnswer(pctx, snapshot, intent);
  await addAssistantMessage(env, sessionId, reply, [], liveToolCalls(snapshot));
  return { session_id: sessionId, reply, live_summary: snapshot, product: { id: s(prod.product.id), display_name: pctx.productName, asin: pctx.asin, store_id: pctx.storeId, store_name: pctx.storeName }, used_context: prod.usedContext };
}

/** 兼容 P06-001 MCP 工具 ai1_plan_generate。 */
export async function assistantMessage(env: Env, input: AssistantInput): Promise<Record<string, unknown>> {
  return await assistantChat(env, input);
}

export async function confirmTaskPreview(env: Env, sessionId: string): Promise<{ task_id: string; task: Record<string, unknown> }> {
  const session = await getSession(env, sessionId);
  if (!session) throw new Error("SESSION_NOT_FOUND");
  const ctx = parseJson<Record<string, unknown>>(session.context_json, {});
  const preview = ctx.pending_task as TaskPreview | undefined;
  if (!preview) throw new Error("NO_PENDING_TASK");
  if (!preview.store_id) throw new Error("TASK_STORE_REQUIRED");
  const id = await createTask(env, preview as unknown as TaskInput);
  const task = await getTask(env, id);
  await updateSession(env, sessionId, { context: { pending_task: null, last_created_task_id: id } });
  await addAssistantMessage(env, sessionId, `任务已创建：${preview.name}。任务 ID：${id}。可在任务中心查询、修改、暂停、恢复及查看执行记录。`, [], [{ tool: "ai1.task.create", status: "ok", task_id: id }]);
  return { task_id: id, task: task || {} };
}

async function createPlan(env: Env, p: {
  sessionId: string; productId: string; storeId: string; detail: Record<string, unknown>; productName: string;
  referencePrice: number; referenceSource: string; referenceObservedAt: string; referenceType: string;
  activityType: string; startDate: string; endDate: string; discountPct: number; goal: string;
  citations: Record<string, unknown>[]; parentPlanId?: string; versionNo?: number; ruleViolations?: string[];
  liveSummary?: string; currency?: string; assumption?: string;
}): Promise<Record<string, unknown>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(p.endDate) || p.endDate < p.startDate) throw new Error("DATE_RANGE_INVALID");
  const id = uid("plan");
  const base = p.referencePrice;
  const eventPrice = Math.round(base * (1 - p.discountPct / 100) * 100) / 100;
  const warmPrice = Math.round(base * (1 - p.discountPct / 200) * 100) / 100;
  const currency = p.currency || s((p.detail.snapshot as Record<string, unknown> | null)?.currency) || "USD";
  const prepStart = addDays(p.startDate, -14);
  const warmStart = addDays(p.startDate, -3);
  const recoverStart = addDays(p.endDate, 1);
  const recoverEnd = addDays(p.endDate, 7);
  const items = [
    { phase: "活动前准备", item_type: "task", title: "库存与数据完整性检查", start_date: prepStart, end_date: addDays(p.startDate, -1), details: "检查可售库存、日均销量、预计售罄日与成本数据；数据不足时先补数。" },
    { phase: "预热期", item_type: "price", title: `预热价 ${warmPrice.toFixed(2)} ${currency}`, start_date: warmStart, end_date: addDays(p.startDate, -1), price: warmPrice, currency, details: `参考价 ${base}，预热折扣约 ${(p.discountPct / 2).toFixed(1)}%。` },
    { phase: "活动期", item_type: "price", title: `活动价 ${eventPrice.toFixed(2)} ${currency}`, start_date: p.startDate, end_date: p.endDate, price: eventPrice, currency, details: `参考价 ${base}，活动折扣 ${p.discountPct}%。` },
    { phase: "活动期", item_type: "event", title: `${p.activityType} 运营活动`, start_date: p.startDate, end_date: p.endDate, details: `目标：${p.goal}；活动价 ${eventPrice} ${currency}。` },
    { phase: "活动期", item_type: "task", title: "活动期间每日巡检", start_date: p.startDate, end_date: p.endDate, details: "执行价格、库存、评分、销量与竞品巡检；异常时生成处理建议。" },
    { phase: "恢复期", item_type: "price", title: `恢复价 ${base.toFixed(2)} ${currency}`, start_date: recoverStart, end_date: recoverEnd, price: base, currency, details: "活动结束后恢复参考价，观察 7 天销量与转化。" },
    { phase: "复盘期", item_type: "task", title: "活动复盘与经验沉淀", start_date: recoverEnd, end_date: addDays(recoverEnd, 3), details: "汇总活动结果、价格与广告节奏，形成知识库经验草稿。" }
  ];
  const ts = nowIso();
  const versionNo = p.versionNo || 1;
  const summary = `产品：${p.productName}\n参考价：${base} ${currency}（${p.referenceType}，${p.referenceObservedAt || "时间未知"}）\n活动：${p.startDate} 至 ${p.endDate}，折扣 ${p.discountPct}%\n阶段：准备 ${prepStart}—${addDays(p.startDate, -1)}；预热 ${warmStart}—${addDays(p.startDate, -1)}；活动 ${p.startDate}—${p.endDate}；恢复 ${recoverStart}—${recoverEnd}；复盘 ${recoverEnd}—${addDays(recoverEnd, 3)}\n实时数据：${p.liveSummary || "本次未读取实时数据"}\n知识依据：${p.citations.length ? p.citations.map((c) => s(c.title)).join("；") : "未检索到已发布知识，计划仅基于真实业务数据"}\n日期说明：${p.assumption || "使用指定日期"}\n利润校验：未设置用户确认的利润底线 min_margin，未擅自设置；计划写入前需人工确认`;
  await env.DB.prepare(
    `INSERT INTO ai_plan_versions (id,session_id,product_id,store_id,title,activity_type,status,reference_price,reference_source,reference_observed_at,reference_type,base_price,min_margin,currency,knowledge_refs,input_json,summary,version_no,parent_plan_id,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(id, p.sessionId, p.productId, p.storeId, `${p.productName} · ${p.activityType}`, p.activityType, (p.ruleViolations && p.ruleViolations.length) ? "blocked" : "draft",
    base, p.referenceSource, p.referenceObservedAt, p.referenceType, base, null, currency, json(p.citations), json({ goal: p.goal, discount_pct: p.discountPct, start: p.startDate, end: p.endDate, rule_violations: p.ruleViolations || [] }), summary, versionNo, p.parentPlanId || null, ts).run();
  for (const it of items) {
    await env.DB.prepare(
      `INSERT INTO ai_plan_items (id,plan_id,phase,item_type,title,start_date,end_date,price,currency,details,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(uid("pitem"), id, it.phase, it.item_type, it.title, it.start_date, it.end_date, it.price ?? null, it.currency ?? null, it.details, "pending", ts).run();
  }
  await env.DB.prepare("INSERT INTO plan_dependencies (id,plan_id,depends_on_type,depends_on_id,rule_json,created_at) VALUES (?,?,?,?,?,?)")
    .bind(uid("pdep"), id, "reference_price", null, json({ reference_price: base, source: p.referenceSource, observed_at: p.referenceObservedAt, discount_pct: p.discountPct }), ts).run();
  return { id, version_no: versionNo, status: (p.ruleViolations && p.ruleViolations.length) ? "blocked" : "draft", summary, reference_price: base, event_price: eventPrice, currency, items, rule_violations: p.ruleViolations || [] };
}

export async function listPlans(env: Env, productId?: string): Promise<Record<string, unknown>[]> {
  const { results } = await env.DB.prepare(
    `SELECT p.*, (SELECT COUNT(*) FROM ai_plan_items i WHERE i.plan_id=p.id) AS item_count FROM ai_plan_versions p ${productId ? "WHERE p.product_id=?" : ""} ORDER BY p.created_at DESC LIMIT 100`
  ).bind(...(productId ? [productId] : [])).all<Record<string, unknown>>();
  return results ?? [];
}

export async function getPlan(env: Env, id: string): Promise<Record<string, unknown> | null> {
  const plan = await env.DB.prepare("SELECT * FROM ai_plan_versions WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!plan) return null;
  const { results } = await env.DB.prepare("SELECT * FROM ai_plan_items WHERE plan_id=? ORDER BY start_date, id").bind(id).all<Record<string, unknown>>();
  return { ...plan, items: results ?? [] };
}

export async function confirmPlan(env: Env, id: string): Promise<Record<string, unknown>> {
  const plan = await getPlan(env, id);
  if (!plan) throw new Error("PLAN_NOT_FOUND");
  if (s(plan.status) === "confirmed") return { already: true, plan_id: id };
  try {
    const inp = JSON.parse(s(plan.input_json) || "{}") as Record<string, unknown>;
    const v = Array.isArray(inp.rule_violations) ? inp.rule_violations : [];
    if (v.length) throw new Error(`RULE_VIOLATION: ${v.join("；")}。请先调整折扣或更新知识规则。`);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("RULE_VIOLATION")) throw e;
  }
  const items = (plan.items || []) as Record<string, unknown>[];
  const results: Record<string, unknown>[] = [];
  let ok = 0, failed = 0;
  for (const item of items) {
    if (s(item.status) === "written") { ok += 1; results.push({ id: item.id, status: "written" }); continue; }
    try {
      let ref: Record<string, unknown> = {};
      if (s(item.item_type) === "price") {
        const r = await ops.createPricePlan(env, { store_id: s(plan.store_id), product_id: s(plan.product_id), start_date: s(item.start_date), end_date: s(item.end_date), price: Number(item.price), currency: s(item.currency) || "USD", price_type: "listing", notes: `AI计划 ${id}｜${s(item.title)}` });
        ref = { price_plan_id: r.id, conflicts: r.conflicts };
        await env.DB.prepare("UPDATE ai_plan_items SET status='written',price_plan_id=? WHERE id=?").bind(r.id, item.id).run();
      } else if (s(item.item_type) === "event") {
        const eid = await ops.createEvent(env, { store_id: s(plan.store_id), product_id: s(plan.product_id), title: s(item.title), event_type: "promotion", start_date: s(item.start_date), end_date: s(item.end_date), notes: s(item.details) });
        ref = { calendar_event_id: eid };
        await env.DB.prepare("UPDATE ai_plan_items SET status='written',calendar_event_id=? WHERE id=?").bind(eid, item.id).run();
      } else if (s(item.item_type) === "task") {
        const tid = await createTask(env, { name: s(item.title), task_type: "inspection", description: s(item.details), scope_type: "product", store_id: s(plan.store_id), product_id: s(plan.product_id), trigger_mode: "manual", frequency: "daily", data_source: "AI-1", config_json: { item_key: s(item.title).includes("巡检") ? "rhythm" : "inventory" } });
        ref = { task_id: tid };
        await env.DB.prepare("UPDATE ai_plan_items SET status='written',calendar_event_id=NULL WHERE id=?").bind(item.id).run();
      } else { await env.DB.prepare("UPDATE ai_plan_items SET status='written' WHERE id=?").bind(item.id).run(); }
      ok += 1; results.push({ id: item.id, status: "written", ...ref });
    } catch (e) {
      failed += 1; results.push({ id: item.id, status: "failed", error: e instanceof Error ? e.message : "WRITE_FAILED" });
    }
  }
  const status = failed === 0 ? "confirmed" : ok > 0 ? "partial" : "failed";
  await env.DB.prepare("UPDATE ai_plan_versions SET status=?,confirmed_at=? WHERE id=?").bind(status, nowIso(), id).run();
  return { plan_id: id, status, success: ok, failed, results };
}

export async function recalcPlan(env: Env, id: string, newReference: number, reason = "参考价变化"): Promise<Record<string, unknown>> {
  const plan = await getPlan(env, id);
  if (!plan) throw new Error("PLAN_NOT_FOUND");
  if (!Number.isFinite(newReference) || !(newReference > 0)) throw new Error("REFERENCE_INVALID");
  const oldRef = Number(plan.reference_price) || 0;
  if (!oldRef) throw new Error("REFERENCE_MISSING");
  const ratio = newReference / oldRef;
  const cutoff = today();
  const items = ((plan.items || []) as Record<string, unknown>[]).filter(i =>
    i.item_type === "price" && i.status === "pending" && !i.price_plan_id && s(i.start_date) > cutoff);
  if (!items.length) throw new Error("NO_FUTURE_PENDING_PRICES");
  const product = await env.DB.prepare("SELECT id FROM product_catalog WHERE id=? AND store_id=? AND is_active=1")
    .bind(plan.product_id, plan.store_id).first();
  if (!product) throw new Error("PRODUCT_NOT_FOUND");
  const newId = uid("plan");
  const versionNo = Number(plan.version_no || 1) + 1;
  const ts = nowIso();
  const summary = `参考价由 ${oldRef} 调整为 ${newReference}（${reason}）。生成新版本 v${versionNo}；原计划 ${s(plan.status)} 保持不变，未覆盖已确认或已执行记录。`;
  const batch = [env.DB.prepare(
    `INSERT INTO ai_plan_versions (id,session_id,product_id,store_id,title,activity_type,status,reference_price,reference_source,reference_observed_at,reference_type,base_price,min_margin,currency,knowledge_refs,input_json,summary,version_no,parent_plan_id,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(newId, plan.session_id || null, plan.product_id, plan.store_id, `${s(plan.title)} · 重算 v${versionNo}`, plan.activity_type, "draft",
    newReference, "recalculated", nowIso(), plan.reference_type, newReference, null, plan.currency, plan.knowledge_refs,
    json({ recalc_from: id, reason, old_reference: oldRef, new_reference: newReference }), summary, versionNo, id, ts)];
  for (const it of items) {
    const oldPrice = Number(it.price) || 0;
    const newPrice = Math.round(oldPrice * ratio * 100) / 100;
    batch.push(env.DB.prepare(
      `INSERT INTO ai_plan_items (id,plan_id,phase,item_type,title,start_date,end_date,price,currency,details,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(uid("pitem"), newId, it.phase, "price", s(it.title).replace(String(oldPrice), String(newPrice)), it.start_date, it.end_date, newPrice, it.currency, `${s(it.details)}｜按参考价比例 ${ratio.toFixed(4)} 重算`, "pending", ts));
  }
  batch.push(env.DB.prepare("INSERT INTO plan_dependencies (id,plan_id,depends_on_type,depends_on_id,rule_json,created_at) VALUES (?,?,?,?,?,?)")
    .bind(uid("pdep"), newId, "plan", id, json({ old_reference: oldRef, new_reference: newReference, ratio, reason }), ts));
  await env.DB.batch(batch);
  return { plan_id: newId, version_no: versionNo, old_plan_id: id, old_reference: oldRef, new_reference: newReference, ratio, summary };
}

// Non-production acceptance probe. Return only coverage, never provider payloads.
export async function verifyTestListings(env: Env, ids: string[]) {
  if (env.APP_ENV !== "test") throw Error("TEST_ENV_REQUIRED");
  if (ids.length !== 3 || new Set(ids).size !== 3) throw Error("THREE_PRODUCTS_REQUIRED");
  const contexts: LiveProductContext[] = [];
  for (const id of ids) {
    const ctx = await getLiveContext(env,id);
    if (!ctx?.asin || !ctx.storeId || !s(ctx.product.sku).trim()) throw Error("PRODUCT_IDENTITY_REQUIRED");
    contexts.push(ctx);
  }
  const [a,b,c] = contexts;
  if (a.asin !== b.asin || a.asin !== c.asin || a.storeId !== b.storeId ||
      a.storeId === c.storeId || a.product.sku === b.product.sku) throw Error("TEST_SCOPE_INVALID");
  const listing: boolean[] = [];
  for (const ctx of contexts) {
    const result = await live.fetchListing(env, ctx.storeId, ctx.asin, s(ctx.product.sku));
    listing.push(result.ok && result.data?.msku === ctx.product.sku);
  }
  // Performance and profit are ASIN aggregates. Query once per store.
  const stores = [];
  for (const ctx of [a,c]) {
    const performance = await live.fetchPerformance(env,ctx.storeId,ctx.asin,ctx.mid,30,ctx.currency);
    const profit = await live.fetchProfit(env,ctx.storeId,ctx.asin,90,ctx.currency);
    stores.push({
      performance: performance.ok && performance.data?.units != null,
      profit: profit.ok && profit.data?.gross_profit != null
    });
  }
  return { listing, stores, matched: listing.every(Boolean) && stores.every(x => x.performance && x.profit) };
}
