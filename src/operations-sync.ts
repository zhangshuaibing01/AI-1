/**
 * 每日运营数据同步：产品指标随产品同步采集，竞品由竞品工具采集。
 * 默认关闭；必须由管理员在后台开启后才执行。
 */
import * as ops from "./operations";
import * as products from "./products";
import type { Env } from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runDailySync(env: Env): Promise<{ ran: boolean; stores: number; competitors: number; reason?: string }> {
  const settings = await ops.getAutoSyncSettings(env);
  if (settings.auto_sync_enabled !== "1") {
    await ops.setSetting(env, "auto_sync_last_result", "skipped: disabled");
    return { ran: false, stores: 0, competitors: 0, reason: "disabled" };
  }
  const jobId = `osj_${Date.now().toString(36)}`;
  const started = ops.nowIso();
  await env.DB.prepare("INSERT INTO operation_sync_jobs (id, job_type, store_id, status, total, processed, started_at) VALUES (?, 'daily', NULL, 'running', 0, 0, ?)")
    .bind(jobId, started).run();
  let storesDone = 0;
  try {
    const { results } = await env.DB
      .prepare("SELECT store_id, product_count, last_synced_at FROM product_stores WHERE integration_key=? ORDER BY COALESCE(last_synced_at,'') ASC LIMIT 2")
      .bind(products.INTEGRATION_KEY)
      .all<{ store_id: string; product_count: number; last_synced_at: string | null }>();
    for (const store of results ?? []) {
      let offset = 0;
      let job = await products.startSync(env, store.store_id);
      for (let page = 0; page < 80; page += 1) {
        const progress = await products.syncBatch(env, store.store_id, offset, job);
        offset = progress.offset;
        if (progress.done) break;
        await sleep(1100);
      }
      storesDone += 1;
      await refreshStoreForecasts(env, store.store_id);
    }
    const comp = await ops.syncAllCompetitors(env);
    const finished = ops.nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE operation_sync_jobs SET status='completed', total=?, processed=?, finished_at=? WHERE id=?").bind(storesDone, storesDone, finished, jobId),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_last_run',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(finished, finished),
      env.DB.prepare("INSERT INTO operation_settings (key,value,updated_at) VALUES ('auto_sync_last_result',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(`ok: stores=${storesDone}, competitors=${comp.ok}/${comp.total}`, finished)
    ]);
    return { ran: true, stores: storesDone, competitors: comp.ok };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "DAILY_SYNC_FAILED";
    await env.DB.prepare("UPDATE operation_sync_jobs SET status='failed', error=?, finished_at=? WHERE id=?").bind(msg.slice(0, 300), ops.nowIso(), jobId).run();
    await ops.setSetting(env, "auto_sync_last_result", `failed: ${msg}`.slice(0, 300));
    return { ran: false, stores: storesDone, competitors: 0, reason: msg };
  }
}

async function refreshStoreForecasts(env: Env, storeId: string): Promise<void> {
  const { results } = await env.DB
    .prepare(
      `SELECT s.product_id FROM product_inventory_snapshots s
       WHERE s.store_id=? AND s.business_date=(SELECT MAX(business_date) FROM product_inventory_snapshots x WHERE x.product_id=s.product_id)
       ORDER BY s.available_qty DESC LIMIT 80`
    )
    .bind(storeId)
    .all<{ product_id: string }>();
  for (const row of results ?? []) {
    try {
      const p = await env.DB.prepare("SELECT node_type FROM product_catalog WHERE id=?").bind(row.product_id).first<{ node_type: string }>();
      if (p?.node_type !== "parent") await ops.computeForecast(env, row.product_id, 14);
    } catch { /* 单个失败不影响其他 */ }
  }
}
