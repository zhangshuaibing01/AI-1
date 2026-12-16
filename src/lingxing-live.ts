import { completeSum, selectLiveRow, usablePage } from "./live-identity";
/**
 * P06-002 领星 MCP 实时数据层。
 *
 * 设计约束：
 *  - 只读：只调用 toolType=read 的业务工具，绝不调用亚马逊 / 领星写入工具；
 *  - 实时：每次请求现场调用 MCP，不读取历史库冒充实时数据；
 *  - 不持久化：本模块只返回归一化后的必要字段，原始报文不落 D1 / KV / R2 / 本地文件；
 *  - 失败可解释：区分未连接、超时、权限、字段缺失，返回 errors[]，由调用方显示数据不足。
 */
import { decryptSecret } from "./crypto";
import * as db from "./db";
import { parseSsePayloads } from "./mcp";
import type { Env } from "./types";

const INTEGRATION_KEY = "lingxing-mcp";
const UPSTREAM_TIMEOUT_MS = 15_000;

export interface LiveError { section: string; code: string; message: string }
export interface LiveResult<T> { ok: boolean; data: T | null; error?: LiveError }

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}
function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
function today(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}
function asList(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : [];
}
function rankList(v: unknown, categoryKey = "category", rankKey = "rank"): { category: string; rank: number }[] {
  let arr: unknown = v;
  if (typeof v === "string" && v.trim()) {
    try { arr = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => {
    const o = (x || {}) as Record<string, unknown>;
    return { category: str(o[categoryKey]), rank: num(o[rankKey]) ?? 0 };
  }).filter((x) => x.category);
}
function rowsOf(data: Record<string, unknown>): Record<string, unknown>[] {
  const inner = data.data;
  if (Array.isArray(inner)) return asList(inner);
  if (inner && typeof inner === "object") {
    const obj = inner as Record<string, unknown>;
    if (Array.isArray(obj.list)) return asList(obj.list);
    if (Array.isArray(obj.data)) return asList(obj.data);
  }
  return asList(data.list);
}
function pickData(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") return null;
  let cur = payload as Record<string, unknown>;
  // 领星常见两层 {code:1,data:{code:1,data:{...}}}；只解包，不做任何字段推断。
  for (let i = 0; i < 3; i += 1) {
    if (Array.isArray(cur.data)) break;
    if (cur.code !== undefined && cur.data && typeof cur.data === "object") {
      cur = cur.data as Record<string, unknown>;
      continue;
    }
    break;
  }
  return cur;
}
function errorMessage(code: string): string {
  if (code.includes("NOT_CONNECTED")) return "领星 MCP 尚未连接";
  if (code.includes("TIMEOUT") || code.includes("NETWORK")) return "领星 MCP 请求超时或网络不可用";
  if (code.includes("401") || code.includes("403")) return "领星 MCP 权限不足";
  if (code.includes("RATE")) return "领星 MCP 触发限流";
  if (code.includes("DECRYPT") || code.includes("MASTER_KEY")) return "领星 MCP 凭证解密失败，请检查主密钥是否与写入时一致";
  if (code.includes("NO_DATA") || code.includes("EMPTY")) return "领星 MCP 本次未返回该字段数据";
  return "领星 MCP 未返回可用数据或返回字段不完整";
}

/** 直接调用领星 MCP，复用 AI-1 已保存的加密凭证；不经过 AI-1 对外网关。 */
export async function callLingxing(
  env: Env,
  toolId: string,
  params: Record<string, unknown>
): Promise<{ ok: boolean; data?: Record<string, unknown>; errorCode?: string }> {
  const integration = await db.getIntegration(env.DB, INTEGRATION_KEY);
  if (!integration || integration.enabled !== 1) return { ok: false, errorCode: "UPSTREAM_NOT_CONFIGURED" };
  const credential = await db.getActiveCredential(env.DB, integration.id);
  if (!credential) return { ok: false, errorCode: "UPSTREAM_NOT_CONNECTED" };
  if (!env.CREDENTIAL_MASTER_KEY) return { ok: false, errorCode: "MASTER_KEY_MISSING" };
  let secret = "";
  try {
    secret = await decryptSecret(
      { ciphertext: credential.ciphertext, nonce: credential.nonce, keyVersion: credential.key_version },
      env.CREDENTIAL_MASTER_KEY
    );
  } catch {
    return { ok: false, errorCode: "CREDENTIAL_DECRYPT_FAILED" };
  }
  const url = (credential.base_url || integration.base_url || "").trim();
  if (!url.startsWith("https://")) return { ok: false, errorCode: "UPSTREAM_URL_INVALID" };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "AI-1-LiveRead/0.7 (+https://ai-1.sorilo-uk.com)",
          "mcp-protocol-version": "2025-06-18",
          [credential.header_name || "X-Mcp-Key"]: secret
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "action", arguments: { toolId, params } }
        }),
        redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });
      if (resp.status !== 200) {
        if ((resp.status === 429 || resp.status >= 500) && attempt === 0) continue;
        return { ok: false, errorCode: `UPSTREAM_HTTP_${resp.status}` };
      }
      const text = await resp.text();
      type JsonRpcMessage = { result?: { content?: { text?: string }[] }; error?: { code: number; message: string } };
      let message: JsonRpcMessage | null = null;
      if ((resp.headers.get("content-type") || "").includes("text/event-stream")) {
        const payloads = parseSsePayloads(text) as JsonRpcMessage[];
        message = payloads.find((p) => p && (p.result || p.error)) || null;
      } else {
        try { message = JSON.parse(text) as typeof message; } catch { message = null; }
      }
      if (!message) return { ok: false, errorCode: "UPSTREAM_PROTOCOL_ERROR" };
      if (message.error) return { ok: false, errorCode: `UPSTREAM_RPC_${message.error.code}` };
      const content = message.result?.content;
      let body = "";
      if (Array.isArray(content)) for (const c of content) if (typeof c?.text === "string") body += c.text;
      if (!body) return { ok: false, errorCode: "UPSTREAM_EMPTY" };
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(body) as Record<string, unknown>; } catch { return { ok: false, errorCode: "UPSTREAM_BAD_JSON" }; }
      if (parsed.success === false || (parsed.code !== undefined && Number(parsed.code) !== 1)) {
        return { ok: false, errorCode: `LINGXING_CODE_${str(parsed.code) || "UNKNOWN"}` };
      }
      const data = pickData(parsed);
      if (!data) return { ok: false, errorCode: "UPSTREAM_NO_DATA" };
      return { ok: true, data };
    } catch {
      if (attempt === 0) continue;
      return { ok: false, errorCode: "UPSTREAM_TIMEOUT" };
    }
  }
  return { ok: false, errorCode: "UPSTREAM_TIMEOUT" };
}

