import { expect, it } from "vitest";
import { completeSum, selectLiveRow, usablePage } from "../../src/live-identity";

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

it("rejects conflicting shop identifiers at every level", () => {
  expect(selectLiveRow([{ ...row, sid: 3 }], "A", listing)).toBeNull();
  expect(selectLiveRow([{ price_list: [{ ...price, store_id: 3 }] }], "A", profit)).toBeNull();
  for (const total_sum of [{ sid: 3 }, { asin: "B" }, { store_id: 3 }, []]) {
    expect(selectLiveRow([{ price_list: [price], total_sum }], "A", profit)).toBeNull();
  }
});

it("accepts a single homogeneous ASIN aggregate but never guesses between SKU rows", () => {
  const a = { ...price, sku: "s1" };
  const b = { ...price, sku: "s2" };
  const group = { price_list: [a, b], total_sum: { volume: 3 } };
  expect(selectLiveRow([group], "A", profit)).toBe(group);
  expect(selectLiveRow([{ price_list: [a] }, { price_list: [b] }], "A", profit)).toBeNull();
  expect(selectLiveRow([a,b], "A", {kind:"performance",storeId:"2"})).toBeNull();
});

it("rejects truncated pages and inconsistent counts", () => {
  expect(usablePage({}, 2, 2)).toBe(false);
  expect(usablePage({recordsFiltered: "2"}, 2, 2)).toBe(true);
  expect(usablePage({recordsFiltered: 1, data: {recordsFiltered: 2}}, 1, 2)).toBe(false);
  expect(usablePage({data: {has_more:true}}, 1, 2)).toBe(false);
  expect(usablePage({recordsFiltered: 3}, 1, 2)).toBe(false);
});

it("matches the catalog MSKU exactly, without treating local SKU as seller SKU",()=>{
  const a={...row,msku:"one"}, b={...row,msku:"two"};
  const scope={...listing,msku:"two"};
  expect(selectLiveRow([a,b],"A",scope)).toBe(b);
  expect(selectLiveRow([a,{...row,sku:"two"}],"A",scope)).toBeNull();
  expect(selectLiveRow([b,b],"A",scope)).toBeNull();
  expect(usablePage({data:{total:10}},1,10)).toBe(false);
});
