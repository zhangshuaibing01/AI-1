/**
 * P06-001 AI 智能运营中枢：任务中心、巡检中心、知识库、AI 助手与计划版本。
 * 所有写入只作用于 AI-1 D1；不转发亚马逊/领星写入。
 */
import * as ops from "./operations";
import * as products from "./products";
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

/* ------------------------------ 任务中心 ------------------------------ */

export interface TaskInput {
  name: string; task_type: string; description?: string; scope_type?: string;
  store_id?: string; product_id?: string; trigger_mode?: string; frequency?: string;
  schedule_time?: string; schedule_day?: number; run_date?: string; timezone?: string;
  data_source?: string; config_json?: unknown; enabled?: number;
}

const TZ_OFFSET: Record<string, number> = { "Asia/Shanghai": 8, "UTC": 0, "America/New_York": -5, "Europe/London": 0, "Europe/Berlin": 1, "Asia/Tokyo": 9 };
function tzOffsetHours(tz: string): number { return TZ_OFFSET[tz] ?? 8; }

export function computeNextRun(task: Pick<TaskInput, "frequency" | "schedule_time" | "schedule_day" | "run_date" | "timezone">, from = new Date()): string | null {
  const tz = task.timezone || "Asia/Shanghai";
  const offset = tzOffsetHours(tz);
  const [hh, mm] = (task.schedule_time || "09:00").split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  const local = new Date(from.getTime() + offset * 3600_000);
  const y = local.getUTCFullYear(), mo = local.getUTCMonth(), d = local.getUTCDate();
  const make = (year: number, month: number, day: number) => {
    const utc = Date.UTC(year, month, day, hh - offset, mm, 0, 0);
    return new Date(utc).toISOString();
  };
  if (task.frequency === "once") {
    if (!task.run_date) return null;
    const t = make(Number(task.run_date.slice(0, 4)), Number(task.run_date.slice(5, 7)) - 1, Number(task.run_date.slice(8, 10)));
    return Date.parse(t) > from.getTime() ? t : null;
  }
  if (task.frequency === "daily") {
    let t = make(y, mo, d);
    if (Date.parse(t) <= from.getTime()) t = make(y, mo, d + 1);
    return t;
  }
  if (task.frequency === "weekly") {
    const target = clamp(Number(task.schedule_day ?? 1), 0, 6);
    let t = make(y, mo, d);
    const localDow = new Date(Date.UTC(y, mo, d)).getUTCDay();
    let add = (target - localDow + 7) % 7;
    if (add === 0 && Date.parse(t) <= from.getTime()) add = 7;
    t = make(y, mo, d + add);
    return t;
  }
  if (task.frequency === "monthly") {
    const target = clamp(Number(task.schedule_day ?? 1), 1, 28);
    let t = make(y, mo, target);
    if (Date.parse(t) <= from.getTime()) t = make(y, mo + 1, target);
    return t;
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
  const key = source === "schedule" ? `${taskId}|${scheduledFor || ts.slice(0, 16)}` : `${taskId}|manual|${Date.now()}`;
  const runId = uid("trun");
  try {
    await env.DB.prepare(
      `INSERT INTO ai_task_runs (id,task_id,run_key,trigger_source,status,started_at,data_source,data_completeness) VALUES (?,?,?,?,?,?,?,?)`
    ).bind(runId, taskId, key, source, "running", ts, task.data_source || null, null).run();
  } catch {
    const existing = await env.DB.prepare("SELECT * FROM ai_task_runs WHERE run_key=?").bind(key).first();
    return { skipped: true, reason: "duplicate", run: existing };
  }
  await env.DB.prepare("UPDATE ai_tasks SET status='running', updated_at=? WHERE id=?").bind(ts, taskId).run();
  let result: Record<string, unknown> = {};
  try {
    const type = s(task.task_type);
    const config = parseJson<Record<string, unknown>>(task.config_json, {});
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
    await env.DB.prepare(
      `UPDATE ai_task_runs SET status=?,finished_at=?,data_completeness=?,summary=?,problems=?,ai_conclusion=?,suggestions=?,result_json=? WHERE id=?`
    ).bind(status, finished, s(result.data_completeness) || "partial", summary, s(result.problems) || null, s(result.ai_conclusion) || null, s(result.suggestions) || null, json(result), runId).run();
    const next = Number(task.enabled) && s(task.trigger_mode) !== "manual"
      ? computeNextRun({ frequency: s(task.frequency), schedule_time: s(task.schedule_time), schedule_day: n(task.schedule_day) ?? undefined, run_date: s(task.run_date), timezone: s(task.timezone) })
      : null;
    await env.DB.prepare("UPDATE ai_tasks SET status=?,last_run_at=?,next_run_at=?,last_result=?,last_error=NULL,updated_at=? WHERE id=?")
      .bind(status, finished, next, summary.slice(0, 500), finished, taskId).run();
    return { run_id: runId, status, summary, result };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "TASK_FAILED";
    const finished = nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE ai_task_runs SET status='failed',finished_at=?,error=?,summary=? WHERE id=?").bind(finished, msg.slice(0, 500), "执行失败", runId),
      env.DB.prepare("UPDATE ai_tasks SET status='failed',last_run_at=?,last_error=?,updated_at=? WHERE id=?").bind(finished, msg.slice(0, 500), finished, taskId)
    ]);
    return { run_id: runId, status: "failed", error: msg };
  }
}

