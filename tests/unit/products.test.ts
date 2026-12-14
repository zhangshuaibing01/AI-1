import { describe, expect, it } from "vitest";
import { classifyListing, productId, recordKeyOf } from "../../src/products";

describe("产品父子关系分类", () => {
  it("parent_asin 为空 → 待识别，不能当独立产品", () => {
    expect(classifyListing({ msku: "a", asin: "B1" })).toEqual({ nodeType: "pending", parentAsin: null });
  });
  it("parent_asin == asin → 独立产品", () => {
    expect(classifyListing({ msku: "a", asin: "B1", parent_asin: "B1" })).toEqual({
      nodeType: "standalone",
      parentAsin: "B1",
    });
  });
  it("parent_asin 不同 → 子体并保留真实父 ASIN", () => {
    expect(classifyListing({ msku: "a", asin: "B2", parent_asin: "B1" })).toEqual({
      nodeType: "child",
      parentAsin: "B1",
    });
  });
});

describe("产品记录键", () => {
  it("优先使用 MSKU，可在同店多 SKU 同 ASIN 时区分记录", () => {
    expect(recordKeyOf({ msku: "sks-001", asin: "B1" })).toBe("msku:sks-001");
    expect(recordKeyOf({ msku: "UZ-R952-KXC2", asin: "B1" })).toBe("msku:UZ-R952-KXC2");
  });
  it("无 MSKU 回退 asin+fnsku，不以 ASIN 单独作唯一键", () => {
    expect(recordKeyOf({ asin: "B1", fnsku: "X1" })).toBe("asin:B1:fnsku:X1");
    expect(recordKeyOf({ asin: "B1", fnsku: "X2" })).not.toBe(recordKeyOf({ asin: "B1", fnsku: "X1" }));
  });
  it("无任何标识返回 null，不生成虚假记录", () => {
    expect(recordKeyOf({})).toBeNull();
  });
});

describe("产品 ID 与店铺隔离", () => {
  it("同一店铺同一记录键生成稳定 ID（重复同步标签不丢）", async () => {
    const a = await productId("lingxing-mcp", "6366", "msku:ABC");
    const b = await productId("lingxing-mcp", "6366", "msku:ABC");
    expect(a).toBe(b);
    expect(a).toMatch(/^pc_[0-9a-f]{24}$/);
  });
  it("相同 ASIN/MSKU 在不同店铺 ID 不同，不会被合并", async () => {
    const a = await productId("lingxing-mcp", "6366", "msku:ABC");
    const b = await productId("lingxing-mcp", "6240", "msku:ABC");
    expect(a).not.toBe(b);
  });
});
