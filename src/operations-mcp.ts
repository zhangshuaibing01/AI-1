/**
 * AI-1 内部运营数据 MCP 工具：供豆包等已授权 AI 读取/写入 AI-1 自身管理数据。
 * 写入工具只操作 AI-1 D1，绝不转发领星或亚马逊写入请求。
 */
import * as ops from "./operations";
import type { Env } from "./types";

export interface InternalTool {
  name: string;
  description: string;
  kind: "read" | "write";
  inputSchema: Record<string, unknown>;
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });

export const INTERNAL_TOOLS: InternalTool[] = [
  {
    name: "ai1_product_search", description: "按人工品名、SKU、ASIN、FNSKU 搜索 AI-1 产品档案，可限定店铺。", kind: "read",
    inputSchema: obj({ q: { type: "string" }, store_id: { type: "string" }, limit: { type: "integer" } })
  },
  {
    name: "ai1_product_get", description: "读取单个产品的完整运营上下文：档案、父子、标签、指标、库存预测、价格计划、日志、竞品。", kind: "read",
    inputSchema: obj({ product_id: { type: "string" }, period_days: { type: "integer" } }, ["product_id"])
  },
  {
    name: "ai1_calendar_list", description: "查询指定日期范围的运营日历，含活动计划、价格计划、运营日志、库存预测与竞品活动。", kind: "read",
    inputSchema: obj({ from: { type: "string" }, to: { type: "string" }, store_id: { type: "string" }, product_id: { type: "string" }, types: { type: "array", items: { type: "string" } } }, ["from", "to"])
  },
  {
    name: "ai1_price_plans", description: "查询某产品的价格计划。", kind: "read",
    inputSchema: obj({ product_id: { type: "string" } }, ["product_id"])
  },
  {
    name: "ai1_operation_logs", description: "查询某产品（父体含子体）的人工运营日志。", kind: "read",
    inputSchema: obj({ product_id: { type: "string" }, limit: { type: "integer" } }, ["product_id"])
  },
  {
    name: "ai1_inventory_forecast", description: "查询产品当前可售库存、7/14/30 天销量与预计库存耗尽日期。", kind: "read",
    inputSchema: obj({ product_id: { type: "string" }, period_days: { type: "integer" } }, ["product_id"])
  },
  {
    name: "ai1_competitors", description: "查询某产品关联的竞品档案、最新价格与评分。", kind: "read",
    inputSchema: obj({ product_id: { type: "string" } }, ["product_id"])
  },
  {
    name: "ai1_competitor_history", description: "查询竞品历史价格、评分与活动记录。", kind: "read",
    inputSchema: obj({ competitor_id: { type: "string" }, days: { type: "integer" } }, ["competitor_id"])
  },
  {
    name: "ai1_keyword_observations", description: "查询关键词排名观察记录；无数据源时返回空并标注待接入。", kind: "read",
    inputSchema: obj({ asin: { type: "string" }, days: { type: "integer" } }, ["asin"])
  },
  {
    name: "ai1_product_update_name", description: "修改产品人工品名（只写 AI-1，不写领星/亚马逊）。", kind: "write",
    inputSchema: obj({ product_id: { type: "string" }, name: { type: "string" } }, ["product_id", "name"])
  },
  {
    name: "ai1_calendar_create", description: "创建运营活动计划（只写 AI-1 日历）。", kind: "write",
    inputSchema: obj({ store_id: { type: "string" }, product_id: { type: "string" }, title: { type: "string" }, event_type: { type: "string" }, start_date: { type: "string" }, end_date: { type: "string" }, notes: { type: "string" } }, ["product_id", "title", "start_date", "end_date"])
  },
  {
    name: "ai1_calendar_update", description: "修改运营活动计划或状态（只写 AI-1）。", kind: "write",
    inputSchema: obj({ id: { type: "string" }, title: { type: "string" }, start_date: { type: "string" }, end_date: { type: "string" }, status: { type: "string" }, actual_status: { type: "string" }, notes: { type: "string" } }, ["id"])
  },
  {
    name: "ai1_price_plan_create", description: "创建 AI-1 内部价格计划；不会修改亚马逊实际售价。", kind: "write",
    inputSchema: obj({ store_id: { type: "string" }, product_id: { type: "string" }, start_date: { type: "string" }, end_date: { type: "string" }, price: { type: "number" }, currency: { type: "string" }, price_type: { type: "string" }, notes: { type: "string" } }, ["product_id", "start_date", "end_date", "price"])
  },
  {
    name: "ai1_operation_log_create", description: "录入人工运营日志（只写 AI-1）。", kind: "write",
    inputSchema: obj({ store_id: { type: "string" }, product_id: { type: "string" }, title: { type: "string" }, op_type: { type: "string" }, op_at: { type: "string" }, description: { type: "string" }, reason: { type: "string" }, before_state: { type: "string" }, after_state: { type: "string" }, follow_up: { type: "string" } }, ["product_id", "title"])
  },
  {
    name: "ai1_competitor_add", description: "新增竞品 ASIN，可直接关联到自有产品。", kind: "write",
    inputSchema: obj({ asin: { type: "string" }, marketplace: { type: "string" }, note_name: { type: "string" }, product_id: { type: "string" }, store_id: { type: "string" }, note: { type: "string" } }, ["asin"])
  },
  {
    name: "ai1_competitor_link", description: "把已有竞品关联到自有产品。", kind: "write",
    inputSchema: obj({ product_id: { type: "string" }, store_id: { type: "string" }, competitor_id: { type: "string" }, note: { type: "string" } }, ["product_id", "competitor_id"])
  },
  {
    name: "ai1_competitor_unlink", description: "取消产品与竞品的关联，不删除竞品共享档案。", kind: "write",
    inputSchema: obj({ link_id: { type: "string" } }, ["link_id"])
  },
  {
    name: "ai1_competitor_note", description: "修改竞品备注名称。", kind: "write",
    inputSchema: obj({ competitor_id: { type: "string" }, note_name: { type: "string" } }, ["competitor_id", "note_name"])
  }
];

