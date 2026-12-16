import {afterEach,expect,it,vi} from "vitest";
import {fetchLiveProduct} from "../../src/lingxing-live";
import {LINGXING_MCP_URL} from "../../src/config";
vi.mock("../../src/db",()=>({
  getIntegration:async()=>({id:"test",enabled:1}),
  getActiveCredential:async()=>({base_url:"https://openmcp.lingxing.com/mcp-servers/lingxing-mcp"})
}));
vi.mock("../../src/crypto",()=>({decryptSecret:async()=>"fixture"}));
afterEach(()=>vi.unstubAllGlobals());

for(const stream of [false,true]) it("maps three Lingxing reads via "+(stream?"SSE":"JSON"),async()=>{
  const rows={
    erp_listing:[
      {store_id:2,asin:"A",msku:"other",afn_fulfillable_quantity:99},
      {store_id:2,asin:"A",msku:"current",afn_fulfillable_quantity:0}
    ],
    query_product_performance_asin_lists:[
      {sid:3,asin:"A",volume:999},{sid:2,store_id:"2",asin:"A",volume:8}
    ],
    query_order_profit_list:[{price_list:[{sid:2,asin:"A"},{sid:"2",asin:"A"}],total_sum:{gross_profit:-5,currency_code:"GBP"}}]
  };
  const calls=[];
  vi.stubGlobal("fetch",async(url,init)=>{
    const request=JSON.parse(init.body);
    const {toolId}=request.params.arguments;
    calls.push([url,request.method,request.params.name,toolId]);
    const list=rows[toolId];
    const text=JSON.stringify({code:1,data:{data:{list,total:list.length}}});
    const rpc=JSON.stringify({jsonrpc:"2.0",id:1,result:{content:[{type:"text",text}]}});
    return new Response(stream?"event: message\ndata: "+rpc+"\n\n":rpc,{headers:{"content-type":stream?"text/event-stream":"application/json"}});
  });
  const read=()=>fetchLiveProduct({CREDENTIAL_MASTER_KEY:"fixture"},{productId:"p",storeId:"2",asin:"A",msku:"current",currency:"GBP",include:["listing","performance","profit"]});
  expect(await read()).toMatchObject({listing:{available_qty:0},performance:{units:8},profit:{gross_profit:-5,currency:"GBP"},completeness:"complete"});
  expect(calls).toEqual(Object.keys(rows).map(key=>[LINGXING_MCP_URL,"tools/call","action",key]));
  rows.query_order_profit_list[0].price_list[1].sid="3";
  expect(await read()).toMatchObject({profit:null,completeness:"partial",errors:[{section:"profit",code:"FIELD_INCOMPLETE"}]});
});
