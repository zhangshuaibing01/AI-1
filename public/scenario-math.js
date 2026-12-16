export function profit({price,cost,rate,units,spend,orders}) {
  if (![price,cost,rate,units,spend,orders].every(n => Number.isFinite(n) && n >= 0 && n <= 1e9)
    || !price || !units || !Number.isInteger(units) || !Number.isInteger(orders)
    || orders > units || rate > 100) throw Error("请补齐同一周期数据，广告订单不能超过销量");
  const revenue = price * units;
  const contribution = revenue * (1-rate/100) - cost*units - spend;
  return { contribution, margin: contribution/revenue*100,
    cpa: orders ? spend/orders : null, breakEven: rate < 100 ? (cost+spend/units)/(1-rate/100) : null };
}

function quantity(n) {
  if (!Number.isInteger(n) || n < 0 || n > 1e9) throw Error("数量须为非负整数");
  return n;
}

export function forecast(start, opening, daily, safety, changes) {
  const base = Date.parse(start+"T00:00:00Z");
  if (!/^\d{4}-\d\d-\d\d$/.test(start) || !Number.isFinite(base)
    || new Date(base).toISOString().slice(0,10)!==start) throw Error("请检查起算日");
  let balance = quantity(opening);
  quantity(daily);
  quantity(safety);
  const overrides = new Map();
  for (const line of changes.split("\n").map(s=>s.trim()).filter(Boolean)) {
    const fields = line.split(/[,，\s]+/);
    const [date,demand,receipt] = fields;
    if (fields.length!==3 || !/^\d+$/.test(demand) || !/^\d+$/.test(receipt) || overrides.has(date))
      throw Error("每行填写日期、需求、转可售量，同一天只填一次");
    overrides.set(date,[quantity(Number(demand)),quantity(Number(receipt))]);
  }
  const rows = Array.from({length:90},(_,index)=>{
    const date = new Date(base+index*86400000).toISOString().slice(0,10);
    const [demand,receipt] = overrides.get(date) || [daily,0];
    overrides.delete(date);
    const short = Math.max(0,demand-balance-receipt);
    balance = Math.max(0,balance+receipt-demand);
    return {date,demand,receipt,balance,short,low:balance<safety};
  });
  if (overrides.size) throw Error("调整日期须在起算日起 90 天内");
  return rows;
}
