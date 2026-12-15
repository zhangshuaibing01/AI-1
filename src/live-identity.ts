type Row = Record<string, unknown>;

export function selectLiveRow(rows: Row[], asin: string, scope:
  | { kind: "competitor" }
  | { kind: "listing" | "profit"; storeId: string }
): Row | null {
  if (!asin.trim()) return null;
  const matches = rows.filter(row => {
    if (scope.kind === "competitor") return row.asin === asin;
    const id = scope.storeId;
    if (!id.trim()) return false;
    const same = (value: unknown) =>
      (typeof value === "number" || typeof value === "string") && String(value) === id;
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
