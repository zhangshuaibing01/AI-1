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
  if (p === "/api/intel/inspections") return { success: true, items: [] };
  if (p === "/api/intel/sources") return { success: true, items: [] };
  if (p === "/api/intel/knowledge") return { success: true, documents: [] };
  if (p === "/api/intel/knowledge/rules") return { success: true, rules: [] };
  if (p === "/api/intel/knowledge/conflicts") return { success: true, conflicts: [] };
  if (p === "/api/intel/assistant/sessions") return { success: true, sessions: [] };
  if (p === "/api/models/status") return { success: true, rule_assistant: { state: "ok" }, builtin_model: { state: "model_unconfigured" } };
  if (p === "/api/models/meta") return { success: true, providers: [{ id: "openai", label: "OpenAI", protocol: "openai-chat", base_url: "https://api.openai.com/v1" }] };
  if (p === "/api/models/configs") return { success: true, configs: [] };
  if (p === "/api/models/usage") return { success: true, summary: {}, records: [] };
  if (p === "/api/models/identity/audit") return { success: true, mapped: [{ integration_key: "lingxing", store_id: "store_a", entity_ids: ["ent_a"] }, { integration_key: "lingxing", store_id: "store_b", entity_ids: ["ent_b"] }], unmapped: [] };
  if (p === "/api/ai/overview") return { success: true, recent_logs: [], gateway: {}, platforms: [] };
  if (p === "/api/ai/accounts") return { success: true, accounts: [] };
  if (p === "/api/ai/tools") return { success: true, tools: [] };
  if (p === "/api/ai/connect-info") return { success: true };
  if (p === "/api/integrations") return { success: true, integrations: [] };
  if (p === "/api/logs") return { success: true, logs: [] };
  if (p === "/api/settings") return { success: true, settings: {} };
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
    const body = apiResult(u.pathname + u.search, req.method());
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
});