export function internalToolsFor(canRead: boolean, canWrite: boolean): InternalTool[] {
  return INTERNAL_TOOLS.filter((t) => (t.kind === "read" ? canRead : canWrite));
}

export function getInternalTool(name: string): InternalTool | undefined {
  return INTERNAL_TOOLS.find((t) => t.name === name);
}

export async function callInternalTool(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  const tool = getInternalTool(name);
  if (!tool) throw new Error("TOOL_NOT_FOUND");
  const s = (k: string) => (args[k] === undefined || args[k] === null ? "" : String(args[k]));
  const num = (k: string, d: number) => (args[k] === undefined ? d : Number(args[k]));

  switch (name) {
    case "ai1_product_search": {
      const q = s("q").trim();
      const storeId = s("store_id").trim();
      const limit = Math.min(100, Math.max(1, num("limit", 30)));
      const where = ["is_active = 1"];
      const binds: unknown[] = [];
      if (storeId) { where.push("store_id = ?"); binds.push(storeId); }
      if (q) {
        where.push("(display_name LIKE ? OR sku LIKE ? OR asin LIKE ? OR fnsku LIKE ?)");
        const like = `%${q}%`; binds.push(like, like, like, like);
      }
      const { results } = await env.DB.prepare(`SELECT id,store_id,node_type,parent_id,display_name,sku,asin,fnsku FROM product_catalog WHERE ${where.join(" AND ")} ORDER BY display_name IS NULL, display_name, asin LIMIT ?`)
        .bind(...binds, limit).all();
      return { items: results ?? [] };
    }
    case "ai1_product_get": {
      const detail = await ops.getProductDetail(env, s("product_id"), num("period_days", 14));
      if (!detail) throw new Error("PRODUCT_NOT_FOUND");
      return detail;
    }
    case "ai1_calendar_list": {
      return { items: await ops.listCalendar(env, { from: s("from"), to: s("to"), storeId: s("store_id") || undefined, productId: s("product_id") || undefined, types: Array.isArray(args.types) ? args.types.map(String) : undefined, includeCompetitor: true }) };
    }
    case "ai1_price_plans": {
      const { results } = await env.DB.prepare("SELECT * FROM product_price_plans WHERE product_id=? ORDER BY start_date").bind(s("product_id")).all();
      return { items: results ?? [] };
    }
    case "ai1_operation_logs": return { items: await ops.listLogs(env, s("product_id"), num("limit", 50)) };
    case "ai1_inventory_forecast": return await ops.computeForecast(env, s("product_id"), num("period_days", 14));
    case "ai1_competitors": return { items: await ops.listCompetitors(env, s("product_id")) };
    case "ai1_competitor_history": return await ops.competitorHistory(env, s("competitor_id"), num("days", 30));
    case "ai1_keyword_observations": {
      const items = await ops.listKeywordObservations(env, s("asin"), num("days", 30));
      return { items, source_status: "pending", message: items.length ? "" : "关键词数据源待接入，当前无观察记录" };
    }
    case "ai1_product_update_name": {
      await ops.updateDisplayName(env, s("product_id"), s("name"));
      return { updated: true };
    }
    case "ai1_calendar_create": {
      const id = await ops.createEvent(env, { store_id: s("store_id"), product_id: s("product_id"), title: s("title"), event_type: s("event_type") || "other", start_date: s("start_date"), end_date: s("end_date"), notes: s("notes") || undefined });
      return { id };
    }
    case "ai1_calendar_update": {
      const patch: Record<string, unknown> = {};
      for (const k of ["title", "start_date", "end_date", "status", "actual_status", "notes"]) if (args[k] !== undefined) patch[k] = args[k];
      await ops.updateEvent(env, s("id"), patch);
      return { updated: true };
    }
    case "ai1_price_plan_create": {
      const r = await ops.createPricePlan(env, { store_id: s("store_id"), product_id: s("product_id"), start_date: s("start_date"), end_date: s("end_date"), price: Number(args.price), currency: s("currency") || "USD", price_type: s("price_type") || "listing", notes: s("notes") || undefined });
      return r;
    }
    case "ai1_operation_log_create": {
      const id = await ops.createLog(env, { store_id: s("store_id"), product_id: s("product_id"), title: s("title"), op_type: s("op_type") || "other", op_at: s("op_at") || undefined, description: s("description") || undefined, reason: s("reason") || undefined, before_state: s("before_state") || undefined, after_state: s("after_state") || undefined, follow_up: s("follow_up") || undefined });
      return { id };
    }
    case "ai1_competitor_add": return await ops.addCompetitor(env, { asin: s("asin"), marketplace: s("marketplace") || undefined, note_name: s("note_name") || undefined, product_id: s("product_id") || undefined, store_id: s("store_id") || undefined, note: s("note") || undefined });
    case "ai1_competitor_link": return { link_id: await ops.linkCompetitor(env, s("product_id"), s("store_id"), s("competitor_id"), s("note") || undefined) };
    case "ai1_competitor_unlink": { await ops.unlinkCompetitor(env, s("link_id")); return { unlinked: true }; }
    case "ai1_competitor_note": { await ops.updateCompetitor(env, s("competitor_id"), { note_name: s("note_name") }); return { updated: true }; }
    default: throw new Error("TOOL_NOT_FOUND");
  }
}