function failure<T>(section: string, errorCode: string): LiveResult<T> {
  return { ok: false, data: null, error: { section, code: errorCode, message: errorMessage(errorCode) } };
}

async function callRead<T>(section: string, env: Env, toolId: string, params: Record<string, unknown>, map: (data: Record<string, unknown>) => T | null): Promise<LiveResult<T>> {
  const r = await callLingxing(env, toolId, params);
  if (!r.ok || !r.data) return failure<T>(section, r.errorCode || "UPSTREAM_NO_DATA");
  try {
    const out = map(r.data);
    if (out === null) return failure<T>(section, "FIELD_INCOMPLETE");
    return { ok: true, data: out };
  } catch {
    return failure<T>(section, "FIELD_INCOMPLETE");
  }
}

/* ------------------------------ 单工具归一化 ------------------------------ */

export interface LiveListing {
  asin: string; store_id: string; sku: string; msku: string; title: string; local_name: string;
  price: number | null; listing_price: number | null; regular_price: number | null; list_price: number | null;
  currency: string; fba_fee: number | null; referral_fee: number | null; landed_price: number | null;
  rating: number | null; reviews: number | null; sales_7: number | null; sales_14: number | null; sales_30: number | null;
  available_qty: number | null; inbound_qty: number | null; reserved_qty: number | null;
  small_rank: { category: string; rank: number }[]; cate_rank: number | null; status: string;
  fetched_at: string;
}

