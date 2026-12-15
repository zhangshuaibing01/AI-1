type Row = Record<string, unknown>;

export function selectLiveRow(rows: Row[], asin: string, scope:
  | { kind: "competitor" }
  | { kind: "listing" | "profit" | "performance"; storeId: string }
): Row | null {
  if (!asin.trim()) return null;
  const matches = rows.filter(row => {
    if (scope.kind === "competitor") return row.asin === asin;
    const id = scope.storeId;
    if (!id.trim()) return false;
    const same = (value: unknown) =>
      (typeof value === "number" || typeof value === "string") && String(value) === id;
    if (scope.kind === "performance") {
      const ids = [row.store_id, row.sid].filter(v => v !== undefined);
      return row.asin === asin && ids.length > 0 && ids.every(same);
    }
    if (scope.kind === "listing") return row.asin === asin && same(row.store_id);
    // A row total is usable only when every member belongs to this product.
    const prices = row.price_list;
    return (row.asin === undefined || row.asin === asin)
      && (row.sid === undefined || same(row.sid))
      && (row.store_id === undefined || same(row.store_id))
      && Array.isArray(prices) && prices.length > 0
      && prices.every(p => p?.asin === asin && same(p.sid));
  });
  return matches.length === 1 ? matches[0] : null;
}

export function completeSum(...values: (number | null)[]): number | null {
  let sum = 0;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) return null;
    sum += value;
  }
  return values.length && Number.isFinite(sum) ? sum : null;
}
