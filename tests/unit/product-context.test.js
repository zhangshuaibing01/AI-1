import { it, expect } from "vitest";
import { createProductContext, normalizeScope, sameScope, shouldResetOnScopeChange, resolveProductFromCatalog, productDetailRoute } from "../../public/product-context.js";

const scope = { entity_id: "ent_1", connection: "lingxing", store_id: "store_a", marketplace: "us" };

it("requires complete authorization scope and never invents defaults", () => {
  expect(normalizeScope({ entity_id: "ent_1", store_id: "store_a" })).toMatchObject({ ok: false, status: "unauthorized" });
  expect(normalizeScope(null).ok).toBe(false);
  const c = createProductContext({ product_id: "p1", asin: "b00x", sku: "sku-1", msku: "msku-1", fnsku: "fnku-1", display_name: "支架", relation_type: "child" }, scope);
  expect(c.ok).toBe(true);
  expect(c.context).toMatchObject({ product_id: "p1", asin: "B00X", sku: "sku-1", msku: "msku-1", fnsku: "FNKU-1", authorized: true });
  expect(createProductContext({ product_id: "p1" }, scope, false)).toMatchObject({ ok: false, status: "unauthorized" });
});

it("detects scope changes that require clearing old requests and context", () => {
  expect(sameScope(scope, { ...scope, marketplace: "US" })).toBe(true);
  expect(shouldResetOnScopeChange(scope, { ...scope, store_id: "store_b" })).toBe(true);
  expect(shouldResetOnScopeChange(scope, { ...scope, connection: "sif" })).toBe(true);
});

it("resolves unique identity only: ASIN alone across stores is a conflict, not a default pick", () => {
  const items = [
    { id: "p1", asin: "B001", store_id: "store_a", marketplace: "US", msku: "m1" },
    { id: "p2", asin: "B001", store_id: "store_b", marketplace: "US", msku: "m2" },
    { id: "p3", asin: "B001", store_id: "store_a", marketplace: "US", msku: "m3" }
  ];
  expect(resolveProductFromCatalog(items, { asin: "B001" })).toMatchObject({ ok: false, status: "identity_conflict" });
  expect(resolveProductFromCatalog(items, { asin: "B001", store_id: "store_a" })).toMatchObject({ ok: false, status: "identity_conflict" });
  expect(resolveProductFromCatalog(items, { asin: "B001", store_id: "store_a", msku: "m1" })).toMatchObject({ ok: true, product: { id: "p1" } });
  expect(resolveProductFromCatalog(items, { asin: "B001", store_id: "store_b" })).toMatchObject({ ok: true, product: { id: "p2" } });
  expect(resolveProductFromCatalog(items, { product_id: "p3" })).toMatchObject({ ok: true, product: { id: "p3" } });
  expect(resolveProductFromCatalog(items, {})).toMatchObject({ ok: false, status: "not_found" });
});

it("builds 02-08 detail routes with product_id only", () => {
  const ctx = { product_id: "p 1" };
  expect(productDetailRoute("02", ctx)).toBe("/product?id=p%201&view=profile");
  expect(productDetailRoute("04", ctx)).toBe("/product?id=p%201&view=competitors");
  expect(productDetailRoute("05", ctx)).toBe("/product?id=p%201&view=ads");
  expect(productDetailRoute("06", ctx)).toBe("/product?id=p%201&view=profit");
  expect(productDetailRoute("07", ctx)).toBe("/product?id=p%201&view=inventory");
  expect(productDetailRoute("08", ctx)).toBe("/product?id=p%201&view=logs");
  expect(productDetailRoute("03", ctx)).toBe("/calendar?id=p%201");
  expect(productDetailRoute("09", ctx)).toBeNull();
});