export async function fetchListing(env: Env, storeId: string, asin: string, msku?: string): Promise<LiveResult<LiveListing>> {
  return await callRead("listing", env, "erp_listing", {
    sids: storeId, search_field: "asin", search_value: [asin], offset: 0, length: 10, pvi_ids: ""
  }, (data) => {
    const list = rowsOf(data);
    if (!usablePage(data, list.length, 10)) return null;
    const row = selectLiveRow(list, asin, { kind: "listing", storeId, msku });
    if (!row) return null;
    const small = rankList(row.small_rank);
    return {
      asin: str(row.asin), store_id: str(row.store_id), sku: str(row.sku || row.local_sku), msku: str(row.msku),
      title: str(row.item_name), local_name: str(row.local_name),
      price: num(row.price), listing_price: num(row.listing_price), regular_price: num(row.regular_price), list_price: num(row.list_price),
      currency: str(row.listing_price_currency_code || row.currency_symbol),
      fba_fee: num(row.fba_fee), referral_fee: num(row.referral_fee), landed_price: num(row.landed_price),
      rating: num(row.stars), reviews: num(row.reviews_num),
      sales_7: num(row.seven_volume), sales_14: num(row.fourteen_volume), sales_30: num(row.thirty_volume),
      available_qty: num(row.afn_fulfillable_quantity), inbound_qty: num(row.afn_inbound_working_quantity), reserved_qty: num(row.afn_reserved_quantity),
      small_rank: small, cate_rank: num(row.rank), status: str(row.status_text), fetched_at: new Date().toISOString()
    };
  });
}

export interface LivePerformance {
  sessions: number | null; sessions_total: number | null; page_views: number | null; page_views_total: number | null;
  buy_box_percentage: number | null; unit_session_percentage: number | null;
  amount: number | null; units: number | null; ad_sales: number | null; ad_spend: number | null;
  ad_clicks: number | null; ad_impressions: number | null; acos: number | null; tacos: number | null;
  gross_profit: number | null; gross_margin: number | null; small_rank: { category: string; rank: number }[];
  cate_rank: number | null; available_qty: number | null; fetched_at: string;
}

export async function fetchPerformance(env: Env, storeId: string, asin: string, mid: number | null, days = 30, currency = "USD"): Promise<LiveResult<LivePerformance>> {
  const params: Record<string, unknown> = {
    offset: 0, length: 2, start_date: today(-days), end_date: today(0),
    sids: storeId, mids: mid ? String(mid) : "", search_field: "asin", search_value: [asin],
    summary_field: "asin", turn_on_summary: 1, currency_code: currency
  };
  return await callRead("performance", env, "query_product_performance_asin_lists", params, (data) => {
    const list = rowsOf(data);
    if (!usablePage(data, list.length, 2)) return null;
    const row = selectLiveRow(list, asin, { kind: "performance", storeId });
    if (!row) return null;
    const ads = num(row.ad_sales_amount) ?? completeSum(num(row.ads_sp_sales), num(row.ads_sd_sales));
    const spend = num(row.spend) ?? completeSum(num(row.ads_sp_cost), num(row.ads_sd_cost), num(row.shared_ads_sb_cost), num(row.shared_ads_sbv_cost));
    const small = rankList(row.small_cate_rank);
    return {
      sessions: num(row.sessions), sessions_total: num(row.sessions_total), page_views: num(row.page_views), page_views_total: num(row.page_views_total),
      buy_box_percentage: num(row.buy_box_percentage), unit_session_percentage: num(row.unit_session_percentage),
      amount: num(row.amount), units: num(row.volume), ad_sales: ads, ad_spend: spend,
      ad_clicks: num(row.clicks), ad_impressions: num(row.ad_impressions_sp), acos: num(row.acos), tacos: num(row.tacos),
      gross_profit: num(row.gross_profit), gross_margin: num(row.gross_margin),
      small_rank: small, cate_rank: num(row.cate_rank), available_qty: num((row.available_inventory as Record<string, unknown> | undefined)?.available_inventory),
      fetched_at: new Date().toISOString()
    };
  });
}

export interface LiveProfit {
  gross_profit: number | null; gross_margin: number | null; net_gross_margin: number | null;
  amount: number | null; volume: number | null; unit_profit: number | null;
  purchase_costs: number | null; logistics_costs: number | null; fulfillment_fee: number | null;
  selling_fee: number | null; ad_spend: number | null; total_costs: number | null;
  currency: string; basis: string; fetched_at: string;
}

