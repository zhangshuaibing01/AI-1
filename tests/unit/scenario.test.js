import { it, expect } from "vitest";
import { profit, forecast } from "../../public/scenario-math.js";

const input = { price:20, cost:10, rate:10, units:10, spend:30, orders:3 };
it("deducts commission and advertising only once",()=>{
  expect(profit(input)).toMatchObject({ contribution:50, margin:25, cpa:10 });
  expect(profit(input).breakEven).toBeCloseTo(13/0.9);
});
it("does not invent missing costs or divide by zero",()=>{
  expect(()=>profit({...input,cost:null})).toThrow();
  expect(profit({...input,orders:0,rate:100})).toMatchObject({cpa:null,breakEven:null});
});
it("distinguishes sellout from unmet demand and credits released units only once",()=>{
  const rows=forecast("2028-02-28",2,2,1,"2028-03-01 3 6");
  expect(rows).toHaveLength(90);
  expect(rows[0]).toMatchObject({balance:0,short:0,low:true});
  expect(rows[1]).toMatchObject({date:"2028-02-29",short:2});
  expect(rows[2]).toMatchObject({balance:3,short:0});
  expect(rows[3].balance).toBe(1);
});
it("rejects invalid dates, duplicate releases and out-of-window entries",()=>{
  for(const line of ["2026-02-29 1 1","2026-02-02 1 1\n2026-02-02 2 2","2027-02-02 1 1"])
    expect(()=>forecast("2026-02-01",1,1,0,line)).toThrow();
});
