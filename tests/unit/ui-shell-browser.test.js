import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, extname } from "node:path";
import { chromium } from "playwright-core";

const root = resolve(process.cwd());
const publicDir = resolve(root, "public");
const shotDir = resolve(root, "test-results/ui-screenshots");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
const RUN = process.env.CHROME_BIN || process.env.GITHUB_ACTIONS || existsSync("/usr/local/bin/chromium") || existsSync("/usr/bin/google-chrome");
const chromePath = () => {
  for (const p of [process.env.CHROME_BIN, "/usr/local/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(Boolean)) if (existsSync(p)) return p;
  try { const p = chromium.executablePath(); if (p && existsSync(p)) return p; } catch {}
  return undefined;
};

const stores = [
  { store_id: "store_a", store_name: "测试店铺A", marketplace_id: "US", country_code: "US", product_count: 3, sync_status: "done", last_synced_at: "2026-12-15T10:00:00Z" },
  { store_id: "store_b", store_name: "测试店铺B", marketplace_id: "UK", country_code: "GB", product_count: 1, sync_status: "done", last_synced_at: "2026-12-15T11:00:00Z" }
];
const tags = [{ id: "t1", name: "主推", color: "#2563eb" }];
const itemsA = [
  { id: "p1", store_id: "store_a", integration_key: "lingxing", node_type: "parent", asin: "B001", parent_asin: null, sku: "SKU-P1", fnsku: null, display_name: "测试父体", child_count: 1, tags },
  { id: "p2", store_id: "store_a", integration_key: "lingxing", node_type: "standalone", asin: "B002", parent_asin: "B002", sku: "SKU-P2", fnsku: "FNKU2", display_name: "测试独立款", child_count: 0, tags },
  { id: "p3", store_id: "store_a", integration_key: "lingxing", node_type: "pending", asin: "B003", parent_asin: null, sku: "SKU-P3", fnsku: null, display_name: null, child_count: 0, tags: [] }
];
const itemsB = [{ id: "p4", store_id: "store_b", integration_key: "lingxing", node_type: "standalone", asin: "B004", parent_asin: "B004", sku: "SKU-P4", fnsku: null, display_name: "店铺B产品", child_count: 0, tags: [] }];
const childC1 = { id: "c1", store_id: "store_a", integration_key: "lingxing", parent_id: "p1", node_type: "child", asin: "B001", parent_asin: "B001", sku: "SKU-C1", fnsku: "FNKU1", display_name: "测试子体", child_count: 0, tags: [] };
function product(id) {
  const all = [...itemsA, ...itemsB, childC1];
  const p = all.find((x) => x.id === id);
  if (!p) return null;
  return { ...p, is_active: 1, record_key: p.id, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-15T00:00:00Z" };
}
function detail(id) {
  const p = product(id);
  if (!p) return null;
  return {
    product: p, parent: p.parent_id ? product(p.parent_id) : null, children: [], tags,
    snapshot: { business_date: "2026-12-15", available_qty: 120, reserved_qty: 5, inbound_qty: 30, sales_7: 30, sales_14: 60, sales_30: 130, rating: 4.4, reviews: 88, latest_price: 29.99, latest_currency: "USD", price_date: "2026-12-15", observed_at: "2026-12-15T02:00:00Z" },
    forecast: { available_qty: 120, avg_daily_sales: 4.5, days_left: 26.6, period_days: 14, expected_date: "2027-01-11", basis: "14天日均", scope: "single" },
    price_plans: [{ id: "pp1", name: "元旦价格计划", price_type: "deal", price: 27.99, currency: "USD", start_date: "2026-12-20", end_date: "2026-12-31", status: "draft" }],
    logs: [{ id: "l1", op_at: "2026-12-15T03:00:00Z", title: "调整广告预算", op_type: "ads", description: "测试日志" }],
    competitors: [{ id: "cp1", asin: "B999", note_name: "竞品X", marketplace: "US" }],
    children_inventory: []
  };
}
const today = "2026-12-16T02:00:00Z";
function apiResult(path, method) {
  const u = new URL(path, "http://localhost");
  const p = u.pathname;
  if (p === "/api/session") return { success: true, authenticated: true, user: { username: "test" }, csrf_token: "test-csrf", session_id: "test", expires_at: "2030-01-01T00:00:00Z" };
  if (p === "/api/overview") return { success: true, app: { version: "test", env: "test" }, counts: { connected: 1, integrations_total: 1, abnormal: 0 }, last_checks: [], recent_logs: [], runtime: { worker: { status: "running", name: "test" }, d1: { status: "ok", database: "test" }, storage: {} }, deployment: {} };
  if (p === "/api/products/overview") return { success: true, stores, tags, stats: { parents: 1, children: 1, standalone: 2, pending: 1 }, integration: { key: "lingxing", name: "领星 MCP", source_tool: "erp_listing" } };
  if (p === "/api/products") {
    const sid = u.searchParams.get("store_id");
    const q = (u.searchParams.get("q") || "").toUpperCase();
    let list = sid === "store_b" ? itemsB : itemsA;
    if (q) list = list.filter((x) => [x.asin, x.sku, x.display_name || "", x.fnsku || ""].some((v) => String(v).toUpperCase().includes(q)));
    return { success: true, items: list, total: list.length };
  }
  if (/^\/api\/products\/[^/]+\/children$/.test(p)) return { success: true, items: [childC1], total: 1 };
  if (/^\/api\/operations\/product\/[^/]+$/.test(p)) {
    const id = decodeURIComponent(p.split("/").pop());
    const d = detail(id);
    return d ? { success: true, detail: d } : { success: false, message: "产品不存在" };
  }
  if (p === "/api/operations/overview") return { success: true, stores, tags, log_types: [{ id: "other", name: "其他" }] };
  if (p === "/api/operations/product-options") return { success: true, items: [...itemsA, ...itemsB, childC1] };
  if (p === "/api/operations/calendar") return { success: true, items: [] };
  if (p.startsWith("/api/operations/logs")) return { success: true, items: detail("p1").logs };
  if (p === "/api/operations/competitors") return { success: true, items: detail("p1").competitors };
  if (p === "/api/operations/inventory/p1") return { success: true, forecast: detail("p1").forecast };
  if (p === "/api/operations/inventory/p1/history") return { success: true, items: [] };
  if (p === "/api/intel/overview") return { success: true, business_day: "2026-12-16", timezone: "Asia/Shanghai", tasks: 2, inspections: 1, findings_today: 1, plans_open: 1, knowledge_published: 0 };
  if (p === "/api/intel/tasks") return { success: true, tasks: [
    { id: "t1", name: "今日巡检任务", task_type: "inspection", status: "pending", next_run_at: "2026-12-16T10:00:00+08:00" },
    { id: "t2", name: "已完成任务", task_type: "sync_product", status: "completed", next_run_at: "2026-12-10T10:00:00+08:00" }
  ] };
  if (p === "/api/intel/task-runs") return { success: true, runs: [
    { id: "r1", task_name: "今日巡检任务", status: "completed", started_at: today, finished_at: today, source: "manual" },
    { id: "r2", task_name: "同步任务", status: "running", started_at: today, source: "schedule" }
  ] };
  if (p === "/api/intel/findings") return { success: true, findings: [{ id: "f1", result: "warning", checked_at: today }] };
  if (p === "/api/intel/plans") return { success: true, plans: [{ id: "plan1", title: "测试运营计划", status: "draft", product_id: "p1", updated_at: today }] };
  if (p === "/api/intel/inspections") return { success: true, items: [{ id: "insp1", key: "ins_inventory", name: "库存巡检", category: "inventory", data_source: "AI-1", status: "active", risk_level: "medium", enabled: true }] };
  if (p === "/api/intel/sources") return { success: true, items: [{ name: "领星 MCP", tool_name: "erp_listing", return_fields: "asin,sku", update_frequency: "实时", pagination: true, rate_limit: "限流", status: "connected", notes: "测试能力" }] };
  if (p === "/api/workflows") return { success: true, total_definitions: 2, total_runs: 7, engine_ready: true, message: "工作流定义已接入（仅入口登记）" };
  if (p === "/api/intel/knowledge") {
    const st = u.searchParams.get("status") || "";
    const all = [
      { id: "k1", title: "已发布知识", category: "sop", scope_site: "US", status: "published", version: 2, updated_at: today, published_at: today, summary: "正式发布文档" },
      { id: "k2", title: "草稿知识", category: "price", scope_site: "UK", status: "draft", version: 1, updated_at: today, summary: "草稿文档" },
      { id: "k3", title: "待审核知识", category: "activity", scope_site: "US", status: "pending", version: 1, updated_at: today, summary: "待审核文档" }
    ];
    return { success: true, documents: st ? all.filter((x) => x.status === st) : all };
  }
  if (p === "/api/intel/knowledge/rules") return { success: true, rules: [{ id: "rule1", name: "测试规则", rule_type: "price", site: "US", activity_type: "黑五", priority: 100, effective_from: "2026-01-01", effective_to: "" }] };
  if (p === "/api/intel/knowledge/conflicts") return { success: true, conflicts: [] };
  if (/^\/api\/intel\/knowledge\/[^/]+$/.test(p)) return { success: true, document: { id: "k1", title: "已发布知识", status: "published", version: 2, versions: [{ version: 2, status: "published", change_note: "修订", created_at: today }, { version: 1, status: "draft", change_note: "创建", created_at: today }] } };
  if (p === "/api/intel/assistant/sessions") return { success: true, sessions: [] };
  if (p === "/api/models/status") return { success: true, rule_assistant: { state: "ok" }, builtin_model: { state: "model" } };
  if (p === "/api/models/meta") return { success: true, providers: [{ id: "openai", label: "OpenAI", protocol: "openai-chat", base_url: "https://api.openai.com/v1" }] };
  if (p === "/api/models/configs") return { success: true, configs: [{ id: "cfg1", name: "测试模型连接", provider: "openai", provider_label: "OpenAI", protocol: "openai-chat", model: "gpt-4o-mini", status: "connected", enabled: true, is_default: true, timeout_ms: 20000, max_output_tokens: 1024, daily_budget: 5, monthly_budget: 100, max_requests_per_day: 500, max_concurrency: 2, currency: "USD", has_key: true, api_key_mask: "sk-...abcd" }] };
  if (p === "/api/models/usage") return { success: true, days: 30, summary: { requests: 3, succeeded: 2, failed: 1, prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, estimated_cost: 0.012, unknown_cost_requests: 1 }, recent: [{ id: "u1", config_id: "cfg1", provider: "openai", protocol: "openai-chat", model: "gpt-4o-mini", source: "chat", status: "success", prompt_tokens: 60, completion_tokens: 20, total_tokens: 80, duration_ms: 1200, cost_status: "estimated", cost_amount: 0.012, currency: "USD", created_at: today }] };
  if (p === "/api/models/identity/audit") return { success: true, mapped: [{ integration_key: "lingxing", store_id: "store_a", entity_ids: ["ent_a"] }, { integration_key: "lingxing", store_id: "store_b", entity_ids: ["ent_b"] }], unmapped: [] };
  if (p === "/api/ai/overview") return { success: true, recent_logs: [], gateway: {}, platforms: [] };
  if (p === "/api/ai/accounts") return { success: true, accounts: [] };
  if (p === "/api/ai/tools") return { success: true, tools: [] };
  if (p === "/api/ai/connect-info") return { success: true };
  if (p === "/api/integrations") return { success: true, integrations: [{ key: "lingxing-mcp", name: "领星 MCP", adapter: "mcp", adapter_label: "MCP", status: "connected", status_label: "已连接", enabled: true, active_credential: { mask: "sk-...abcd" }, last_checked_at: today }] };
  if (p === "/api/logs") return { success: true, logs: [{ id: "l1", category: "check", action: "integration_mcp_connect", target: "lingxing-mcp", detail: { message: "握手成功" }, created_at: today }] };
  if (p === "/api/settings") return { success: true, settings: {}, app: { name: "AI-1", version: "test", env: "test" }, security: { session_ttl_hours: 12, session_max_lifetime_hours: 168, credential_encryption: "AES-256-GCM", pbkdf2_iterations: 100000, password_min_length: 12 }, sessions: [] };
  return { success: true };
}

let server;
let browser;

beforeAll(async () => {
  mkdirSync(shotDir, { recursive: true });
  server = createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    let path = decodeURIComponent(u.pathname);
    const map = { "/": "/index.html", "/products": "/products.html", "/product": "/product.html", "/calendar": "/calendar.html", "/intel": "/intel.html", "/ai": "/ai.html", "/model-config": "/model-config.html" };
    path = map[path] || path;
    const file = resolve(publicDir, "." + path);
    if (!file.startsWith(publicDir) || !existsSync(file)) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", ok); });
  const executablePath = chromePath();
  browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
}, 60000);

afterAll(async () => {
  await browser?.close();
  if (server?.listening) server.close();
});

const base = () => "http://127.0.0.1:" + server.address().port;
const pages = [
  ["01", "/#/overview"], ["02", "/products"], ["03", "/calendar"], ["04", "/products?view=competitors"],
  ["05", "/products?view=ads"], ["06", "/products?view=profit"], ["07", "/products?view=inventory"], ["08", "/products?view=logs"],
  ["09", "/intel#tasks"], ["10", "/intel#knowledge"], ["11", "/intel#assistant"], ["12", "/#/integrations"]
];

async function newMockPage(viewport, opts = {}) {
  const context = await browser.newContext({ viewport });
  await context.route("**/api/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    let body = apiResult(u.pathname + u.search, req.method());
    if (u.pathname === "/api/models/identity/audit" && opts.audit) body = { success: true, ...opts.audit };
    await route.fulfill({ status: body.success === false ? 404 : 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  if (opts.store) await context.addInitScript((s) => { try { localStorage.setItem("ai1.scope", JSON.stringify({ store_id: s })); } catch {} }, opts.store);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  return { context, page, errors };
}

describe.skipIf(!RUN)("P08-UI-001 十二页真实浏览器验收（隔离 mock 测试数据）", () => {
  it("十二页在 6 种视口下共用同一外壳、导航唯一且无横向溢出", async () => {
    const viewports = [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 360, height: 800 }];
    for (const [id, path] of pages) {
      for (const vp of viewports) {
        const { context, page, errors } = await newMockPage(vp);
        try {
          await page.goto(base() + path, { waitUntil: "domcontentloaded" });
          try {
            await page.locator("#ps-app").waitFor({ state: "attached", timeout: 10000 });
          } catch (e) {
            throw new Error(`page ${id} ${vp.width}x${vp.height} url=${page.url()} errors=${JSON.stringify(errors)}: ${e.message}`);
          }
          await page.waitForTimeout(250);
          expect(await page.locator(".ps-nav-item[data-page-id]").count(), `${id} nav count`).toBe(12);
          expect(await page.locator(".ps-nav-item[data-page-id].active").count(), `${id} active`).toBe(1);
          expect(await page.locator(".ps-nav-item[data-page-id].active").getAttribute("data-page-id")).toBe(id);
          expect(await page.locator("#ps-context").count()).toBe(1);
          expect(await page.locator("#ps-page-title").textContent()).toBeTruthy();
          expect(await page.locator(".workspace-nav").count()).toBe(0);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(overflow, `${id} ${vp.width}x${vp.height} overflow=${overflow}`).toBeLessThanOrEqual(2);
          expect(errors, `${id} ${vp.width}x${vp.height}`).toEqual([]);
          if ((vp.width === 1440 || vp.width === 390) && (id !== "12" || path === "/#/integrations")) {
            await page.screenshot({ path: resolve(shotDir, `page-${id}-${vp.width}.png`) });
          }
        } finally { await context.close(); }
      }
    }
  }, 180000);

  it("02–08 共用产品目录并保持/校验同一商品上下文，切店清除旧上下文", async () => {
    const { context, page, errors } = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      await page.goto(base() + "/products", { waitUntil: "domcontentloaded" });
      await page.locator(".ps-cat-item[data-product-id='p1']").waitFor({ timeout: 10000 });
      expect(await page.locator(".ps-cat-item").count()).toBe(3);
      await page.locator(".ps-cat-item[data-product-id='p1'] .ps-cat-exp").click();
      await page.locator(".ps-cat-item[data-product-id='c1']").waitFor({ timeout: 5000 });
      await page.locator(".ps-cat-item[data-product-id='p1']").click();
      await page.waitForFunction(() => window.AI1PageShell.getProduct()?.product_id === "p1");
      expect(await page.locator("#ps-product-id").textContent()).toContain("p1");
      expect(await page.locator("#ps-page-workspace").textContent()).toContain("测试父体");
      for (const id of ["03", "04", "05", "06", "07", "08", "02"]) {
        await page.locator(`.ps-nav-item[data-page-id='${id}']`).click();
        await page.waitForLoadState("domcontentloaded");
        await page.waitForFunction(() => window.AI1PageShell && window.AI1PageShell.getProduct()?.product_id === "p1", { timeout: 8000 });
        await page.waitForFunction(() => document.querySelector("#ps-product-id")?.textContent.includes("p1"), { timeout: 8000 });
        const currentId = await page.evaluate(() => window.AI1PageShell.getProduct().product_id);
        expect(currentId, "page " + id + " keeps product context").toBe("p1");
      }
      await page.locator("#ps-store-select").selectOption("store_b");
      await page.waitForFunction(() => window.AI1PageShell.getProduct() === null && window.AI1PageShell.getScope()?.ok, { timeout: 8000 });
      await page.locator(".ps-cat-item[data-product-id='p4']").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-product-id").textContent()).not.toContain("p1");
      expect(await page.locator("#ps-page-workspace").textContent()).not.toContain("测试父体");
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 90000);

  it("统一详情抽屉、404 兼容页和 11/12 页面功能归位", async () => {
    const { context, page, errors } = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      await page.goto(base() + "/product?id=p1&view=profile", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.AI1PageShell?.getProduct()?.product_id === "p1", { timeout: 8000 });
      const trigger = page.locator("#ps-open-product-drawer");
      await trigger.focus();
      await trigger.click();
      await page.locator("#ps-drawer.open").waitFor({ timeout: 3000 });
      expect(await page.locator("#ps-drawer-mask.open").count()).toBe(1);
      expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("ps-drawer-close");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector("#ps-drawer").classList.contains("open"));
      expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("ps-open-product-drawer");

      await page.goto(base() + "/intel#assistant", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator("#ps-subnav > *").count()).toBe(6);
      expect(await page.locator("#model-assistant").count()).toBe(1);
      expect(await page.locator("#model-assistant").textContent()).toContain("内置模型助手");

      await page.goto(base() + "/model-config.html", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-app").waitFor({ state: "attached" });
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(1);
      expect(await page.locator("#ps-subnav").textContent()).toContain("模型配置");
      expect(await page.locator(".mc-wrap").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 60000);

  it("手机端导航可折叠打开并跳转，页面无控制台错误", async () => {
    const { context, page, errors } = await newMockPage({ width: 390, height: 844 });
    try {
      await page.goto(base() + "/#/overview", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-menu-btn").waitFor({ state: "visible" });
      await page.locator("#ps-menu-btn").click();
      expect(await page.evaluate(() => document.body.classList.contains("ps-nav-open"))).toBe(true);
      const visible = await page.locator(".ps-nav-item[data-page-id='04']").isVisible();
      expect(visible).toBe(true);
      await page.locator(".ps-nav-item[data-page-id='04']").click();
      await page.waitForLoadState("domcontentloaded");
      expect(await page.locator(".ps-nav-item[data-page-id='04'].active").count()).toBe(1);
      expect(await page.locator("#ps-catalog-slot .ps-catalog").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 60000);

  it("01 工作台按真实接口口径展示，不把总任务数当今日待执行", async () => {
    const { context, page } = await newMockPage({ width: 1440, height: 900 });
    try {
      await page.goto(base() + "/#/overview", { waitUntil: "domcontentloaded" });
      await page.locator("#p08-ui-001-fixed-areas").waitFor({ timeout: 8000 });
      const text = await page.locator("#p08-ui-001-fixed-areas").textContent();
      expect(text).toContain("今日待执行");
      expect(text).toContain("AI执行中");
      expect(text).toContain("经营异常");
      expect(text).toContain("重点运营产品");
      expect(text).toContain("未接入");
      const statuses = await page.locator("#p08-ui-001-fixed-areas .ps-wp-card .value").evaluateAll((els) => els.map((e) => ({ label: e.previousElementSibling?.textContent, text: e.textContent, status: e.dataset.status })));
      expect(statuses.find((x) => x.label === "今日待执行")?.text).toBe("1");
      expect(statuses.find((x) => x.label === "AI执行中")?.text).toBe("1");
      expect(statuses.find((x) => x.label === "今日已完成")?.text).toBe("1");
      expect(statuses.find((x) => x.label === "经营异常")?.text).toBe("1");
    } finally { await context.close(); }
  }, 60000);
  it("第12页六个二级工作区独立渲染、刷新/前进后退恢复，且不出现旧版业务侧栏", async () => {
    const { context, page, errors } = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      await page.goto(base() + "/#/integrations?section=software", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(1);
      expect(await page.locator("#ps-subnav .ps-subnav-item").count()).toBe(6);
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("软件接入");
      if (await page.locator("#sidebar").count()) expect(await page.locator("#sidebar").isVisible()).toBe(false);
      expect(await page.locator("#nav").isVisible()).toBe(false);
      await page.waitForFunction(() => document.querySelector("#view")?.textContent.includes("领星 MCP"), null, { timeout: 8000 });

      await page.locator("#ps-subnav [data-sub-id='customers']").click();
      await page.locator('[data-page12-section="customers"]').waitFor({ timeout: 8000 });
      let text = await page.locator('[data-page12-section="customers"]').textContent();
      expect(text).toContain("已映射店铺");
      expect(text).toContain("store_a");
      expect(text).toContain("唯一有效映射");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("客户与店铺");
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(1);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator('[data-page12-section="customers"]').waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("客户与店铺");
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(1);

      await page.locator("#ps-subnav [data-sub-id='capabilities']").click();
      await page.locator('[data-page12-section="capabilities"]').waitFor({ timeout: 8000 });
      text = await page.locator('[data-page12-section="capabilities"]').textContent();
      expect(text).toContain("数据能力与映射");
      expect(text).toContain("asin,sku");
      expect(text).toContain("领星 MCP");

      await page.locator("#ps-subnav [data-sub-id='permissions']").click();
      await page.locator('[data-page12-section="permissions"]').waitFor({ timeout: 8000 });
      text = await page.locator('[data-page12-section="permissions"]').textContent();
      expect(text).toContain("接口级权限矩阵（未实现）");
      expect(text).toContain("lingxing-mcp");
      expect(text).toContain("sk-...abcd");

      await page.locator("#ps-subnav [data-sub-id='tests']").click();
      await page.locator('[data-page12-section="tests"]').waitFor({ timeout: 8000 });
      text = await page.locator('[data-page12-section="tests"]').textContent();
      expect(text).toContain("integration_mcp_connect");
      expect(text).toContain("握手成功");
      expect(text).toContain("独立对接运行流水（未实现）");

      await page.locator("#ps-subnav [data-sub-id='model-config']").click();
      await page.waitForURL(/\/model-config\.html$/, { timeout: 8000 });
      await page.locator(".mc-wrap").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("模型配置");
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(1);

      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.locator('[data-page12-section="tests"]').waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("测试与运行记录");
      await page.goForward({ waitUntil: "domcontentloaded" });
      await page.locator(".mc-wrap").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("模型配置");
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 90000);

  it("第11页费用与预算/调用记录不误跳第12页且各功能区内容独立", async () => {
    const { context, page, errors } = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      await page.goto(base() + "/intel#assistant", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator("#tabs").count()).toBe(0);
      expect(await page.locator("#ps-subnav .ps-subnav-item").count()).toBe(6);
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("AI对话");
      expect(await page.locator("#model-assistant").textContent()).toContain("内置模型助手");

      await page.locator("#ps-subnav [data-sub-id='capability']").click();
      await page.locator("#pane-a-capability.active").waitFor({ timeout: 8000 });
      let text = await page.locator("#capability-root").textContent();
      expect(text).toContain("内置模型助手状态");
      expect(text).toContain("测试模型连接");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("AI能力配置");
      expect(new URL(page.url()).pathname).toBe("/intel");
      expect(await page.locator("#capability-root a[href='/model-config.html']").count()).toBeGreaterThan(0);

      await page.locator("#ps-subnav [data-sub-id='strategy']").click();
      await page.locator("#pane-a-strategy.active").waitFor({ timeout: 8000 });
      text = await page.locator("#assistant-strategy-root").textContent();
      expect(text).toContain("20000 ms");
      expect(text).toContain("1024 tokens");
      expect(await page.locator("#pane-a-strategy").textContent()).toContain("调用策略");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("调用策略");

      await page.locator("#ps-subnav [data-sub-id='budget']").click();
      await page.locator("#pane-a-budget.active").waitFor({ timeout: 8000 });
      text = await page.locator("#budget-root").textContent();
      expect(text).toContain("近30天请求");
      expect(text).toContain("模型预算配置");
      expect(text).toContain("测试模型连接");
      expect(text).toContain("USD");
      expect(new URL(page.url()).pathname).toBe("/intel");
      expect(new URL(page.url()).hash).toBe("#assistant/budget");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("费用与预算");
      expect(await page.locator(".ps-nav-item[data-page-id='11'].active").count()).toBe(1);
      expect(await page.locator(".ps-nav-item[data-page-id='12'].active").count()).toBe(0);

      await page.locator("#ps-subnav [data-sub-id='logs']").click();
      await page.locator("#pane-a-logs.active").waitFor({ timeout: 8000 });
      text = await page.locator("#call-logs-root").textContent();
      expect(text).toContain("gpt-4o-mini");
      expect(text).toContain("1200 ms");
      expect(text).toContain("0.012 USD");
      expect(new URL(page.url()).pathname).toBe("/intel");
      expect(new URL(page.url()).hash).toBe("#assistant/logs");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("调用记录");

      await page.locator("#ps-subnav [data-sub-id='access']").click();
      await page.waitForURL(/\/ai$/, { timeout: 8000 });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("AI接入管理");
      expect(await page.locator(".ps-nav-item[data-page-id='11'].active").count()).toBe(1);
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.locator("#pane-a-logs.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("调用记录");
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 90000);

  it("09–10 页全部二级入口点击后渲染不同真实内容并保持高亮/刷新恢复", async () => {
    const { context, page, errors } = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      await page.goto(base() + "/intel", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator("#ps-subnav .ps-subnav-item").count()).toBe(6);
      expect(await page.locator(".ps-nav-item[data-page-id='09'].active").count()).toBe(1);
      await page.locator("#pane-queue.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#queue-stats").textContent()).toContain("队列任务");
      expect(await page.locator("#queue-table").textContent()).toContain("今日巡检任务");

      await page.locator("#ps-subnav [data-sub-id='task-config']").click();
      await page.locator("#pane-task-config.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("任务配置");
      expect(await page.locator("#task-table").textContent()).toContain("今日巡检任务");
      expect(await page.locator("#workflows-summary").textContent()).toContain("工作流定义已接入");
      expect(await page.locator("#pane-queue.active").count()).toBe(0);

      await page.locator("#ps-subnav [data-sub-id='inspections']").click();
      await page.locator("#pane-inspections.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#insp-table").textContent()).toContain("库存巡检");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("巡检配置");

      await page.locator("#ps-subnav [data-sub-id='strategy']").click();
      await page.locator("#pane-strategy.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#ai-strategy-gap").textContent()).toContain("AI处理策略（未实现真实缺口）");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("AI处理策略");

      await page.locator("#ps-subnav [data-sub-id='exceptions']").click();
      await page.locator("#pane-exceptions.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#exception-stats").textContent()).toContain("严重异常");
      expect(await page.locator("#finding-table").textContent()).toContain("预警");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("异常处理");

      await page.locator("#ps-subnav [data-sub-id='runs']").click();
      await page.locator("#pane-runs.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#run-table").textContent()).toContain("今日巡检任务");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator("#pane-runs.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("执行记录");

      await page.goto(base() + "/intel#knowledge", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator("#ps-subnav .ps-subnav-item").count()).toBe(5);
      expect(await page.locator(".ps-nav-item[data-page-id='10'].active").count()).toBe(1);
      await page.locator("#pane-knowledge.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#k-table").textContent()).toContain("已发布知识");

      await page.locator("#ps-subnav [data-sub-id='rules']").click();
      await page.locator("#pane-rules.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#rule-table").textContent()).toContain("测试规则");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("规则管理");

      await page.locator("#ps-subnav [data-sub-id='organize']").click();
      await page.locator("#pane-organize.active").waitFor({ timeout: 8000 });
      let text = await page.locator("#organize-table").textContent();
      expect(text).toContain("草稿知识");
      expect(text).toContain("待审核知识");
      expect(text).not.toContain("已发布知识");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("AI知识整理");

      await page.locator("#ps-subnav [data-sub-id='review']").click();
      await page.locator("#pane-review.active").waitFor({ timeout: 8000 });
      await page.locator("#review-table").waitFor({ timeout: 8000 });
      expect(await page.locator("#review-table").textContent()).toContain("已发布知识");
      await page.locator("[data-review-ver='k1']").click();
      await page.locator("#modal.show").waitFor({ timeout: 8000 });
      expect(await page.locator("#modal").textContent()).toContain("版本历史");
      expect(await page.locator("#modal").textContent()).toContain("v2");
      await page.locator("#modal-close").click();

      await page.locator("#ps-subnav [data-sub-id='calls']").click();
      await page.locator("#pane-knowledge-calls.active").waitFor({ timeout: 8000 });
      expect(await page.locator("#knowledge-calls-gap").textContent()).toContain("知识调用记录（未实现真实缺口）");
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("调用记录");
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 90000);

  it("多业务主体不默认取第一项、无映射未授权、连接缺失拒绝默认连接、切换主体清空旧商品", async () => {
    const multi = await newMockPage({ width: 1440, height: 900 }, { store: "store_a", audit: { mapped: [{ integration_key: "lingxing", store_id: "store_a", entity_ids: ["ent_a1", "ent_a2"] }, { integration_key: "lingxing", store_id: "store_b", entity_ids: ["ent_b"] }], unmapped: [] } });
    try {
      const { page, errors } = multi;
      await page.goto(base() + "/products", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-entity-select").waitFor({ state: "visible", timeout: 8000 });
      const conflicted = await page.evaluate(() => window.AI1PageShell.getScope());
      expect(conflicted.ok).toBe(false);
      expect(conflicted.status).toBe("identity_conflict");
      expect(conflicted.entities).toEqual(["ent_a1", "ent_a2"]);
      expect(await page.locator("#ps-entity-select").inputValue()).toBe("");
      expect(await page.locator("#ps-cat-list").textContent()).toContain("未授权");

      await page.locator("#ps-entity-select").selectOption("ent_a2");
      await page.waitForFunction(() => window.AI1PageShell.getScope()?.ok && window.AI1PageShell.getScope().scope.entity_id === "ent_a2", null, { timeout: 8000 });
      await page.locator(".ps-cat-item[data-product-id='p1']").waitFor({ timeout: 8000 });
      await page.locator(".ps-cat-item[data-product-id='p1']").click();
      await page.waitForFunction(() => window.AI1PageShell.getProduct()?.product_id === "p1", null, { timeout: 8000 });
      expect(await page.evaluate(() => window.AI1PageShell.getProduct().entity_id)).toBe("ent_a2");

      await page.locator("#ps-entity-select").selectOption("ent_a1");
      await page.waitForFunction(() => window.AI1PageShell.getScope()?.ok && window.AI1PageShell.getScope().scope.entity_id === "ent_a1" && window.AI1PageShell.getProduct() === null, null, { timeout: 8000 });
      expect(await page.locator("#ps-product-id").textContent()).not.toContain("p1");
      await page.locator(".ps-cat-item[data-product-id='p1']").waitFor({ timeout: 8000 });
      await page.locator("#ps-store-select").selectOption("store_b");
      await page.waitForFunction(() => window.AI1PageShell.getScope()?.ok && window.AI1PageShell.getScope().scope.entity_id === "ent_b", null, { timeout: 8000 });
      expect(await page.evaluate(() => window.AI1PageShell.getScope().scope.connection)).toBe("lingxing");
      expect(errors).toEqual([]);
    } finally { await multi.context.close(); }

    const unmapped = await newMockPage({ width: 1440, height: 900 }, { store: "store_b", audit: { mapped: [{ integration_key: "lingxing", store_id: "store_a", entity_ids: ["ent_a"] }], unmapped: [{ integration_key: "lingxing", store_id: "store_b", referenced_by: ["products"], product_count: 1 }] } });
    try {
      const { page } = unmapped;
      await page.goto(base() + "/products", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-store-select").waitFor({ state: "visible", timeout: 8000 });
      const sc = await page.evaluate(() => window.AI1PageShell.getScope());
      expect(sc.ok).toBe(false);
      expect(sc.status).toBe("unauthorized");
      expect(await page.locator("#ps-context-fields").textContent()).toContain("未授权");
      expect(await page.locator("#ps-cat-list").textContent()).toContain("未授权");
      expect(await page.locator("#ps-entity-select").count()).toBe(0);
    } finally { await unmapped.context.close(); }

    const missingConn = await newMockPage({ width: 1440, height: 900 }, { store: "store_a", audit: { mapped: [{ integration_key: "", store_id: "store_a", entity_ids: ["ent_a"] }], unmapped: [] } });
    try {
      const { page } = missingConn;
      await page.goto(base() + "/products", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-store-select").waitFor({ state: "visible", timeout: 8000 });
      const sc = await page.evaluate(() => window.AI1PageShell.getScope());
      expect(sc.ok).toBe(false);
      expect(sc.status).toBe("incomplete");
      expect(sc.message).toContain("连接身份缺失");
      expect(await page.locator("#ps-cat-list").textContent()).toContain("未授权");
    } finally { await missingConn.context.close(); }
  }, 90000);

  it("导航与入口唯一、系统管理三项归位、旧链接兼容且移动端全部入口可访问", async () => {
    const desktop = await newMockPage({ width: 1440, height: 900 }, { store: "store_a" });
    try {
      const { page, errors } = desktop;
      await page.goto(base() + "/intel#assistant", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-subnav").waitFor({ state: "visible" });
      expect(await page.locator(".ps-nav-item[data-page-id]").count()).toBe(12);
      expect(await page.locator(".ps-nav-foot .ps-nav-item").count()).toBe(3);
      const foot = await page.locator(".ps-nav-foot").textContent();
      expect(foot).toContain("系统设置");
      expect(foot).toContain("系统登录账号与安全");
      expect(foot).toContain("系统运行日志");
      expect(foot).not.toContain("AI账号与权限");
      expect(foot).not.toContain("模型API与密钥");
      expect(await page.locator("#sidebar").isVisible()).toBe(false);
      const hrefs = await page.locator("#ps-subnav .ps-subnav-item").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
      expect(new Set(hrefs).size).toBe(hrefs.length);

      await page.goto(base() + "/#/workflows", { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/intel#workflows$/, { timeout: 8000 });
      await page.locator("#pane-task-config.active").waitFor({ timeout: 8000 });
      expect(await page.locator(".ps-nav-item[data-page-id='09'].active").count()).toBe(1);
      expect(await page.locator("#ps-subnav .ps-subnav-item.active").textContent()).toBe("任务配置");
      await page.locator("#workflows-panel").waitFor({ state: "visible", timeout: 8000 });

      await page.goto(base() + "/#/agents", { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/intel#assistant\/capability$/, { timeout: 8000 });
      await page.locator("#pane-a-capability.active").waitFor({ timeout: 8000 });
      expect(await page.locator(".ps-nav-item[data-page-id='11'].active").count()).toBe(1);

      await page.goto(base() + "/#/settings", { waitUntil: "domcontentloaded" });
      await page.locator("#view").waitFor({ timeout: 8000 });
      await page.waitForFunction(() => document.querySelector("#view")?.textContent.includes("系统设置"), null, { timeout: 8000 });
      expect(await page.locator(".ps-nav-foot [data-system='settings'].active").count()).toBe(1);
      await page.locator(".ps-nav-foot [data-system='security']").click();
      await page.waitForFunction(() => location.hash.includes("section=security") && document.querySelector("#view")?.textContent.includes("修改管理员密码"), null, { timeout: 8000 });
      expect(await page.locator(".ps-nav-foot [data-system='security'].active").count()).toBe(1);
      await page.locator(".ps-nav-foot [data-system='logs']").click();
      await page.waitForFunction(() => location.hash.startsWith("#/logs") && document.querySelector(".ps-nav-foot [data-system='logs'].active"), null, { timeout: 8000 });
      expect(errors).toEqual([]);
    } finally { await desktop.context.close(); }

    const mobile = await newMockPage({ width: 390, height: 844 }, { store: "store_a" });
    try {
      const { page, errors } = mobile;
      await page.goto(base() + "/#/overview", { waitUntil: "domcontentloaded" });
      await page.locator("#ps-menu-btn").waitFor({ state: "visible" });
      for (const id of ["09", "10", "11", "12"]) {
        if (!(await page.locator("body").evaluate((b) => b.classList.contains("ps-nav-open")))) await page.locator("#ps-menu-btn").click();
        await page.locator(".ps-nav-item[data-page-id='" + id + "']").click();
        await page.waitForLoadState("domcontentloaded");
        await page.waitForFunction((pid) => document.querySelector(".ps-nav-item[data-page-id='" + pid + "'].active"), id, { timeout: 8000 });
        await page.locator("#ps-subnav").waitFor({ state: "visible" });
        const subs = await page.locator("#ps-subnav .ps-subnav-item").evaluateAll((els) => els.map((e) => ({ id: e.dataset.subId, href: e.getAttribute("href") })));
        expect(subs.length).toBeGreaterThanOrEqual(5);
        expect(new Set(subs.map((x) => x.href)).size).toBe(subs.length);
        for (const sub of subs) {
          if (id === "12" && sub.id === "model-config") continue;
          await page.locator("#ps-subnav [data-sub-id='" + sub.id + "']").click();
          await page.waitForFunction((sid) => document.querySelector("#ps-subnav .ps-subnav-item.active")?.dataset.subId === sid, sub.id, { timeout: 8000 });
          expect(await page.locator("#ps-subnav .ps-subnav-item.active").isVisible()).toBe(true);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, "mobile no horizontal scroll " + id + "/" + sub.id).toBeLessThanOrEqual(2);
        }
      }
      expect(errors).toEqual([]);
    } finally { await mobile.context.close(); }
  }, 120000);

});
