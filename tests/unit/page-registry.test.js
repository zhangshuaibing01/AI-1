import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const root = resolve(process.cwd());
const registry = JSON.parse(readFileSync(resolve(root, "00_PROJECT/page-registry.json"), "utf8"));

const expected = [
  ["01", "运营工作台", 1, false],
  ["02", "产品运营中心", 2, true],
  ["03", "运营节奏与计划", 3, true],
  ["04", "市场与竞品", 4, true],
  ["05", "关键词与广告", 5, true],
  ["06", "价格与利润", 6, true],
  ["07", "库存与货件", 7, true],
  ["08", "运营记录", 8, true],
  ["09", "任务与巡检", 9, false],
  ["10", "运营知识库", 10, false],
  ["11", "AI智能中心", 11, false],
  ["12", "软件对接中心", 12, false]
];

describe("P08-UI-001 page registry contract", () => {
  it("registers the fixed twelve pages in exact order and names", () => {
    expect(registry.pages).toHaveLength(12);
    expect(registry.pages.map((p) => [p.page_id, p.page_name, p.navigation_order, p.product_context_required])).toEqual(expected);
  });

  it("includes all required contract fields with non-empty values", () => {
    const required = ["page_id", "page_name", "navigation_order", "canonical_route", "legacy_routes", "layout_type", "product_context_required", "section_ids", "feature_ids", "required_data", "data_sources", "owned_entities", "permissions", "related_pages", "acceptance_requirements"];
    for (const page of registry.pages) {
      for (const key of required) expect(page[key], `${page.page_id}.${key}`).toBeDefined();
      for (const key of ["section_ids", "feature_ids", "required_data", "data_sources", "owned_entities", "permissions", "related_pages", "acceptance_requirements"]) {
        expect(Array.isArray(page[key]) && page[key].length > 0, `${page.page_id}.${key}`).toBe(true);
      }
      expect(page.canonical_route.startsWith("/")).toBe(true);
    }
  });

  it("has unique routes and 02-08 require shared product context", () => {
    const routes = registry.pages.map((p) => p.canonical_route);
    expect(new Set(routes).size).toBe(12);
    for (const p of registry.pages) {
      expect(p.layout_type).toBeTruthy();
      if (["02", "03", "04", "05", "06", "07", "08"].includes(p.page_id)) expect(p.product_context_required).toBe(true);
    }
  });

  it("ships all permanent spec docs 42-50 and links them from entry docs", () => {
    const files = [
      "00_PROJECT/42_P08-UI-001_PAGE_ARCHITECTURE.md",
      "00_PROJECT/43_P08-UI-001_FEATURE_OWNERSHIP.md",
      "00_PROJECT/44_P08-UI-001_DATA_MATRIX.md",
      "00_PROJECT/45_P08-UI-001_PRODUCT_CONTEXT_SPEC.md",
      "00_PROJECT/46_P08-UI-001_DATA_OWNERSHIP_SPEC.md",
      "00_PROJECT/47_P08-UI-001_CROSS_PAGE_CLOSURE.md",
      "00_PROJECT/48_P08-UI-001_FRONTEND_LAYOUT_COMPONENTS.md",
      "00_PROJECT/49_P08-UI-001_ACCEPTANCE_CRITERIA.md",
      "00_PROJECT/50_P08-UI-001_IMPLEMENTATION_MATRIX.md"
    ];
    for (const f of files) expect(existsSync(resolve(root, f)), f).toBe(true);
    for (const entry of ["README.md", "AGENTS.md", "00_PROJECT/00_START_HERE.md", "00_PROJECT/03_ARCHITECTURE.md", "00_PROJECT/05_PROGRESS.md", "00_PROJECT/09_HANDOVER.md"]) {
      const text = readFileSync(resolve(root, entry), "utf8");
      expect(text, entry).toMatch(/page-registry\.json|42_P08-UI-001/);
    }
    const agents = readFileSync(resolve(root, "AGENTS.md"), "utf8");
    expect(agents).toContain("页面架构与数据契约永久规范");
    expect(agents).toContain("强制读取顺序");
  });
});

