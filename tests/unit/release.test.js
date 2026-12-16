import {expect,it} from "vitest";
import {existsSync} from "node:fs";
import worker from "../../src/index";
it("retired preview URLs lead to the business application",async()=>{
  expect(existsSync("public/studio")).toBe(false);
  const read=path=>worker.fetch(new Request("https://ai-1.sorilo-uk.com"+path),{});
  const targets=["/#/overview","/products","/calendar","/products?view=competitors","/products?view=ads",
    "/products?view=profit","/products?view=inventory","/products?view=logs","/intel#tasks","/intel#knowledge","/intel#assistant","/#/integrations"];
  for(const [i,target] of targets.entries()){
    const response=await read("/studio/"+(i+1)+".html");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(target);
  }
  expect((await read("/studio/1.js")).status).toBe(410);
  expect((await read("/product.html?id=b")).headers.get("location")).toBe("/product?id=b");
});
