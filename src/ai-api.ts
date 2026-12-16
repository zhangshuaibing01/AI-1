/**
 * AI 智能账号管理中心 API（需管理员会话，由 api.ts 统一鉴权后调用）。
 * 权限模型只有 Read / Write 两个开关，不按业务类别或工具逐个授权。
 */

import { getIntegration } from "./db";
import * as aiDb from "./ai-db";
import { syncRegistryFromProfile } from "./gateway";
import type { Env } from "./types";

const PLATFORMS = [
  {
    id: "doubao",
    name: "豆包",
    auth_mode: "自定义连接器（HTTP + 自定义 Header）",
    capability: "available",
    note: "豆包工作「插件 → 新建自定义连接器」支持 HTTP 远程 MCP，填 AI-1 地址与 Authorization 请求头；首次连接由你在豆包客户端完成。",
    docs: "https://www.doubao.com/work/docs/zh-cn/articles/705018132598-plugins"
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    auth_mode: "DeepSeek Harness（dsh-mcp-client，Streamable HTTP）",
    capability: "cloud_limited",
    note: "官方 Harness 支持 MCP 客户端与 DeepSeek 账号登录模型，但需在本机 / 桌面端运行（Node/Electron），官方暂无云端托管；纯云端账号接入受限。",
    docs: "https://github.com/deepseek-ai/deepseek-harness"
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    auth_mode: "待评估（官方远程 MCP / 连接器）",
    capability: "unverified",
    note: "尚未验证官方账号级远程 MCP 接入能力，仅登记扩展位，不代表已支持。",
    docs: ""
  },
  {
    id: "claude",
    name: "Claude",
    auth_mode: "待评估（官方远程 MCP / 连接器）",
    capability: "unverified",
    note: "尚未验证官方账号级远程 MCP 接入能力，仅登记扩展位，不代表已支持。",
    docs: ""
  },
  {
    id: "gemini",
    name: "Gemini",
    auth_mode: "待评估（官方远程 MCP / 连接器）",
    capability: "unverified",
    note: "尚未验证官方账号级远程 MCP 接入能力，仅登记扩展位，不代表已支持。",
    docs: ""
  },
  {
    id: "other",
    name: "其他 AI",
    auth_mode: "标准 MCP Streamable HTTP + Bearer",
    capability: "generic",
    note: "任何支持远程 MCP 与自定义请求头的客户端均可接入，使用 AI-1 生成的独立令牌。",
    docs: ""
  }
];