export async function fetchProfit(env: Env, storeId: string, asin: string, days = 90, currency = "USD"): Promise<LiveResult<LiveProfit>> {
  const params: Record<string, unknown> = {
    start_date: today(-days), end_date: today(0), currency_type: currency,
    summary_field: "asin", turn_on_summary: "1", sort_type: "desc", length: "5", offset: "0",
    source_service: "mcp", external_service_mark: 1, search_field: "asin", search_value: [asin]
  };
  return await callRead("profit", env, "query_order_profit_list", params, (data) => {
    const list = rowsOf(data);
    if (!usablePage(data, list.length, 5)) return null;
    const row = selectLiveRow(list, asin, { kind: "profit", storeId });
    const src = (row?.total_sum as Record<string, unknown> | undefined) || row;
    if (!src) return null;
    const volume = num(src.volume);
    const gross = num(src.gross_profit);
    const ads = completeSum(num(src.ads_sp_cost), num(src.ads_sd_cost), num(src.ads_sb_cost), num(src.ads_sbv_cost));
    return {
      gross_profit: gross, gross_margin: num(src.gross_margin), net_gross_margin: num(src.net_gross_margin),
      amount: num(src.amount), volume, unit_profit: gross !== null && volume ? Math.round((gross / volume) * 100) / 100 : null,
      purchase_costs: num(src.purchase_costs), logistics_costs: num(src.logistics_costs), fulfillment_fee: num(src.fulfillment_fee),
      selling_fee: num(src.selling_fee), ad_spend: ads, total_costs: num(src.total_costs),
      currency: str(src.currency_code) || currency, basis: `领星订单利润近${days}天`, fetched_at: new Date().toISOString()
    };
  });
}

export interface LiveAdsCampaign {
  campaign_id: string; name: string; state: string; budget: number | null; daily_budget: number | null;
  spend: number | null; sales: number | null; clicks: number | null; impressions: number | null;
  orders: number | null; acos: number | null; roas: number | null; over_budget: unknown;
}
export interface LiveAds {
  profile_id: string; campaigns: LiveAdsCampaign[]; campaign_count: number;
  budget_total: number | null; spend_total: number | null; sales_total: number | null;
  acos: number | null; roas: number | null; over_budget_count: number;
  groups: { ad_group_id: string; campaign_id: string; name: string; state: string; spend: number | null; sales: number | null; clicks: number | null; impressions: number | null; orders: number | null; acos: number | null; roas: number | null }[];
  group_count: number; scope: "store"; asin_filter_supported: false; note: string; fetched_at: string;
}

export async function fetchAds(env: Env, storeId: string, _asin: string, days = 30, _sku?: string): Promise<LiveResult<LiveAds>> {
  const shops = await callLingxing(env, "ad_auth_shops", {});
  if (!shops.ok || !shops.data) return failure("ads", shops.errorCode || "UPSTREAM_NO_DATA");
  const shopList = asList((shops.data as Record<string, unknown>).data).length ? asList((shops.data as Record<string, unknown>).data) : asList((shops.data as Record<string, unknown>).list);
  const matches = shopList.filter(x => str(x.sid) === storeId);
  const shop = matches.length === 1 && str(matches[0].profile_id).trim() ? matches[0] : null;
  if (!shop) return failure("ads", "PROFILE_NOT_FOUND");
  const profileId = str(shop.profile_id);
  const reportDate = `${today(-days)} - ${today(0)}`;
  const camp = await callLingxing(env, "ad_campaign_report", {
    profile_ids: [profileId], report_date: reportDate, page: 1, length: 1000, sort_type: "desc", sort_field: "spends"
  });
  if (!camp.ok || !camp.data) return failure("ads", camp.errorCode || "UPSTREAM_NO_DATA");
  const rows = rowsOf(camp.data);
  const real = rows.filter((x) => str(x.campaign_id));
  if (!usablePage(camp.data, rows.length, 1000) ||
      real.some(x => x.profile_id !== undefined && str(x.profile_id) !== profileId)) {
    return failure("ads", "FIELD_INCOMPLETE");
  }
  const campaigns: LiveAdsCampaign[] = real.map((x) => ({
    campaign_id: str(x.campaign_id), name: str(x.name), state: str(x.state),
    budget: num(x.budget), daily_budget: num(x.daily_budget), spend: num(x.spends), sales: num(x.sales),
    clicks: num(x.clicks), impressions: num(x.impressions), orders: num(x.orders), acos: num(x.acos), roas: num(x.roas),
    over_budget: x.over_budget_data ?? null
  }));
  const spend = completeSum(...campaigns.map(x => x.spend));
  const sales = completeSum(...campaigns.map(x => x.sales));
  const budget = completeSum(...campaigns.map(x => x.budget));
  const groupRes = await callLingxing(env, "ad_campaign_group_report", {
    profile_ids: [profileId], report_date: reportDate, page: 1, length: 200, sort_type: "desc", sort_field: "spends"
  });
  const groupRows = groupRes.ok && groupRes.data ? rowsOf(groupRes.data).filter((x) => str(x.ad_group_id)) : [];
  if (groupRows.some(x => x.profile_id !== undefined && str(x.profile_id) !== profileId)) {
    return failure("ads", "FIELD_INCOMPLETE");
  }
  const groups = groupRows.map((x) => ({
    ad_group_id: str(x.ad_group_id), campaign_id: str(x.campaign_id), name: str(x.name), state: str(x.state),
    spend: num(x.spends), sales: num(x.sales), clicks: num(x.clicks), impressions: num(x.impressions),
    orders: num(x.orders), acos: num(x.acos), roas: num(x.roas)
  }));
  return {
    ok: true, data: {
      profile_id: profileId, campaigns, campaign_count: campaigns.length,
      budget_total: budget, spend_total: spend, sales_total: sales,
      acos: sales && spend !== null ? Math.round((spend / sales) * 10000) / 10000 : null,
      roas: spend && sales !== null ? Math.round((sales / spend) * 100) / 100 : null,
      over_budget_count: campaigns.filter((x) => x.over_budget).length,
      groups, group_count: groups.length, scope: "store", asin_filter_supported: false,
      note: "领星广告活动/广告组报表当前只能按店铺读取，asin/sku 过滤参数未生效，不能声称已按 ASIN 隔离。",
      fetched_at: new Date().toISOString()
    }
  };
}