export async function runDueTasks(env: Env): Promise<{ ran: number; skipped: number }> {
  const now = nowIso();
  const { results } = await env.DB.prepare(
    "SELECT id FROM ai_tasks WHERE enabled=1 AND trigger_mode!='manual' AND next_run_at IS NOT NULL AND next_run_at<=? ORDER BY next_run_at LIMIT 5"
  ).bind(now).all<{ id: string }>();
  let ran = 0, skipped = 0;
  for (const row of results ?? []) {
    const scheduledFor = now.slice(0, 16);
    const r = await runTask(env, row.id, "schedule", scheduledFor);
    if (r.skipped) skipped += 1; else ran += 1;
  }
  return { ran, skipped };
}

async function buildAnalysis(env: Env, type: string, productId?: string, storeId?: string): Promise<Record<string, unknown>> {
  let pid = productId || "";
  if (!pid && storeId) {
    const row = await env.DB.prepare("SELECT id FROM product_catalog WHERE store_id=? AND is_active=1 AND node_type!='parent' ORDER BY asin LIMIT 1").bind(storeId).first<{ id: string }>();
    pid = row?.id || "";
  }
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
  const problems: string[] = [];
  if (!snap) problems.push("缺少库存/销量快照");
  if (!forecast || forecast.available_qty === null) problems.push("库存预测不可用");
  const days = forecast ? n(forecast.days_left) : null;
  if (days !== null && days <= 15) problems.push(`预计可售 ${days.toFixed(1)} 天，存在断货风险`);
  if (snap && n(snap.available_qty) === 0) problems.push("当前无可售库存");
  const activePlan = plans.find((p) => s(p.status) === "active" || s(p.start_date) <= today() && s(p.end_date) >= today());
  const summary = `${s(d.display_name) || s(d.sku) || pid}：${snap ? `可售 ${n(snap.available_qty) ?? "—"}、14 天日均 ${n(snap.avg_14) ?? "—"}` : "无库存快照"}${forecast ? `，预计 ${n(forecast.days_left)?.toFixed(1) ?? "—"} 天售罄` : ""}${activePlan ? `，当前价格计划 ${activePlan.price} ${activePlan.currency || ""}` : "，无生效价格计划"}`;
  const conclusion = problems.length ? `发现 ${problems.length} 项风险：${problems.join("；")}` : "当前未发现库存或价格计划的明显异常";
  const suggestions = problems.length ? "建议先核对最新库存与销量，再决定是否补货、调价或暂停活动。" : "保持现有节奏，按日巡检继续观察。";
  return {
    type, product_id: pid, data_completeness: snap ? "complete" : "insufficient",
    summary, problems: problems.join("；"), ai_conclusion: conclusion, suggestions,
    metrics: { snapshot: snap, forecast, competitor_count: comps.length }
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
    if (opts.productId) productIds = [opts.productId];
    else if (opts.storeId) {
      const { results } = await env.DB.prepare("SELECT id FROM product_catalog WHERE store_id=? AND is_active=1 AND node_type!='parent' ORDER BY asin LIMIT 20").bind(opts.storeId).all<{ id: string }>();
      productIds = (results ?? []).map((r) => r.id);
    } else {
      const { results } = await env.DB.prepare("SELECT id FROM product_catalog WHERE is_active=1 AND node_type!='parent' ORDER BY last_seen_at DESC LIMIT 20").all<{ id: string }>();
      productIds = (results ?? []).map((r) => r.id);
    }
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

async function evaluateItem(env: Env, item: Record<string, unknown>, productId: string): Promise<{ result: string; actual: unknown; reason?: string; analysis?: string; suggestion?: string } | null> {
  const key = s(item.key);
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
  if (opts.site) { where.push("(d.scope_site IS NULL OR d.scope_site='' OR d.scope_site=?)"); binds.push(opts.site); }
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

export async function knowledgeConflicts(env: Env, opts: { site?: string; activityType?: string } = {}): Promise<Record<string, unknown>[]> {
  const where = ["enabled=1"]; const binds: unknown[] = [];
  if (opts.site) { where.push("(site IS NULL OR site='' OR site=?)"); binds.push(opts.site); }
  if (opts.activityType) { where.push("(activity_type IS NULL OR activity_type='' OR activity_type=?)"); binds.push(opts.activityType); }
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

export async function checkRuleConstraints(env: Env, opts: { site?: string; activityType?: string; discountPct: number }): Promise<{ warnings: string[]; violations: string[]; rules: Record<string, unknown>[] }> {
  const where = ["enabled=1", "rule_type IN ('activity','price')"]; const binds: unknown[] = [];
  if (opts.site) { where.push("(site IS NULL OR site='' OR site=?)"); binds.push(opts.site); }
  if (opts.activityType) { where.push("(activity_type IS NULL OR activity_type='' OR activity_type=?)"); binds.push(opts.activityType); }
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
  await env.DB.prepare(
    `INSERT INTO knowledge_rules (id,doc_id,rule_type,name,site,product_id,activity_type,condition_json,action_json,priority,effective_from,effective_to,version,enabled,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,1,?)`
  ).bind(id, s(input.doc_id) || null, s(input.rule_type) || "price", s(input.name) || "规则", s(input.site) || null,
    s(input.product_id) || null, s(input.activity_type) || null,
    typeof input.condition_json === "string" ? input.condition_json : json(input.condition_json ?? {}),
    typeof input.action_json === "string" ? input.action_json : json(input.action_json ?? {}),
    Number(input.priority) || 100, s(input.effective_from) || null, s(input.effective_to) || null, nowIso()).run();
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

export async function assistantMessage(env: Env, input: AssistantInput): Promise<Record<string, unknown>> {
  const ts = nowIso();
  let sessionId = input.session_id || "";
  if (sessionId) {
    const exists = await env.DB.prepare("SELECT id FROM ai_assistant_sessions WHERE id=?").bind(sessionId).first();
    if (!exists) sessionId = "";
  }
  if (!sessionId) {
    sessionId = uid("ases");
    await env.DB.prepare("INSERT INTO ai_assistant_sessions (id,title,product_id,store_id,context_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(sessionId, input.message.slice(0, 40) || "运营咨询", input.product_id || null, input.store_id || null, json({ goal: input.goal, activity_type: input.activity_type }), ts, ts).run();
  }
  await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,created_at) VALUES (?,?,?,?,?)")
    .bind(uid("amsg"), sessionId, "user", input.message, ts).run();

  let productId = input.product_id || "";
  if (!productId) {
    const candidates = await findProducts(env, input.message, input.store_id);
    if (candidates.length > 1) {
      const text = `找到 ${candidates.length} 个匹配产品，请先选择具体产品：` + candidates.map((c) => `${s(c.display_name) || s(c.sku)}（${s(c.id)}）`).join("；");
      await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,created_at) VALUES (?,?,?,?,?,?)")
        .bind(uid("amsg"), sessionId, "assistant", text, json([]), nowIso()).run();
      return { session_id: sessionId, reply: text, candidates };
    }
    if (candidates.length === 1) productId = s(candidates[0].id);
  }
  if (!productId) {
    const text = "缺少产品上下文。请在页面上选择产品，或使用人工品名 / SKU / ASIN 精确指定。";
    await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,created_at) VALUES (?,?,?,?,?,?)")
      .bind(uid("amsg"), sessionId, "assistant", text, json([]), nowIso()).run();
    return { session_id: sessionId, reply: text };
  }
  const detail = await ops.getProductDetail(env, productId, 14) as Record<string, unknown> | null;
  if (!detail) throw new Error("PRODUCT_NOT_FOUND");
  const product = (detail.product || {}) as Record<string, unknown>;
  const pName = s(product.display_name) || s(product.sku) || productId;
  const storeId = s(product.store_id) || input.store_id || "";
  const snap = (detail.snapshot || null) as Record<string, unknown> | null;
  const forecast = (detail.forecast || null) as Record<string, unknown> | null;
  const knowledge = await searchKnowledge(env, `${input.activity_type || ""} ${input.goal || ""} ${input.message}`, { productId, limit: 8 });
  const citations = knowledge.citations;
  const conflicts = await knowledgeConflicts(env, { site: s(product.marketplace) || undefined, activityType: input.activity_type });
  const ruleCheck = await checkRuleConstraints(env, { site: s(product.marketplace) || undefined, activityType: input.activity_type, discountPct: Number(input.discount_pct ?? 15) });
  const violations = ruleCheck.violations;
  const warnings: string[] = ["缺少真实成本、佣金与广告费用，利润底线 min_margin 未设置，无法校验利润；不得据此直接执行真实改价。", ...ruleCheck.warnings, ...violations.map((v) => `规则违规：${v}`)];

  if (!input.start_date || !input.end_date) {
    const text = `已识别产品「${pName}」。当前可售 ${snap ? n(snap.available_qty) ?? "—" : "无数据"}，14 天日均 ${snap ? n(snap.avg_14) ?? "—" : "—"}，预计可售 ${forecast ? (n(forecast.days_left)?.toFixed(1) ?? "无法预测") : "无预测"} 天。\n\n要生成可执行的运营计划，请补充活动开始日期、结束日期和折扣比例。已检索 ${citations.length} 篇已发布知识。`;
    await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,created_at) VALUES (?,?,?,?,?,?)")
      .bind(uid("amsg"), sessionId, "assistant", text, json(citations), nowIso()).run();
    return { session_id: sessionId, reply: text, citations, product: { id: detail.id, display_name: detail.display_name, sku: detail.sku } };
  }

  const reference = await latestPrice(env, productId);
  const referencePrice = n(reference?.price) ?? n(snap?.price);
  if (referencePrice === null || referencePrice <= 0) {
    const text = "缺少真实参考价（listing_price），无法制定价格计划。请先同步产品数据或补充实际售价。";
    await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,created_at) VALUES (?,?,?,?,?,?)")
      .bind(uid("amsg"), sessionId, "assistant", text, json(citations), nowIso()).run();
    return { session_id: sessionId, reply: text, citations };
  }
  const discount = clamp(Number(input.discount_pct ?? 15), 0, 90);
  const plan = await createPlan(env, {
    sessionId, productId, storeId, detail, productName: pName, referencePrice,
    referenceSource: s(reference?.source) || "product_inventory_snapshots",
    referenceObservedAt: s(reference?.observed_at) || s(snap?.observed_at) || "",
    referenceType: s(reference?.price_type) || "listing",
    activityType: input.activity_type || "promotion", startDate: input.start_date, endDate: input.end_date,
    discountPct: discount, goal: input.goal || input.message, citations, ruleViolations: ruleCheck.violations
  });
  if (conflicts.length) warnings.push(`检测到 ${conflicts.length} 组知识规则冲突，请先人工确认适用范围。`);
  const reply = `已生成运营计划草案 v${plan.version_no}（尚未写入日历）。\n\n${plan.summary}\n\n风险提示：\n- ${warnings.join("\n- ")}\n\n请确认后点击「确认写入日历」；确认前不会创建正式运营事件。`;
  await env.DB.prepare("INSERT INTO ai_assistant_messages (id,session_id,role,content,citations_json,tool_calls_json,created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(uid("amsg"), sessionId, "assistant", reply, json(citations), json([{ tool: "plan.generate", plan_id: plan.id }]), nowIso()).run();
  return { session_id: sessionId, reply, citations, warnings, conflicts, plan };
}

async function createPlan(env: Env, p: {
  sessionId: string; productId: string; storeId: string; detail: Record<string, unknown>; productName: string;
  referencePrice: number; referenceSource: string; referenceObservedAt: string; referenceType: string;
  activityType: string; startDate: string; endDate: string; discountPct: number; goal: string;
  citations: Record<string, unknown>[]; parentPlanId?: string; versionNo?: number; ruleViolations?: string[];
}): Promise<Record<string, unknown>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(p.endDate) || p.endDate < p.startDate) throw new Error("DATE_RANGE_INVALID");
  const id = uid("plan");
  const base = p.referencePrice;
  const eventPrice = Math.round(base * (1 - p.discountPct / 100) * 100) / 100;
  const warmPrice = Math.round(base * (1 - p.discountPct / 200) * 100) / 100;
  const currency = s((p.detail.snapshot as Record<string, unknown> | null)?.currency) || "USD";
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
  const summary = `产品：${p.productName}\n参考价：${base} ${currency}（${p.referenceType}，${p.referenceObservedAt || "时间未知"}）\n活动：${p.startDate} 至 ${p.endDate}，折扣 ${p.discountPct}%\n阶段：准备 ${prepStart}—${addDays(p.startDate, -1)}；预热 ${warmStart}—${addDays(p.startDate, -1)}；活动 ${p.startDate}—${p.endDate}；恢复 ${recoverStart}—${recoverEnd}；复盘 ${recoverEnd}—${addDays(recoverEnd, 3)}\n知识依据：${p.citations.length ? p.citations.map((c) => s(c.title)).join("；") : "未检索到已发布知识，计划仅基于真实业务数据"}\n利润校验：缺少真实成本 / 佣金 / 广告费，min_margin=null，未能校验利润底线`;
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
  if (!(newReference > 0)) throw new Error("REFERENCE_INVALID");
  const oldRef = Number(plan.reference_price) || 0;
  if (!oldRef) throw new Error("REFERENCE_MISSING");
  const ratio = newReference / oldRef;
  const items = ((plan.items || []) as Record<string, unknown>[]).filter((i) => s(i.item_type) === "price");
  const detail = await ops.getProductDetail(env, s(plan.product_id), 14) as Record<string, unknown> | null;
  if (!detail) throw new Error("PRODUCT_NOT_FOUND");
  const newId = uid("plan");
  const versionNo = Number(plan.version_no || 1) + 1;
  const ts = nowIso();
  const summary = `参考价由 ${oldRef} 调整为 ${newReference}（${reason}）。生成新版本 v${versionNo}；原计划 ${s(plan.status)} 保持不变，未覆盖已确认或已执行记录。`;
  await env.DB.prepare(
    `INSERT INTO ai_plan_versions (id,session_id,product_id,store_id,title,activity_type,status,reference_price,reference_source,reference_observed_at,reference_type,base_price,min_margin,currency,knowledge_refs,input_json,summary,version_no,parent_plan_id,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(newId, plan.session_id || null, plan.product_id, plan.store_id, `${s(plan.title)} · 重算 v${versionNo}`, plan.activity_type, "draft",
    newReference, "recalculated", nowIso(), plan.reference_type, newReference, null, plan.currency, plan.knowledge_refs,
    json({ recalc_from: id, reason, old_reference: oldRef, new_reference: newReference }), summary, versionNo, id, ts).run();
  for (const it of items) {
    const oldPrice = Number(it.price) || 0;
    const newPrice = Math.round(oldPrice * ratio * 100) / 100;
    await env.DB.prepare(
      `INSERT INTO ai_plan_items (id,plan_id,phase,item_type,title,start_date,end_date,price,currency,details,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(uid("pitem"), newId, it.phase, "price", s(it.title).replace(String(oldPrice), String(newPrice)), it.start_date, it.end_date, newPrice, it.currency, `${s(it.details)}｜按参考价比例 ${ratio.toFixed(4)} 重算`, "pending", ts).run();
  }
  await env.DB.prepare("INSERT INTO plan_dependencies (id,plan_id,depends_on_type,depends_on_id,rule_json,created_at) VALUES (?,?,?,?,?,?)")
    .bind(uid("pdep"), newId, "plan", id, json({ old_reference: oldRef, new_reference: newReference, ratio, reason }), ts).run();
  return { plan_id: newId, version_no: versionNo, old_plan_id: id, old_reference: oldRef, new_reference: newReference, ratio, summary };
}
