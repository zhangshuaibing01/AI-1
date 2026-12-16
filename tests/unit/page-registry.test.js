import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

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