export interface LiveCompetitor {
  asin: string; buybox_price: number | null; currency: string; init_buybox_price: number | null;
  price: number | null; rating: number | null; reviews: number | null;
  fba_seller_num: number | null; fbm_seller_num: number | null;
  small_ranks: { category: string; rank: number }[]; big_rank: number | null;
  trend: { date: string; buybox_price: number | null }[]; last_updated: string; fetched_at: string;
}

export async function fetchCompetitor(env: Env, asin: string): Promise<LiveResult<LiveCompetitor>> {
  return await callRead("buybox", env, "query_erp_competitive_monitor", {
    offset: 0, length: 3, search_field: "asin", search_value: asin
  }, (data) => {
    const list = rowsOf(data);
    if (!usablePage(data, list.length, 3)) return null;
    const row = selectLiveRow(list, asin, { kind: "competitor" });
    if (!row) return null;
    return {
      asin: str(row.asin), buybox_price: num(row.buybox_price), currency: str(row.buybox_currency),
      init_buybox_price: num(row.init_buybox_price), price: num(row.price), rating: num(row.rating), reviews: num(row.review_num),
      fba_seller_num: num(row.fba_seller_num), fbm_seller_num: num(row.fbm_seller_num),
      small_ranks: asList(row.small_ranks).map((x) => ({ category: str(x.small_category_text), rank: num(x.small_rank) ?? 0 })).filter((x) => x.category),
      big_rank: num(row.big_category_rank),
      trend: asList(row.trend_data).slice(-14).map((x) => ({ date: str(x.record_date), buybox_price: num(x.buybox_price) })),
      last_updated: str(row.last_updated), fetched_at: new Date().toISOString()
    };
  });
}

export interface LiveShipment {
  shipment_id: string; name: string; status: string; closed: boolean; created_at: string;
  destination: string; expected_start: string; expected_end: string;
  items: { asin: string; sku: string; shipped: number | null; received: number | null }[];
  tracking: string[]; last_update: string; fetched_at: string;
}

