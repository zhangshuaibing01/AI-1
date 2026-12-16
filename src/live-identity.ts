type Row = Record<string, unknown>;

export function selectLiveRow(rows: Row[], asin: string, scope:
  | { kind: "competitor" }
  | { kind: "listing"; storeId: string; msku?: string }
  | { kind: "profit" | "performance"; storeId: string }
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
    if (scope.kind === "listing") {
      return row.asin === asin && same(row.store_id) && (row.sid === undefined || same(row.sid))
        && (!scope.msku || row.msku === scope.msku);
    }
    // A row total is usable only when every member belongs to this product.
    const prices = row.price_list;
    const consistent = (value: Row) =>
      (value.asin === undefined || value.asin === asin)
      && (value.sid === undefined || same(value.sid))
      && (value.store_id === undefined || same(value.store_id));
    const total = row.total_sum;
    return consistent(row)
      && (total == null || (typeof total === "object" && !Array.isArray(total) && consistent(total as Row)))
      && Array.isArray(prices) && prices.length > 0
      && prices.every(p => p?.asin === asin && same(p.sid) && consistent(p));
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

// A capped page cannot establish uniqueness unless the filtered count agrees.
export function usablePage(data: Row, size: number, limit: number): boolean {
  const inner = data.data;
  const sources = inner && typeof inner === "object" && !Array.isArray(inner)
    ? [data, inner as Row] : [data];
  const counts = sources.map(s => s.recordsFiltered ?? s.total).filter(n => n !== undefined);
  if (size > limit || sources.some(s => [s.has_more, s.hasMore].some(flag => flag === true || flag === 1 || flag === "1" || flag === "true"))) return false;
  if (!counts.length) return size < limit;
  return counts.every(n => (typeof n === "number" || (typeof n === "string" && /^\d+$/.test(n)))
    && Number(n) === size);
}