const STATUS_LABELS: Record<string, string> = {
  pending_authorization: "待用户授权",
  authorized: "已授权，待连接",
  mcp_connected: "MCP 已连接",
  data_verified: "真实数据调用已验证",
  expired: "授权过期",
  revoked: "授权撤销",
  error: "连接异常",
  disabled: "已停用"
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

const ok = (data: Record<string, unknown>) => json({ success: true, ...data });
const fail = (status: number, code: string, message: string, extra?: Record<string, unknown>) =>
  json({ success: false, code, message, ...(extra || {}) }, status);

function publicAccount(row: aiDb.AiAccountRow) {
  return {
    id: row.id,
    platform: row.platform,
    label: row.label,
    note: row.note,
    auth_mode: row.auth_mode,
    status: row.status,
    status_label: STATUS_LABELS[row.status] || row.status,
    can_read: row.can_read === 1,
    can_write: row.can_write === 1,
    authorized_at: row.authorized_at,
    last_used_at: row.last_used_at,
    last_error: row.last_error,
    created_at: row.created_at
  };
}

export async function handleAiApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  /* 平台目录与网关概览 */
  if (path === "/api/ai/overview" && method === "GET") {
    const model = await getIntegration(env.DB,"ai-models");
    const accounts = await aiDb.listAiAccounts(env.DB);
    const tools = await aiDb.listToolRegistry(env.DB);
    const logs = await aiDb.listCallLogs(env.DB, 5);
    const counts = { read: 0, write: 0, unknown: 0 };
    for (const t of tools) {
      if (t.kind === "read") counts.read += 1;
      else if (t.kind === "write" || t.kind === "mixed") counts.write += 1;
      else counts.unknown += 1;
    }
    return ok({
      gateway: {
        url: `${url.origin}/mcp`,
        header: "Authorization: Bearer <AI-1 连接令牌>",
        protocol: "MCP Streamable HTTP / JSON-RPC 2.0",
        token_days: 90
      },
      platforms: PLATFORMS,
      builtin_model: {
        status: model?.status ?? "unconfigured",
        adapter: model?.adapter ?? "unsupported",
        last_checked_at: model?.last_checked_at ?? null
      },
      counts: {
        accounts: accounts.length,
        active: accounts.filter((a) => a.status !== "disabled" && a.status !== "revoked").length,
        tools_read: counts.read,
        tools_write: counts.write,
        tools_unknown: counts.unknown
      },
      recent_logs: logs
    });
  }

  /* 账号列表 */
  if (path === "/api/ai/accounts" && method === "GET") {
    const rows = await aiDb.listAiAccounts(env.DB);
    return ok({ accounts: rows.map(publicAccount) });
  }

  /* 新建账号 */
  if (path === "/api/ai/accounts" && method === "POST") {
    let body: { platform?: string; label?: string; note?: string; auth_mode?: string };
    try {
      body = await request.json();
    } catch {
      return fail(400, "BAD_JSON", "请求体不是合法 JSON");
    }
    const platform = (body.platform || "").trim();
    if (!PLATFORMS.some((p) => p.id === platform)) return fail(400, "BAD_PLATFORM", "平台不在支持列表内");
    const label = (body.label || "").trim().slice(0, 60);
    if (!label) return fail(400, "BAD_LABEL", "请填写账号备注");
    const row = await aiDb.createAiAccount(env.DB, {
      platform,
      label,
      note: (body.note || "").slice(0, 200) || undefined,
      authMode: body.auth_mode
    });
    return ok({ account: publicAccount(row) });
  }

  /* 账号详情 / 更新 / 动作 */
  const match = path.match(/^\/api\/ai\/accounts\/([A-Za-z0-9-]+)(?:\/(token|revoke|enable|disable|logs))?$/);
  if (match) {
    const id = match[1];
    const action = match[2] || "";
    const account = await aiDb.getAiAccount(env.DB, id);
    if (!account) return fail(404, "NOT_FOUND", "账号不存在");

    if (!action && method === "GET") {
      const tokens = await aiDb.listAiTokens(env.DB, id);
      return ok({
        account: publicAccount(account),
        tokens: tokens.map((t) => ({
          id: t.id,
          prefix: t.prefix,
          created_at: t.created_at,
          expires_at: t.expires_at,
          revoked_at: t.revoked_at,
          last_used_at: t.last_used_at
        })),
        logs: await aiDb.listCallLogs(env.DB, 20, id)
      });
    }

    if (!action && (method === "PATCH" || method === "PUT")) {
      let body: { label?: string; note?: string; can_read?: boolean; can_write?: boolean };
      try {
        body = await request.json();
      } catch {
        return fail(400, "BAD_JSON", "请求体不是合法 JSON");
      }
      const fields: Parameters<typeof aiDb.updateAiAccount>[2] = {};
      if (typeof body.label === "string") fields.label = body.label.trim().slice(0, 60);
      if (typeof body.note === "string") fields.note = body.note.slice(0, 200);
      if (typeof body.can_read === "boolean") fields.can_read = body.can_read ? 1 : 0;
      if (typeof body.can_write === "boolean") fields.can_write = body.can_write ? 1 : 0;
      if (account.status === "revoked" && (fields.can_read === 1 || fields.can_write === 1)) {
        return fail(409, "REVOKED", "授权已撤销，请先重新连接账号再开启权限");
      }
      await aiDb.updateAiAccount(env.DB, id, fields);
      const fresh = await aiDb.getAiAccount(env.DB, id);
      return ok({ account: publicAccount(fresh!) });
    }

    if (action === "token" && method === "POST") {
      if (account.status === "revoked" || account.status === "disabled") {
        return fail(409, "ACCOUNT_INACTIVE", "账号已停用或撤销，请先启用或重新连接");
      }
      const issued = await aiDb.issueAiToken(env.DB, env, id);
      await aiDb.updateAiAccount(env.DB, id, {
        status: account.status === "data_verified" ? account.status : "authorized",
        authorized_at: account.authorized_at ?? new Date().toISOString()
      });
      return ok({
        token: issued.token,
        token_id: issued.row.id,
        prefix: issued.row.prefix,
        expires_at: issued.row.expires_at,
        connect: {
          url: `${url.origin}/mcp`,
          transport: "Streamable HTTP",
          headers: { Authorization: `Bearer ${issued.token}` }
        },
        warning: "令牌仅在本次显示一次，请立即填入豆包或其他 MCP 客户端；AI-1 不保存明文。"
      });
    }

    if (action === "revoke" && method === "POST") {
      await aiDb.revokeAiTokens(env.DB, id);
      await aiDb.updateAiAccount(env.DB, id, { status: "revoked", can_read: 0, can_write: 0 });
      return ok({ revoked: true });
    }

    if (action === "disable" && method === "POST") {
      await aiDb.updateAiAccount(env.DB, id, { status: "disabled" });
      return ok({ disabled: true });
    }

    if (action === "enable" && method === "POST") {
      await aiDb.updateAiAccount(env.DB, id, { status: account.status === "disabled" ? "mcp_connected" : account.status });
      return ok({ enabled: true });
    }

    if (action === "logs" && method === "GET") {
      return ok({ logs: await aiDb.listCallLogs(env.DB, 50, id) });
    }

    return fail(405, "METHOD_NOT_ALLOWED", "不支持的账号操作");
  }

  /* 全局调用审计 */
  if (path === "/api/ai/logs" && method === "GET") {
    const limit = Number(url.searchParams.get("limit") || 50);
    return ok({ logs: await aiDb.listCallLogs(env.DB, Number.isFinite(limit) ? limit : 50) });
  }

  /* 工具注册表 */
  if (path === "/api/ai/tools" && method === "GET") {
    const rows = await aiDb.listToolRegistry(env.DB);
    return ok({
      tools: rows.map((t) => ({
        id: t.id,
        integration_key: t.integration_key,
        name: t.exposed_name,
        upstream_name: t.upstream_name,
        description: t.description,
        kind: t.kind,
        available: t.available === 1,
        behavior_verified: t.behavior_verified === 1,
        last_seen_at: t.last_seen_at
      }))
    });
  }

  if (path === "/api/ai/tools/sync" && method === "POST") {
    const result = await syncRegistryFromProfile(env);
    return ok({ sync: result });
  }

  /* 连接配置（不含令牌明文） */
  if (path === "/api/ai/connect-info" && method === "GET") {
    return ok({
      url: `${url.origin}/mcp`,
      transport: "Streamable HTTP",
      header_name: "Authorization",
      header_value_format: "Bearer <AI-1 连接令牌>",
      note: "令牌在「AI 智能账号」页面点击『生成连接令牌』获取，仅显示一次。",
      doubao_steps: [
        "打开豆包工作 → 左侧「插件·技能·伙伴」→ 插件 → 右上角「+ 添加」",
        "选择「新建自定义连接器」，传输类型选 HTTP",
        "服务器名称填：AI-1 企业数据中心",
        "服务器 URL 填：https://ai-1.sorilo-uk.com/mcp",
        "在自定义 Headers 添加：名称 Authorization，值 Bearer <令牌>",
        "保存后在任务中调用，例如：请通过 AI-1 企业数据中心查询领星店铺最近 7 天销售数据"
      ]
    });
  }

  return fail(404, "NOT_FOUND", "接口不存在");
}