export async function fetchShipments(env: Env, storeId: string, mid: number | null, asin: string): Promise<LiveResult<LiveShipment[]>> {
  return await callRead("shipment", env, "get_fba_shipment_list", {
    search_field_time: "create_date", is_sta: "", is_closed: "", application_diff: "", received_diff: "",
    application_received_diff: "", is_relate_packing_task_sn: "", has_shipto_address: "", is_shipto_diff: "",
    is_add_tracking: "", is_update_shipment_tracking_no: "", search_field: "asin", sids: storeId,
    mids: mid ? String(mid) : "", "shipment_status[]": "", is_relate_shipment: "", is_uploaded_box: "",
    start_date: today(-120), end_date: today(0), "seniorSearchList[]": "", offset: "0", length: "20",
    sort_field: "create_date", sort_type: "desc"
  }, (data) => {
    const rows = rowsOf(data);
    const out: LiveShipment[] = [];
    for (const row of rows) {
      const items = asList(row.item_list).filter((x) => str(x.asin) === asin).map((x) => ({
        asin: str(x.asin), sku: str(x.sku || x.msku), shipped: num(x.quantity_shipped), received: num(x.quantity_received)
      }));
      if (!items.length) continue;
      const tracking = asList(row.tracking_number_list).map((x) => str(x.tracking_number || x.tracking_no || x.number)).filter(Boolean);
      out.push({
        shipment_id: str(row.shipment_id || row.shipment_sn), name: str(row.shipment_name), status: str(row.shipment_status),
        closed: Number(row.is_closed) === 1, created_at: str(row.gmt_create), destination: str(row.destination_fulfillment_center_id),
        expected_start: str(row.sta_delivery_start_date), expected_end: str(row.sta_delivery_end_date),
        items, tracking, last_update: str(row.gmt_modified), fetched_at: new Date().toISOString()
      });
    }
    return out;
  });
}

export interface LiveKeywordRanking {
  asin: string; tracked: boolean; keyword_count: number | null; country: string; fetched_at: string;
}

export async function fetchKeywordRanking(env: Env, asin: string): Promise<LiveResult<LiveKeywordRanking>> {
  return await callRead("promotion_words", env, "query_erp_keyword_ranking_asin", {
    search_value: asin, offset: 0, length: 5
  }, (data) => {
    const rows = rowsOf(data);
    if (!usablePage(data, rows.length, 5)) return null;
    const row = selectLiveRow(rows, asin, { kind: "competitor" });
    if (!row && rows.length) return null;
    if (!row) return { asin, tracked: false, keyword_count: 0, country: "", fetched_at: new Date().toISOString() };
    return { asin, tracked: true, keyword_count: num(row.kw_num), country: str(row.country), fetched_at: new Date().toISOString() };
  });
}

export interface LiveInventoryAge {
  available: boolean; buckets: { label: string; quantity: number | null; amount: number | null }[]; fetched_at: string;
}

export async function fetchInventoryAge(env: Env, storeId: string, mid: number | null, asin: string): Promise<LiveResult<LiveInventoryAge>> {
  return await callRead("inventory_age", env, "business_dashboard_stock_age", {
    sids: [Number(storeId)], mids: mid ? [mid] : [], searchField: "asin", searchValue: [asin], currencyCode: ""
  }, (data) => {
    const raw = data.data ?? data;
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => /day|age|qty|quantity|amount/i.test(k));
    if (!keys.length) return null;
    const buckets = keys.slice(0, 12).map((k) => {
      const v = obj[k];
      if (typeof v === "number") return { label: k, quantity: v, amount: null };
      if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        return { label: k, quantity: num(o.quantity) ?? num(o.qty), amount: num(o.amount) };
      }
      return { label: k, quantity: num(v), amount: null };
    });
    return { available: true, buckets, fetched_at: new Date().toISOString() };
  });
}

/* ------------------------------ 组合读取 ------------------------------ */

export interface LiveProductSnapshot {
  product_id: string; store_id: string; asin: string; fetched_at: string; source: "lingxing-mcp";
  listing: LiveListing | null; performance: LivePerformance | null; profit: LiveProfit | null;
  ads: LiveAds | null; competitor: LiveCompetitor | null; shipments: LiveShipment[] | null;
  inventory_age: LiveInventoryAge | null; keyword: LiveKeywordRanking | null;
  errors: LiveError[]; completeness: "complete" | "partial" | "insufficient";
}