describe("page-registry.json 与 page-shell.js / 实际源码一致性", () => {
  function loadShell() {
    const code = readFileSync(resolve(root, "public/page-shell.js"), "utf8");
    const listeners = [];
    const document = {
      readyState: "loading",
      addEventListener: (...args) => listeners.push(args),
      querySelectorAll: () => [],
      getElementById: () => null,
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, append() {}, appendChild() {}, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ""; } }),
      body: { classList: { add() {}, remove() {}, toggle() {} }, dataset: {}, children: [], querySelector: () => null, appendChild() {} }
    };
    const windowObj = { addEventListener: () => {} };
    const context = {
      window: windowObj, document,
      location: { pathname: "/", hash: "", href: "http://127.0.0.1/", origin: "http://127.0.0.1" },
      history: { replaceState() {} },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      URL, URLSearchParams, Headers: class { has() { return false; } set() {} },
      CustomEvent: class {}
    };
    vm.runInNewContext(code, context);
    return windowObj.AI1PageShell;
  }
  it("一级页面名称/顺序/分区标题与注册表逐项一致", () => {
    const shell = loadShell();
    expect(shell.pages).toHaveLength(12);
    for (const page of registry.pages) {
      const sp = shell.pages.find((p) => p.id === page.page_id);
      expect(sp, page.page_id).toBeTruthy();
      expect(sp.name).toBe(page.page_name);
      expect(sp.sections).toEqual(page.section_labels);
      if (["09", "10", "11", "12"].includes(page.page_id)) expect(page.section_ids.length).toBe(page.section_labels.length);
    }
    expect(shell.validateRegistry(registry)).toEqual([]);
  });
  it("09–11 二级导航在 intel.html 都有唯一真实工作区，12 页各分区独立渲染", () => {
    const shell = loadShell();
    const intelHtml = readFileSync(resolve(root, "public/intel.html"), "utf8");
    const p12 = readFileSync(resolve(root, "public/integrations-sections.js"), "utf8");
    const routes = new Set();
    for (const pid of ["09", "10", "11"]) {
      for (const item of shell.subnav[pid]) {
        expect(routes.has(item.route), "route unique " + item.route).toBe(false);
        routes.add(item.route);
        expect(item.section_id).toMatch(/^S\d+_/);
        expect(item.id).toBeTruthy();
        if (item.route.startsWith("/intel#")) {
          const map = pid === "09" ? { queue: "#tasks", "task-config": "#tasks/config", inspections: "#inspections", strategy: "#strategy", exceptions: "#exceptions", runs: "#runs" }
            : pid === "10" ? { knowledge: "#knowledge", rules: "#knowledge/rules", organize: "#knowledge/organize", review: "#knowledge/review", calls: "#knowledge/calls" }
            : { chat: "#assistant", capability: "#assistant/capability", strategy: "#assistant/strategy", budget: "#assistant/budget", logs: "#assistant/logs" };
          expect(item.route).toBe("/intel" + map[item.id]);
          expect(intelHtml).toContain('data-intel-section="' + pid + "-" + (item.id === "queue" ? "queue" : item.id) + '"');
        }
        if (pid === "11" && item.id === "access") expect(item.route).toBe("/ai");
      }
    }
    for (const item of shell.subnav["12"]) {
      expect(routes.has(item.route)).toBe(false);
      routes.add(item.route);
      if (item.id === "model-config") expect(item.route).toBe("/model-config.html");
      else {
        expect(item.route).toContain("section=" + item.id);
        if (item.id !== "software") expect(p12).toContain('"' + item.id + '"');
      }
    }
    expect(routes.size).toBe(6 + 5 + 6 + 6);
  });
  it("明确区分 defined / implemented / wired / accepted，不把未部署分支标为已验收", () => {
    expect(registry.delivery_status_definitions).toHaveProperty("defined");
    expect(registry.delivery_status_definitions).toHaveProperty("implemented");
    expect(registry.delivery_status_definitions).toHaveProperty("wired");
    expect(registry.delivery_status_definitions).toHaveProperty("accepted");
    expect(registry.delivery_status.accepted).toBe(false);
    for (const pid of ["09", "10", "11", "12"]) {
      for (const item of registry.pages.find((p) => p.page_id === pid).subnav) {
        expect(["defined", "wired"]).toContain(item.state);
      }
    }
  });
});

