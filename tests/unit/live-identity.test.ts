import { expect, it } from "vitest";
import { completeSum, selectLiveRow } from "../../src/live-identity";

const listing = { kind: "listing", storeId: "2" } as const;
const profit = { kind: "profit", storeId: "2" } as const;
const row = { asin: "A", store_id: 2 };
const price = { asin: "A", sid: 2 };

it("selects only the requested shop", () => {
  const other = { ...row, store_id: 3 };
  expect(selectLiveRow([other], "A", listing)).toBeNull();
  expect(selectLiveRow([other, row], "A", listing)).toBe(row);
});
it("rejects ambiguous listings and absent identity", () => {
  expect(selectLiveRow([row, row], "A", listing)).toBeNull();
  expect(selectLiveRow([{}], "", listing)).toBeNull();
});
it("does not substitute another competitor", () => {
  expect(selectLiveRow([row], "B", { kind: "competitor" })).toBeNull();
});
it("requires homogeneous profit evidence", () => {
  for (const price_list of [[], [price, null], [price, { ...price, sid: 1 }], [price, { ...price, asin: "B" }]]) {
    expect(selectLiveRow([{ price_list }], "A", profit)).toBeNull();
  }
  const valid = { price_list: [price] };
  expect(selectLiveRow([valid], "A", profit)).toBe(valid);
  expect(selectLiveRow([{ ...valid, sid: 3 }], "A", profit)).toBeNull();
});

it("checks performance identity even when the upstream filter is ignored", () => {
  const scope = { kind: "performance", storeId: "2" } as const;
  expect(selectLiveRow([{ asin: "A" }], "A", scope)).toBeNull();
  expect(selectLiveRow([{ ...row, sid: 1 }], "A", scope)).toBeNull();
  expect(selectLiveRow([{ ...row, asin: "B" }, price], "A", scope)).toBe(price);
});
it("distinguishes missing spend from zero", () => {
  expect(completeSum(0, 0)).toBe(0);
  expect(completeSum(1, null)).toBeNull();
  expect(completeSum(1, 2)).toBe(3);
});
