import { describe, expect, it } from "vitest";
import { calcForecast } from "../../src/operations";
import { INTERNAL_TOOLS, internalToolsFor } from "../../src/operations-mcp";

describe("库存预测口径", () => {
  it("正常库存：可售天数 = 库存 / 日均销量，并给出预测日期", () => {
    const r = calcForecast(140, 10, "2026-12-01");
    expect(r.days).toBe(14);
    expect(r.expected).toBe("2026-12-15");
  });
  it("零库存不产生除零，直接判定无可售库存", () => {
    const r = calcForecast(0, 10, "2026-12-01");
    expect(r.days).toBe(0);
    expect(r.expected).toBe("2026-12-01");
    expect(r.basis).toBe("out_of_stock");
  });
  it("零销量不宣称无限销售，返回无法预测", () => {
    const r = calcForecast(100, 0, "2026-12-01");
    expect(r.days).toBeNull();
    expect(r.expected).toBeNull();
    expect(r.basis).toBe("no_sales");
  });
  it("缺少销量数据同样无法预测", () => {
    expect(calcForecast(100, null, "2026-12-01").days).toBeNull();
  });
});

describe("AI-1 内部运营工具", () => {
  it("工具名唯一，读写类型明确", () => {
    const names = INTERNAL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(INTERNAL_TOOLS.every((t) => t.kind === "read" || t.kind === "write")).toBe(true);
  });
  it("只读权限看不到写入工具", () => {
    const tools = internalToolsFor(true, false);
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every((t) => t.kind === "read")).toBe(true);
    expect(tools.some((t) => t.name === "ai1_product_update_name")).toBe(false);
  });
  it("无权限时看不到任何内部工具", () => {
    expect(internalToolsFor(false, false)).toHaveLength(0);
  });
  it("写入工具只操作 AI-1 内部数据，不包含上游执行语义", () => {
    const writes = INTERNAL_TOOLS.filter((t) => t.kind === "write");
    expect(writes.every((t) => t.name.startsWith("ai1_"))).toBe(true);
    expect(writes.some((t) => /lingxing|amazon|price_modify/.test(t.name))).toBe(false);
  });
});
