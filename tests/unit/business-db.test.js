import {it, expect, beforeEach, afterEach} from "vitest";
const {DatabaseSync} = process.getBuiltinModule("node:sqlite");
import {readFileSync} from "node:fs";
import {createKnowledgeRule,checkRuleConstraints,recalcPlan,getPlan} from "../../src/intelligence";

let db;
const env = {DB:{
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {bind(...args) {
      return {
        first:()=>stmt.get(...args), all:()=>({results:stmt.all(...args)}),
        run:()=>stmt.run(...args)
      };
    }};
  },
  batch(items) {
    db.exec("BEGIN");
    try { items.forEach(i=>i.run()); db.exec("COMMIT"); }
    catch(e) { db.exec("ROLLBACK"); throw e; }
  }
}};
beforeEach(()=>{
  db=new DatabaseSync(":memory:");
  db.exec(readFileSync("05_DATA/migrations/0009_intelligence_center.sql","utf8"));
});
afterEach(()=>db.close());

it("uses only published rules for this site, product, version and period",async()=>{
  db.exec(`INSERT INTO knowledge_documents(id,title,category,body,status,version,created_at,updated_at)
    VALUES ('d','test','price','test','draft',2,'','')`);
  await createKnowledgeRule(env,{doc_id:'d',site:'UK',product_id:'p',action_json:{max_discount:10}});
  const check=async(productId='p',site='UK')=>
    (await checkRuleConstraints(env,{site,productId,discountPct:20})).violations.length;
  expect(await check()).toBe(0);
  db.exec("UPDATE knowledge_documents SET status='published'");
  expect(await check()).toBe(1);
  expect(await check('other')).toBe(0);
  expect(await check('p','US')).toBe(0);
  db.exec("UPDATE knowledge_rules SET effective_to='2001-01-01'");
  expect(await check()).toBe(0);
  db.exec("UPDATE knowledge_rules SET effective_to=NULL; UPDATE knowledge_documents SET version=3");
  expect(await check()).toBe(0);
});

it("recalculates future pending prices only and rolls back a failed new version",async()=>{
  db.exec(`CREATE TABLE product_catalog(id TEXT, store_id TEXT, is_active INTEGER);
    INSERT INTO product_catalog VALUES ('p','s',1);
    INSERT INTO ai_plan_versions(id,product_id,store_id,title,reference_price,created_at)
      VALUES ('v','p','s','test',100,'');`);
  for(const [id,date,status] of [['a','2000-01-01','pending'],['b','2099-02-01','written'],['c','2099-01-01','pending']]){
    db.prepare("INSERT INTO ai_plan_items(id,plan_id,phase,item_type,title,start_date,price,status,created_at) VALUES (?,'v','test','price','test',?,80,?,'')").run(id,date,status);
  }
  const result=await recalcPlan(env,'v',50);
  expect((await getPlan(env,result.plan_id)).items).toMatchObject([{price:40,start_date:'2099-01-01'}]);
  expect((await getPlan(env,'v')).items).toHaveLength(3);
  db.exec("CREATE TRIGGER reject_dependency BEFORE INSERT ON plan_dependencies BEGIN SELECT RAISE(ABORT,'rollback'); END");
  await expect(recalcPlan(env,'v',60)).rejects.toThrow('rollback');
  expect(db.prepare("SELECT COUNT(*) n FROM ai_plan_versions").get().n).toBe(2);
});

it("keeps children in the same shop and integration and refuses mismatched log writes",async()=>{
  const {listChildren}=await import("../../src/products");
  const {createLog}=await import("../../src/operations");
  db.exec(readFileSync("05_DATA/migrations/0006_product_catalog.sql","utf8"));
  for(const [id,store,key] of [['parent','1','k'],['ok','1','k'],['wrong','2','k'],['other','1','z']]){
    db.prepare("INSERT INTO product_catalog(id,store_id,integration_key,node_type,parent_id,record_key,first_seen_at,last_seen_at) VALUES (?,?,?,?,?,?,'','')")
      .run(id,store,key,id==='parent'?'parent':'child',id==='parent'?null:'parent',id);
  }
  expect(await listChildren(env,'parent',0,50)).toMatchObject({total:1,items:[{id:'ok'}]});
  await expect(createLog(env,{product_id:'ok',store_id:'2',title:'test'})).rejects.toThrow('PRODUCT_STORE_MISMATCH');
});

it("deduplicates the planned slot, recovers expired work and advances after a failed attempt",async()=>{
  const {runDueTasks,runTask}=await import("../../src/intelligence");
  const slot="2025-01-01T00:00:00.000Z";
  db.prepare("INSERT INTO ai_tasks(id,name,task_type,trigger_mode,next_run_at,created_at,updated_at) VALUES ('t','test','sync_product','schedule',?,'','')").run(slot);
  const key=JSON.stringify(["t",null,null,null,null,slot]);
  db.prepare("INSERT INTO ai_task_runs(id,task_id,run_key,trigger_source,status,started_at) VALUES ('old','t',?,'schedule','running',?)").run(key,new Date().toISOString());
  expect(await runDueTasks(env)).toEqual({ran:0,skipped:1});
  db.prepare("UPDATE ai_task_runs SET started_at=?").run(slot);
  expect(await runDueTasks(env)).toEqual({ran:1,skipped:0});
  expect(db.prepare("SELECT error FROM ai_task_runs WHERE id='old'").get().error).toBe("LEASE_EXPIRED");
  expect(db.prepare("SELECT error FROM ai_task_runs WHERE run_key=?").get(key).error).toBe("PRODUCT_REQUIRED");
  expect(await runTask(env,'t','schedule',slot)).toMatchObject({skipped:true});
  expect(await runDueTasks(env)).toEqual({ran:0,skipped:0});
});