export async function fetchLiveProduct(env: Env, input: { productId: string; storeId: string; asin: string; msku?: string; mid?: number | null; currency?: string; include?: string[] }): Promise<LiveProductSnapshot> {
  const include = new Set(input.include || ["listing", "performance", "profit", "ads", "competitor", "shipments", "keyword"]);
  const errors: LiveError[] = [];
  const listingRes = await fetchListing(env, input.storeId, input.asin, input.msku);
  let listing: LiveListing | null = null;
  if (listingRes.ok && listingRes.data) listing = listingRes.data;
  else if (listingRes.error) errors.push(listingRes.error);
  const mid = input.mid ?? null;
  const currency = input.currency || listing?.currency || "USD";
  const tasks: Promise<unknown>[] = [];
  let performance: LivePerformance | null = null, profit: LiveProfit | null = null, ads: LiveAds | null = null;
  let competitor: LiveCompetitor | null = null, shipments: LiveShipment[] | null = null, age: LiveInventoryAge | null = null, keyword: LiveKeywordRanking | null = null;
  const run = async <T>(p: Promise<LiveResult<T>>, set: (v: T | null) => void) => {
    const r = await p;
    if (r.ok) set(r.data); else if (r.error) errors.push(r.error);
  };
  if (include.has("performance")) tasks.push(run(fetchPerformance(env, input.storeId, input.asin, mid, 30, currency), (v) => { performance = v; }));
  if (include.has("profit")) tasks.push(run(fetchProfit(env, input.storeId, input.asin, 90, currency), (v) => { profit = v; }));
  if (include.has("ads")) tasks.push(run(fetchAds(env, input.storeId, input.asin, 30, listing?.sku || listing?.msku), (v) => { ads = v; }));
  if (include.has("competitor")) tasks.push(run(fetchCompetitor(env, input.asin), (v) => { competitor = v; }));
  if (include.has("shipments")) tasks.push(run(fetchShipments(env, input.storeId, mid, input.asin), (v) => { shipments = v; }));
  if (include.has("inventory_age")) tasks.push(run(fetchInventoryAge(env, input.storeId, mid, input.asin), (v) => { age = v; }));
  if (include.has("keyword")) tasks.push(run(fetchKeywordRanking(env, input.asin), (v) => { keyword = v; }));
  await Promise.all(tasks);
  const sections = [listing, performance, profit, ads, competitor, shipments, age, keyword].filter((x) => x !== null).length;
  include.add("listing");
  const completeness = sections === include.size && errors.length === 0 ? "complete" : sections ? "partial" : "insufficient";
  return {
    product_id: input.productId, store_id: input.storeId, asin: input.asin, fetched_at: new Date().toISOString(), source: "lingxing-mcp",
    listing, performance, profit, ads, competitor, shipments, inventory_age: age, keyword,
    errors, completeness
  };
}
export interface LiveSearchTerm {
  query: string; targeting: string; match_type: string; impressions: number | null; clicks: number | null;
  spend: number | null; orders: number | null; sales: number | null; acos: number | null; roas: number | null; searchrank: number | null;
}

export async function fetchSearchTerms(env: Env, storeId: string, parentAsin: string, days = 30): Promise<LiveResult<{ total: number; terms: LiveSearchTerm[]; scope: string }>> {
  const shops = await callLingxing(env, "ad_auth_shops", {});
  if (!shops.ok || !shops.data) return failure("search_term", shops.errorCode || "UPSTREAM_NO_DATA");
  const shopList = asList((shops.data as Record<string, unknown>).data).length ? asList((shops.data as Record<string, unknown>).data) : asList((shops.data as Record<string, unknown>).list);
  const matches = shopList.filter(x => str(x.sid) === storeId);
  const shop = matches.length === 1 && str(matches[0].profile_id).trim() ? matches[0] : null;
  if (!shop) return failure("search_term", "PROFILE_NOT_FOUND");
  return await callRead("search_term", env, "ad_campaign_search_term_report", {
    profile_ids: [str(shop.profile_id)], report_date: `${today(-days)} - ${today(0)}`,
    page: 1, length: 50, sort_type: "desc", sort_field: "spends", parent_asin: [parentAsin]
  }, (data) => {
    const rows = rowsOf(data);
    const terms = rows.filter((x) => str(x.query)).map((x) => ({
      query: str(x.query), targeting: str(x.targeting_text), match_type: str(x.match_type || x.exp_type),
      impressions: num(x.impressions), clicks: num(x.clicks), spend: num(x.spends), orders: num(x.orders),
      sales: num(x.sales), acos: num(x.acos), roas: num(x.roas), searchrank: num(x.searchrank)
    }));
    return { total: num(data.recordsFiltered) ?? terms.length, terms, scope: `父ASIN ${parentAsin} 的搜索词报告（近${days}天）` };
  });
}
