/**
 * 每日运营数据同步：产品指标随产品同步采集，竞品由竞品工具采集。
 * 默认关闭；必须由管理员在后台开启后才执行。
 */
import * as ops from "./operations";
import * as products from "./products";
import type { Env } from "./types";


export async function runDailySync(env: Env): Promise<{ ran: boolean; stores: number; competitors: number; reason?: string }> {
  const settings = await ops.getAutoSyncSettings(env);
  if (settings.auto_sync_enabled !== "1") {
    await ops.setSetting(env, "auto_sync_last_result", "skipped: disabled");
    return { ran: false, stores: 0, competitors: 0, reason: "disabled" };
  }
  const jobId = `osj_${Date.now().toString(36)}`;
  const started = ops.nowIso();
  // 每次只处理一个 50 行批次，避免超出 Worker 单次执行限制；下次从断点继续。
  const BATCH = 50;
  await env.DB.batch([
    env.DB.prepare("UPDATE operation_sync_jobs SET status='failed', error='interrupted-before-next-run', finished_at=? WHERE status='running'").bind(started),
    env.DB.prepare("INSERT INTO operation_sync_jobs (id, job_type, store_id, status, total, processed, started_at) VALUES (?, 'daily_batch', NULL, 'running', 0, 0, ?)").bind(jobId, started)
  ]);
  try {
    let storeId = await ops.getSetting(env, "auto_sync_store");
    let offset = Number(await ops.getSetting(env, "auto_sync_offset") || "0") || 0;
    let productJob = await ops.getSetting(env, "auto_sync_job");
    if (!storeId || !productJob) {
      const store = await env.DB
        .prepare("SELECT store_id FROM product_stores WHERE integration_key=? ORDER BY COALESCE(last_synced_at,'') ASC LIMIT 1")
        .bind(products.INTEGRATION_KEY)
        .first<{ store_id: string }>();
      if (!store) throw new Error("NO_STORE");
      storeId = store.store_id;
      offset = 0;
      productJob = "";
    }
    const storeRow = await env.DB.prepare("SELECT product_count FROM product_stores WHERE integration_key=? AND store_id=?")
      .bind(products.INTEGRATION_KEY, storeId).first<{ product_count: number }>();
    if (!productJob) productJob = await products.startSync(env, storeId);
    let progress: products.SyncProgress;
    try {
      progress = await products.syncBatch(env, storeId, offset, productJob, BATCH);
    } catch (error) {
      // Restart a broken cursor on the next run. A network error keeps the cursor.
      if (error instanceof Error && error.message.startsWith("SYNC_")) {
        if (error.message !== "SYNC_JOB_MISMATCH") {
          await products.failSync(env, storeId, productJob, error.message);
        }
        await env.DB.prepare(
          "UPDATE operation_settings SET value='',updated_at=? WHERE key='auto_sync_job' AND value=?"
        ).bind(ops.nowIso(),productJob).run();
      }
      throw error;
    }
    const done = progress.done;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_store',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(done ? "" : storeId, ops.nowIso()),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_offset',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(done ? "0" : String(progress.offset), ops.nowIso()),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_job',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(done ? "" : productJob, ops.nowIso())
    ]);
    await refreshStoreForecasts(env, storeId, 20);
    const comp = await ops.syncAllCompetitors(env);
    const finished = ops.nowIso();
    const next = done ? "next-store" : `offset=${progress.offset}`;
    const summary = `ok: store=${storeId} processed=${progress.processed}/${progress.total} ${next}, competitors=${comp.ok}/${comp.total}`;
    await env.DB.batch([
      env.DB.prepare("UPDATE operation_sync_jobs SET status='completed', store_id=?, total=?, processed=?, finished_at=?, error=NULL WHERE id=?")
        .bind(storeId, progress.total || storeRow?.product_count || 0, progress.processed, finished, jobId),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_last_run',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(finished, finished),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_last_result',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(summary.slice(0, 300), finished)
    ]);
    return { ran: true, stores: 1, competitors: comp.ok };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "DAILY_SYNC_FAILED";
    await env.DB.prepare("UPDATE operation_sync_jobs SET status='failed', error=?, finished_at=? WHERE id=?").bind(msg.slice(0, 300), ops.nowIso(), jobId).run();
    await ops.setSetting(env, "auto_sync_last_result", `failed: ${msg}`.slice(0, 300));
    return { ran: false, stores: 0, competitors: 0, reason: msg };
  }
}
async function refreshStoreForecasts(env: Env, storeId: string, limit = 80): Promise<void> {
  const { results } = await env.DB
    .prepare(
      `SELECT s.product_id FROM product_inventory_snapshots s
       WHERE s.store_id=? AND s.business_date=(SELECT MAX(business_date) FROM product_inventory_snapshots x WHERE x.product_id=s.product_id)
       ORDER BY s.available_qty DESC LIMIT ?`
    )
    .bind(storeId, limit)
    .all<{ product_id: string }>();
  for (const row of results ?? []) {
    try {
      const p = await env.DB.prepare("SELECT node_type FROM product_catalog WHERE id=?").bind(row.product_id).first<{ node_type: string }>();
      if (p?.node_type !== "parent") await ops.computeForecast(env, row.product_id, 14);
    } catch { /* 单个失败不影响其他 */ }
  }
}
