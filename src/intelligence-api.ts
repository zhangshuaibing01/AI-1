/**
 * P06-001 AI 智能运营中枢 API（管理员会话 + CSRF + 同源校验由 api.ts 统一处理）。
 */
import * as intel from "./intelligence";
import type { Env } from "./types";
import { guardProductScope, guardStoreScope } from "./scope-auth";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const ok = (data: Record<string, unknown>) => json({ success: true, ...data });
const fail = (status: number, code: string, message: string) => json({ success: false, code, message }, status);
async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  try { const b = await request.json(); return b && typeof b === "object" ? (b as Record<string, unknown>) : {}; }
  catch { throw new Error("BAD_JSON"); }
}

export async function handleIntelligenceApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const q = url.searchParams;
  try {
    if (path === "/api/intel/overview" && method === "GET") {
      const businessDay = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
      const start = Date.parse(businessDay + "T00:00:00+08:00");
      const [t, i, f, p, d] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) n FROM ai_tasks").first<{ n: number }>(),
        env.DB.prepare("SELECT COUNT(*) n FROM inspection_items WHERE enabled=1").first<{ n: number }>(),
        env.DB.prepare("SELECT COUNT(*) n FROM inspection_findings WHERE checked_at>=? AND checked_at<?").bind(new Date(start).toISOString(), new Date(start + 86400000).toISOString()).first<{ n: number }>(),
        env.DB.prepare("SELECT COUNT(*) n FROM ai_plan_versions WHERE status IN ('draft','partial')").first<{ n: number }>(),
        env.DB.prepare("SELECT COUNT(*) n FROM knowledge_documents WHERE status='published'").first<{ n: number }>()
      ]);
      return ok({ business_day: businessDay, timezone: "Asia/Shanghai", tasks: t?.n || 0, inspections: i?.n || 0, findings_today: f?.n || 0, plans_open: p?.n || 0, knowledge_published: d?.n || 0, task_types: intel.TASK_TYPES, results: intel.INSPECTION_RESULTS, categories: intel.KNOWLEDGE_CATEGORIES });
    }

    if (path === "/api/intel/products" && method === "GET") {
      const scStore = String(q.get("store_id") || request.headers.get("x-ai1-store-id") || "").trim();
      if (!scStore) return fail(403, "STORE_REQUIRED", "请先选择已授权店铺与业务主体");
      const sb = await guardStoreScope(env, request, { store_id: scStore });
      if (sb) return sb;
      const kw = (q.get("q") || "").trim(); const like = `%${kw}%`;
      const { results } = await env.DB.prepare(
        `SELECT id,store_id,node_type,display_name,sku,asin,fnsku FROM product_catalog WHERE is_active=1 AND store_id = ?${kw ? " AND (display_name LIKE ? OR sku LIKE ? OR asin LIKE ? OR fnsku LIKE ?)" : ""} ORDER BY display_name IS NULL, display_name, asin LIMIT 80`
      ).bind(scStore, ...(kw ? [like, like, like, like] : [])).all();
      return ok({ items: results ?? [] });
    }

    if (path === "/api/intel/tasks" && method === "GET") return ok({ tasks: await intel.listTasks(env) });
    if (path === "/api/intel/tasks" && method === "POST") {
      const b = await bodyOf(request);
      if (!String(b.name || "").trim() || !String(b.task_type || "").trim()) return fail(400, "INVALID_TASK", "任务名称和类型必填");
      return ok({ id: await intel.createTask(env, b as unknown as intel.TaskInput) });
    }
    const taskMatch = path.match(/^\/api\/intel\/tasks\/([A-Za-z0-9_]+)$/);
    if (taskMatch && (method === "PATCH" || method === "PUT")) { await intel.updateTask(env, taskMatch[1], await bodyOf(request)); return ok({ updated: true }); }
    if (taskMatch && method === "DELETE") {
      const t = await intel.getTask(env, taskMatch[1]);
      if (!t) return fail(404, "TASK_NOT_FOUND", "任务不存在");
      await env.DB.prepare("DELETE FROM ai_tasks WHERE id=?").bind(taskMatch[1]).run();
      return ok({ deleted: true });
    }
    const runMatch = path.match(/^\/api\/intel\/tasks\/([A-Za-z0-9_]+)\/run$/);
    if (runMatch && method === "POST") return ok({ run: await intel.runTask(env, runMatch[1], "manual") });
    if (path === "/api/intel/task-runs" && method === "GET") return ok({ runs: await intel.listTaskRuns(env, q.get("task_id") || undefined, Number(q.get("limit") || 100)) });

    if (path === "/api/intel/sources" && method === "GET") return ok({ items: await intel.listDataSources(env) });
    if (path === "/api/intel/inspections" && method === "GET") return ok({ items: await intel.listInspectionItems(env) });
    if (path === "/api/intel/inspections" && method === "POST") {
      const b = await bodyOf(request);
      if (!String(b.name || "").trim()) return fail(400, "NAME_REQUIRED", "巡检名称必填");
      return ok({ id: await intel.createInspectionItem(env, b) });
    }
    const inspMatch = path.match(/^\/api\/intel\/inspections\/([A-Za-z0-9_]+)$/);
    if (inspMatch && (method === "PATCH" || method === "PUT")) { await intel.updateInspectionItem(env, inspMatch[1], await bodyOf(request)); return ok({ updated: true }); }
    if (path === "/api/intel/inspections/run" && method === "POST") {
      const b = await bodyOf(request);
      const result = await intel.runInspection(env, { itemKey: b.item_key ? String(b.item_key) : undefined, itemId: b.item_id ? String(b.item_id) : undefined, taskId: b.task_id ? String(b.task_id) : undefined, productId: b.product_id ? String(b.product_id) : undefined, storeId: b.store_id ? String(b.store_id) : undefined });
      return ok({ result });
    }
    if (path === "/api/intel/findings" && method === "GET") {
      return ok({ findings: await intel.listFindings(env, { limit: Number(q.get("limit") || 100), productId: q.get("product_id") || undefined, result: q.get("result") || undefined, itemId: q.get("item_id") || undefined }) });
    }

    if (path === "/api/intel/knowledge" && method === "GET") return ok({ documents: await intel.listKnowledgeDocs(env, { category: q.get("category") || undefined, status: q.get("status") || undefined, q: q.get("q") || undefined }) });
    if (path === "/api/intel/knowledge" && method === "POST") {
      const b = await bodyOf(request);
      return ok({ id: await intel.createKnowledgeDoc(env, b) });
    }
    if (path === "/api/intel/knowledge/search" && method === "GET") return ok({ search: await intel.searchKnowledge(env, q.get("q") || "", { site: q.get("site") || undefined, productId: q.get("product_id") || undefined, limit: Number(q.get("limit") || 8) }) });
    if (path === "/api/intel/knowledge/rules" && method === "GET") return ok({ rules: await intel.listKnowledgeRules(env) });
    if (path === "/api/intel/knowledge/rules" && method === "POST") return ok({ id: await intel.createKnowledgeRule(env, await bodyOf(request)) });
    if (path === "/api/intel/knowledge/conflicts" && method === "GET") return ok({ conflicts: await intel.knowledgeConflicts(env, { productId: q.get("product_id") || undefined, site: q.get("site") || undefined, activityType: q.get("activity") || undefined }) });
    const docMatch = path.match(/^\/api\/intel\/knowledge\/([A-Za-z0-9_]+)$/);
    if (docMatch && method === "GET") {
      const doc = await intel.getKnowledgeDoc(env, docMatch[1]);
      return doc ? ok({ document: doc }) : fail(404, "DOC_NOT_FOUND", "知识文档不存在");
    }
    if (docMatch && (method === "PATCH" || method === "PUT")) { await intel.updateKnowledgeDoc(env, docMatch[1], await bodyOf(request)); return ok({ updated: true }); }
    const publishMatch = path.match(/^\/api\/intel\/knowledge\/([A-Za-z0-9_]+)\/publish$/);
    if (publishMatch && method === "POST") { await intel.updateKnowledgeDoc(env, publishMatch[1], { status: "published", change_note: "发布" }); return ok({ published: true }); }

    if (path === "/api/intel/assistant/sessions" && method === "GET") return ok({ sessions: await intel.listSessions(env) });
    const sessMatch = path.match(/^\/api\/intel\/assistant\/sessions\/([A-Za-z0-9_]+)\/messages$/);
    if (sessMatch && method === "GET") return ok({ messages: await intel.getSessionMessages(env, sessMatch[1]) });
    if (path === "/api/intel/assistant/chat" && method === "POST") {
      const b = await bodyOf(request);
      if (!String(b.message || "").trim()) return fail(400, "MESSAGE_REQUIRED", "请输入运营需求");
      return ok({ result: await intel.assistantChat(env, b as unknown as intel.AssistantInput) });
    }
    if (path === "/api/intel/assistant/task/confirm" && method === "POST") {
      const b = await bodyOf(request);
      const sessionId = String(b.session_id || "").trim();
      if (!sessionId) return fail(400, "SESSION_REQUIRED", "缺少会话");
      return ok({ result: await intel.confirmTaskPreview(env, sessionId) });
    }
    const sessDetail = path.match(/^\/api\/intel\/assistant\/sessions\/([A-Za-z0-9_]+)$/);
    if (sessDetail && method === "GET") {
      const messages = await intel.getSessionMessages(env, sessDetail[1]);
      const sessions = await intel.listSessions(env, 200);
      const session = sessions.find((x) => String(x.id) === sessDetail[1]) || null;
      return session ? ok({ session, messages }) : fail(404, "SESSION_NOT_FOUND", "会话不存在");
    }

    if (path === "/api/intel/live/test-listings" && method === "POST" && env.APP_ENV === "test") {
      const body = await bodyOf(request);
      if (!Array.isArray(body.ids) || body.ids.length !== 3 || body.ids.some(id => typeof id !== "string" || !/^pc_[a-z0-9_]{1,64}$/.test(id))) {
        return fail(400,"TEST_PRODUCTS_INVALID","请提供三个测试商品编号");
      }
      return ok({ coverage: await intel.verifyTestListings(env, body.ids) });
    }
    if (path === "/api/intel/live/product" && method === "GET") {
      const pid = String(q.get("product_id") || "").trim();
      if (!pid) return fail(400, "PRODUCT_REQUIRED", "缺少产品");
      const pg = await guardProductScope(env, request, pid);
      if (pg.blocked) return pg.blocked;
      const include = (q.get("include") || "").split(",").map((x) => x.trim()).filter(Boolean);
      const snap = await intel.fetchLiveForProduct(env, pid, include.length ? include : undefined);
      return snap ? ok({ snapshot: snap }) : fail(404, "PRODUCT_OR_ASIN_NOT_FOUND", "产品或 ASIN 不存在");
    }
    if (path === "/api/intel/plans" && method === "GET") {
      if (q.get("product_id")) { const pb = await guardProductScope(env, request, q.get("product_id") as string); if (pb.blocked) return pb.blocked; }
      return ok({ plans: await intel.listPlans(env, q.get("product_id") || undefined) });
    }
    const planMatch = path.match(/^\/api\/intel\/plans\/([A-Za-z0-9_]+)$/);
    if (planMatch && method === "GET") {
      const plan = await intel.getPlan(env, planMatch[1]);
      if (!plan) return fail(404, "PLAN_NOT_FOUND", "计划不存在");
      const pid = String((plan as any).product_id || (plan as any).plan?.product_id || "");
      if (pid) { const pb = await guardProductScope(env, request, pid); if (pb.blocked) return pb.blocked; }
      return ok({ plan });
    }
    const confirmMatch = path.match(/^\/api\/intel\/plans\/([A-Za-z0-9_]+)\/confirm$/);
    if (confirmMatch && method === "POST") return ok({ result: await intel.confirmPlan(env, confirmMatch[1]) });
    const recalcMatch = path.match(/^\/api\/intel\/plans\/([A-Za-z0-9_]+)\/recalc$/);
    if (recalcMatch && method === "POST") {
      const b = await bodyOf(request);
      const price = Number(b.new_reference_price);
      if (!(price > 0)) return fail(400, "REFERENCE_INVALID", "新参考价必须大于 0");
      return ok({ result: await intel.recalcPlan(env, recalcMatch[1], price, String(b.reason || "参考价变化")) });
    }

    return fail(404, "NOT_FOUND", "接口不存在");
  } catch (e) {
    const msg = e instanceof Error ? e.message : "INTEL_FAILED";
    const code = msg.includes("REQUIRED") || msg.includes("INVALID") ? 400 : msg.includes("NOT_FOUND") ? 404 : 500;
    return fail(code, "INTEL_ERROR", msg);
  }
}
