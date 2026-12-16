import {afterEach, expect, it, vi} from "vitest";
import {handleIntelligenceApi} from "../../src/intelligence-api";
import * as live from "../../src/lingxing-live";

afterEach(()=>vi.restoreAllMocks());
const url=new URL("https://example.invalid/api/intel/live/test-listings");
const ids=["pc_a","pc_b","pc_c"];
function probe(env,values=ids) {
  return handleIntelligenceApi(new Request(url,{method:"POST",body:JSON.stringify({ids:values})}),env,url);
}

it("does not expose the test endpoint in production or unconfigured environments",async()=>{
  for (const env of [{},{APP_ENV:"production"}]) expect((await probe(env)).status).toBe(404);
});

it("validates two shops and three seller SKUs before returning aggregate coverage",async()=>{
  const env={APP_ENV:"test",DB:{prepare(sql){
    return {bind(id){return {first(){
      return sql.includes("product_catalog") ? {store_id:id==="pc_c"?"2":"1",sku:id,asin:"A"} : {country_code:"UK"};
    }}}};
  }}};
  const listing=vi.spyOn(live,"fetchListing").mockImplementation(async(_env,_store,_asin,msku)=>({ok:true,data:{msku}}));
  const performance=vi.spyOn(live,"fetchPerformance").mockResolvedValue({ok:true,data:{units:0}});
  const profit=vi.spyOn(live,"fetchProfit").mockResolvedValueOnce({ok:false,data:null}).mockResolvedValue({ok:true,data:{gross_profit:0}});
  expect((await probe(env,["pc_a","pc_c","pc_b"])).status).toBe(400);
  expect(listing).not.toHaveBeenCalled();
  const result=await (await probe(env)).json();
  expect(result.coverage).toEqual({listing:[true,true,true],stores:[
    {performance:true,profit:false},{performance:true,profit:true}],matched:false});
  expect(performance).toHaveBeenCalledTimes(2);
  expect(profit).toHaveBeenCalledTimes(2);
  expect(listing).toHaveBeenCalledTimes(3);
});
