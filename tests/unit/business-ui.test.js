import {beforeAll,afterAll,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {chromium} from "playwright-core";

const enabled = process.env.CHROME_BIN || process.env.GITHUB_ACTIONS;
let browser;
beforeAll(async()=>{
  if (enabled) browser=await chromium.launch({executablePath:process.env.CHROME_BIN || "/usr/bin/google-chrome",chromiumSandbox:true});
},60000);
afterAll(async()=>{await browser?.close();});

for (const width of [1440,390]) it.skipIf(!enabled)("product workflow at "+width,async()=>{
  const page=await browser.newPage({viewport:{width,height:900}});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const stores=["a","b"].map((store_id,i)=>({store_id,store_name:store_id,product_count:1,marketplace_id:i?"UK":"US",country_code:i?"GB":"US"}));
  const item=store_id=>({store_id,sku:"SKU-"+store_id,id:store_id,asin:"same",node_type:"standalone"});
  let release, started;
  const wait=new Promise(resolve=>release=resolve);
  const firstRequest=new Promise(resolve=>started=resolve);
  const writes=[];
  let reads=0;
  await page.route("**/*",async route=>{
    const req=route.request();
    const url=new URL(req.url()), path=url.pathname;
    if (req.method()!=="GET") writes.push(path);
    if (/^\/(products?\.(js|html)|workspace\.js|scenario-math\.js|styles\.css|page-shell\.(js|css)|product-catalog\.js|page-workspaces\.js|product-context\.js|data-status\.js|integrations-sections\.js)$/.test(path)) {
      return route.fulfill({body:readFileSync("public"+path),contentType:path.endsWith("js")?"text/javascript":path.endsWith("css")?"text/css":"text/html; charset=utf-8"});
    }
    let json={stores,items:[],forecast:{}};
    if (path==="/api/session") json={success:true,csrf_token:"test",expires_at:"2030-01-01T00:00:00Z"};
    if (path==="/api/models/identity/audit") json={success:true,mapped:stores.map(x=>({integration_key:"lingxing",store_id:x.store_id,entity_ids:["ent_"+x.store_id]})),unmapped:[]};
    if (path==="/api/products") {
      const store=url.searchParams.get("store_id");
      if (store==="a") { started(); await wait; }
      json={items:[item(store)],total:1};
    }
    if (path==="/api/operations/product/b") json={detail:{product:item("b")}};
    if (path==="/api/intel/live/product") {
      reads++;
      json={snapshot:{product_id:"b",store_id:reads===1?"b":"a",asin:"SAME",source:"lingxing-mcp",
        fetched_at:"2026-01-01T00:00:00Z",listing:{store_id:"b",asin:"SAME",msku:"SKU-b",available_qty:42},
        performance:{units:0,sessions:20},profit:null,errors:[{section:"profit",message:"无法匹配"}]}};
    }
    return route.fulfill({json});
  });
  try {
    await page.goto("http://127.0.0.1/products.html");
    await page.waitForSelector("#ps-store-select option[value='a']", { state: "attached" });
    expect(await page.locator(".ps-nav-item[data-page-id]").count()).toBe(12);
    // 新规范：不默认选择店铺，由顶部工作栏/授权范围驱动。
    const responseA=page.waitForResponse(r=>r.url().includes("/api/products?") && r.url().includes("store_id=a"));
    await page.selectOption("#ps-store-select", "a");
    await firstRequest;
    await page.selectOption("#ps-store-select", "b");
    await page.waitForSelector('[data-id="b"]');
    release();
    await (await responseA).finished();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    expect(await page.textContent("#rows")).toContain("SKU-b");
    expect(await page.textContent("#rows")).not.toContain("SKU-a");
    await page.goto("http://127.0.0.1/product.html?id=b&view=ads");
    await page.waitForSelector("#tab-ads.show");
    await page.click('[data-tab="profile"]');
    await page.waitForSelector("#read-live:enabled");
    expect(reads).toBe(0);
    await page.click("#read-live");
    await page.waitForSelector("#live-cards .card");
    expect(await page.locator("#live-cards .v").allTextContents()).toEqual(["42","0","20","数据不足"]);
    expect(await page.textContent("#live-status")).toContain("无法匹配");
    await page.click("#read-live");
    await page.waitForSelector("#read-live:enabled");
    expect(await page.textContent("#live-status")).toContain("身份不符");
    expect(await page.textContent("#live-cards")).toBe("");
    await page.click('[data-tab="profit"]');
    async function calculate(id,fields) {
      for(const [key,value] of Object.entries(fields)) await page.fill('#'+id+' [name='+key+']',String(value));
      await page.click('#'+id+' button[type=submit]');
      return page.textContent('#'+id+' [aria-live]');
    }
    expect(await calculate("pricing",{price:20,cost:10,rate:10,units:10,spend:30,orders:0})).toContain("贡献利润 50.00");
    await page.click('#pricing button[type=button]');
    expect(await calculate("pricing",{price:21})).toContain("贡献利润 59.00");
    expect(await page.textContent("#pricing")).toContain("贡献利润 50.00");
    await page.click('[data-tab="inventory"]');
    expect(await calculate("projection",{start:"2027-01-01",opening:10,daily:5,safety:1,changes:"2027-01-03,5,5"})).toContain("首次需求未满足 2027-01-04");
    expect(await page.locator("#projection tbody tr").count()).toBe(90);
    expect(errors).toEqual([]);
    expect(writes).toEqual([]);
  } finally {release();await page.close();}
},30000);
