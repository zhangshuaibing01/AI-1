/**
 * AI-1 对外 MCP 网关（远程 MCP Server，Streamable HTTP + JSON-RPC 2.0）
 *
 * 职责：
 *   - 校验外部 AI 客户端的独立连接令牌（Bearer）；
 *   - 按账号的 Read / Write 两个业务开关过滤与拦截工具；
 *   - 只对外提供 AI-1 内部业务工具；记录调用审计、执行云端共享限流。
 *
 * 领星边界（P07-002）：AI-1 不再对外暴露任何领星代理入口。无论身份是服务令牌、
 * 普通 D1 账号还是其他外部 MCP 客户端，`lingxing_*` 与 `ai1_live_product` 都不出现在
 * tools/list，直接调用一律返回 LINGXING_PROXY_DISABLED，且不会向领星上游发起请求。
 * 领星经营数据由豆包直接调用自身已连接的领星 MCP 获取。
 *
 * 安全边界：本模块只处理业务数据能力，绝不暴露 AI-1 管理接口、Cloudflare / GitHub 资源。
 */

import * as aiDb from "./ai-db";
import { decryptSecret, sha256Hex } from "./crypto";
import * as db from "./db";
import { parseSsePayloads } from "./mcp";
import { callInternalTool, getInternalTool, internalToolsFor } from "./operations-mcp";
import type { Env } from "./types";

const SERVER_NAME = "AI-1 Business Center";
const SERVER_VERSION = "0.7.2";
const PROTOCOL_VERSION = "2025-06-18";
const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = 12_000;
const PAGE_SIZE = 50;

/** 服务端说明：明确 AI-1 不是领星代理，避免外部 AI 误走 AI-1 查领星数据 */
const SERVER_INSTRUCTIONS =
  "本服务只提供 AI-1 自身的业务管理能力（产品档案、运营日历、价格计划、运营日志、竞品、知识库、任务、巡检、计划）。" +
  "AI-1 不提供领星代理：领星经营数据请直接调用豆包已连接的领星 MCP，不要通过 AI-1 转发。" +
  "任何 lingxing_* 工具均已下线，调用会返回 LINGXING_PROXY_DISABLED。";

/* ------------------------------ 纯函数 ------------------------------ */

/**
 * 领星代理禁入清单：所有身份（服务令牌 / 普通 D1 账号 / 历史令牌 / 其他外部客户端）
 * 一律不展示、不允许直接调用。
 * - lingxing_*：由上游工具注册表同步产生的代理入口；
 * - ai1_live_product：AI-1 内部的领星实时读取封装，仅保留给 AI-1 自身页面/后台使用。
 */
export const LINGXING_PROXY_TOOLS = [
  "lingxing_help",
  "lingxing_search",
  "lingxing_action",
  "lingxing_approval_status",
  "ai1_live_product"
] as const;

export function isLingxingProxyTool(name: string): boolean {
  if (!name) return false;
  if (name.startsWith("lingxing_")) return true;
  return (LINGXING_PROXY_TOOLS as readonly string[]).includes(name);
}

export interface ToolPermission {
  canRead: boolean;
  canWrite: boolean;
}

export function permits(kind: string, perm: ToolPermission): boolean {
  if (kind === "read") return perm.canRead;
  if (kind === "write" || kind === "mixed") return perm.canWrite;
  return false; // unknown / 未确认行为：不开放
}

/** 上游注册表工具是否可对外展示：领星代理入口对所有身份永久关闭 */
export function upstreamToolVisible(
  row: { exposed_name: string; upstream_name: string; kind: string; available: number; behavior_verified: number },
  perm: ToolPermission
): boolean {
  if (isLingxingProxyTool(row.exposed_name) || isLingxingProxyTool(row.upstream_name)) return false;
  if (row.available !== 1 || row.behavior_verified !== 1) return false;
  return permits(row.kind, perm) || (row.upstream_name === "action" && (perm.canRead || perm.canWrite));
}

/** AI-1 内部工具是否可对外展示：领星代理入口对所有身份永久关闭 */
export function internalToolVisible(name: string, kind: "read" | "write", perm: ToolPermission): boolean {
  if (isLingxingProxyTool(name)) return false;
  return permits(kind, perm);
}

export function parseBearer(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1].trim() : null;
}

export function classifyGatewayTool(name: string): "read" | "write" | "mixed" | "unknown" {
  if (name === "help" || name === "search" || name === "approval_status") return "read";
  if (name === "action") return "mixed";
  return "unknown";
}

export function exposedName(upstream: string): string {
  return `lingxing_${upstream.replace(/[^a-z0-9_]/gi, "_").toLowerCase()}`;
}

export interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export function rpcResult(id: string | number | null | undefined, result: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

export function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  data?: unknown
): Record<string, unknown> {
  const error: Record<string, unknown> = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error };
}

export function encodeCursor(offset: number): string {
  return btoa(`offset:${offset}`);
}

export function decodeCursor(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  try {
    const raw = atob(cursor);
    const m = /^offset:(\d+)$/.exec(raw);
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}

/* ------------------------------ HTTP 工具 ------------------------------ */

function jsonResponse(body: unknown, status = 200, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extra
    }
  });
}

function textResponse(body: string, status: number, extra?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra }
  });
}

async function readBody(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
      out += decoder.decode(value, { stream: true });
    }
  }
  return out + decoder.decode();
}

async function digest(input: string): Promise<string> {
  const h = await sha256Hex(input);
  return h.slice(0, 16);
}

async function hashIp(request: Request): Promise<string | null> {
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return null;
  return (await sha256Hex(`ip:${ip}`)).slice(0, 16);
}

/* --------------------------- 上游转发 --------------------------- */

interface UpstreamResult {
  ok: boolean;
  result?: unknown;
  errorCode?: string;
  httpStatus: number | null;
  latencyMs: number;
}

export async function callUpstream(
  env: Env,
  integrationKey: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<UpstreamResult> {
  const started = Date.now();
  const integration = await db.getIntegration(env.DB, integrationKey);
  if (!integration) return { ok: false, errorCode: "UPSTREAM_NOT_FOUND", httpStatus: null, latencyMs: 0 };
  const credential = await db.getActiveCredential(env.DB, integration.id);
  if (!credential) return { ok: false, errorCode: "UPSTREAM_NOT_CONNECTED", httpStatus: null, latencyMs: 0 };
  if (!env.CREDENTIAL_MASTER_KEY) return { ok: false, errorCode: "MASTER_KEY_MISSING", httpStatus: null, latencyMs: 0 };

  let secret = "";
  try {
    secret = await decryptSecret(
      { ciphertext: credential.ciphertext, nonce: credential.nonce, keyVersion: credential.key_version },
      env.CREDENTIAL_MASTER_KEY
    );
  } catch {
    return { ok: false, errorCode: "CREDENTIAL_DECRYPT_FAILED", httpStatus: null, latencyMs: Date.now() - started };
  }

  const url = (credential.base_url || integration.base_url || "").trim();
  if (!url.startsWith("https://")) return { ok: false, errorCode: "UPSTREAM_URL_INVALID", httpStatus: null, latencyMs: 0 };

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "user-agent": "AI-1-Gateway/0.3 (+https://ai-1.sorilo-uk.com)",
        "mcp-protocol-version": PROTOCOL_VERSION,
        [credential.header_name || "X-Mcp-Key"]: secret
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: toolName, arguments: args }
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
    const text = await resp.text();
    if (resp.status !== 200) {
      return { ok: false, errorCode: `UPSTREAM_HTTP_${resp.status}`, httpStatus: resp.status, latencyMs: Date.now() - started };
    }
    let message: { result?: unknown; error?: { code: number; message: string } } | null = null;
    if ((resp.headers.get("content-type") || "").includes("text/event-stream")) {
      const payloads = parseSsePayloads(text) as { result?: unknown; error?: { code: number; message: string } }[];
      message = payloads.find((p) => p && (p.result || p.error)) ?? null;
    } else {
      try {
        message = JSON.parse(text);
      } catch {
        message = null;
      }
    }
    if (!message) {
      return { ok: false, errorCode: "UPSTREAM_PROTOCOL_ERROR", httpStatus: 200, latencyMs: Date.now() - started };
    }
    if (message.error) {
      return {
        ok: false,
        errorCode: `UPSTREAM_RPC_${message.error.code}`,
        httpStatus: 200,
        latencyMs: Date.now() - started
      };
    }
    return { ok: true, result: message.result, httpStatus: 200, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, errorCode: "UPSTREAM_NETWORK_ERROR", httpStatus: null, latencyMs: Date.now() - started };
  }
}


/* ---------------------- 业务工具真实类型解析（惰性缓存） ---------------------- */

/**
 * 通过上游 search 读取目标工具的 toolType，并缓存到 mcp_tool_catalog。
 * 只读取工具元信息，不执行任何业务操作；无法确认时返回 null（不开放）。
 */
async function resolveActionKind(env: Env, integrationKey: string, toolId: string): Promise<"read" | "write" | null> {
  const cached = await aiDb.getCatalogTool(env.DB, integrationKey, toolId);
  if (cached) {
    if (cached.tool_type === "read" || cached.tool_type === "write") return cached.tool_type;
    return null;
  }
  const res = await callUpstream(env, integrationKey, "search", { toolId });
  if (!res.ok || !res.result) return null;
  let text = "";
  const content = (res.result as { content?: unknown }).content;
  if (Array.isArray(content)) {
    for (const item of content) {
      const t = (item as { text?: unknown }).text;
      if (typeof t === "string") text += t;
    }
  }
  if (!text) return null;
  let parsed: { data?: { toolId?: string; toolType?: string; displayName?: string; description?: string } } | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const toolType = parsed?.data?.toolType;
  if (toolType === "read" || toolType === "write") {
    await aiDb.upsertCatalogTool(env.DB, {
      integrationKey,
      toolId,
      displayName: parsed?.data?.displayName ?? null,
      description: parsed?.data?.description ?? null,
      toolType
    });
    return toolType;
  }
  // 记为 unknown，避免对同一未知工具反复请求上游
  await aiDb.upsertCatalogTool(env.DB, { integrationKey, toolId, toolType: "unknown" as never });
  return null;
}

/* --------------------------- 账号鉴权 --------------------------- */

interface AuthContext {
  account: aiDb.AiAccountRow;
  token: aiDb.AiTokenRow;
  /** 使用 Worker Secret 中的固定服务令牌；只允许 AI-1 内部业务工具 */
  service?: boolean;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function serviceAccount(canWrite: boolean): aiDb.AiAccountRow {
  const ts = new Date().toISOString();
  return {
    id: canWrite ? "svc-doubao-write" : "svc-doubao-read",
    platform: "doubao",
    label: canWrite ? "豆包读写服务令牌" : "豆包只读服务令牌",
    note: "Worker Secret 固定令牌；仅允许 AI-1 内部业务工具",
    auth_mode: "service_token",
    status: "authorized",
    can_read: 1,
    can_write: canWrite ? 1 : 0,
    authorized_at: ts,
    last_used_at: null,
    last_error: null,
    created_at: ts,
    updated_at: ts
  };
}

function serviceToken(accountId: string, token: string): aiDb.AiTokenRow {
  return {
    id: `${accountId}-token`,
    account_id: accountId,
    token_hash: "",
    prefix: token.slice(0, 12),
    created_at: new Date().toISOString(),
    expires_at: null,
    revoked_at: null,
    last_used_at: null
  };
}

function matchServiceToken(env: Env, token: string): { account: aiDb.AiAccountRow; token: aiDb.AiTokenRow; service: true } | null {
  if (env.MCP_WRITE_TOKEN && constantTimeEqual(token, env.MCP_WRITE_TOKEN)) {
    const account = serviceAccount(true);
    return { account, token: serviceToken(account.id, token), service: true };
  }
  if (env.MCP_READ_TOKEN && constantTimeEqual(token, env.MCP_READ_TOKEN)) {
    const account = serviceAccount(false);
    return { account, token: serviceToken(account.id, token), service: true };
  }
  return null;
}

async function authenticate(request: Request, env: Env): Promise<{ ctx?: AuthContext; response?: Response }> {
  if (!env.SESSION_SECRET) {
    return { response: jsonResponse(rpcError(null, -32000, "网关未完成安全配置"), 500) };
  }
  const token = parseBearer(request.headers.get("authorization"));
  if (!token || !token.startsWith("ai1_")) {
    return {
      response: jsonResponse(rpcError(null, -32001, "未授权：请在 Authorization 头中提供 AI-1 连接令牌"), 401, {
        "www-authenticate": 'Bearer realm="AI-1 Business Center"'
      })
    };
  }
  const service = matchServiceToken(env, token);
  if (service) return { ctx: service };
  const row = await aiDb.findAiToken(env.DB, env, token);
  if (!row) return { response: jsonResponse(rpcError(null, -32001, "令牌无效"), 401) };
  if (row.revoked_at) return { response: jsonResponse(rpcError(null, -32001, "令牌已撤销"), 401) };
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return { response: jsonResponse(rpcError(null, -32001, "令牌已过期"), 401) };
  }
  const account = await aiDb.getAiAccount(env.DB, row.account_id);
  if (!account) return { response: jsonResponse(rpcError(null, -32001, "账号不存在"), 401) };
  if (account.status === "disabled") return { response: jsonResponse(rpcError(null, -32003, "账号已停用"), 403) };
  if (account.status === "revoked") return { response: jsonResponse(rpcError(null, -32003, "授权已撤销"), 403) };
  return { ctx: { account, token: row } };
}

/* --------------------------- 主入口 --------------------------- */

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "authorization, content-type, mcp-session-id, mcp-protocol-version",
        "access-control-allow-methods": "POST, GET, DELETE"
      }
    });
  }

  // Streamable HTTP 的 GET 用于服务端推送；本网关为无状态模式，不建立长连接。
  if (method === "GET") {
    return textResponse("AI-1 MCP gateway is stateless; use POST JSON-RPC.", 405, { allow: "POST, OPTIONS" });
  }
  if (method !== "POST") {
    return textResponse("Method Not Allowed", 405, { allow: "POST, OPTIONS" });
  }

  const auth = await authenticate(request, env);
  if (!auth.ctx) return auth.response!;
  const { account, token, service } = auth.ctx;

  let raw = "";
  try {
    raw = await readBody(request);
  } catch {
    return jsonResponse(rpcError(null, -32600, "请求体超过大小限制"), 413);
  }

  let body: RpcRequest | RpcRequest[];
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonResponse(rpcError(null, -32700, "JSON 解析失败"), 400);
  }
  if (Array.isArray(body)) {
    return jsonResponse(rpcError(null, -32600, "暂不支持批量请求"), 400);
  }

  const id = body.id ?? null;
  const methodName = body.method || "";
  const params = (body.params || {}) as Record<string, unknown>;
  const perm = { canRead: account.can_read === 1, canWrite: account.can_write === 1 };

  /* 初始化 */
  if (methodName === "initialize") {
    await aiDb.updateAiAccount(env.DB, account.id, {
      status: ["pending_authorization", "authorized"].includes(account.status) ? "mcp_connected" : account.status,
      authorized_at: account.authorized_at ?? new Date().toISOString()
    });
    return jsonResponse(
      rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
        instructions: SERVER_INSTRUCTIONS
      }),
      200,
      { "mcp-session-id": `s-${token.id}` }
    );
  }

  /* 通知类：不返回 body */
  if (methodName.startsWith("notifications/")) {
    return new Response(null, { status: 202 });
  }

  if (methodName === "ping") {
    return jsonResponse(rpcResult(id, {}));
  }

  /* 工具列表 */
  if (methodName === "tools/list") {
    const rows = await aiDb.listToolRegistry(env.DB);
    // 领星代理入口对所有身份关闭：不再按身份放行上游工具。
    const allowed = rows.filter((r) => upstreamToolVisible(r, perm));
    const offset = decodeCursor(typeof params.cursor === "string" ? params.cursor : null);
    const upstreamTools = allowed.map((r) => ({
      name: r.exposed_name,
      description: `${r.description || ""}${r.kind === "mixed" ? "（写入类：需要 Write 权限）" : ""}`.trim(),
      inputSchema: r.input_schema ? safeJson(r.input_schema) : { type: "object", additionalProperties: true }
    }));
    const internalTools = internalToolsFor(perm.canRead, perm.canWrite)
      .filter((t) => internalToolVisible(t.name, t.kind, perm))
      .map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema
      }));
    const allTools = [...upstreamTools, ...internalTools];
    const page = allTools.slice(offset, offset + PAGE_SIZE);
    const next = offset + PAGE_SIZE < allTools.length ? encodeCursor(offset + PAGE_SIZE) : undefined;
    return jsonResponse(rpcResult(id, { tools: page, ...(next ? { nextCursor: next } : {}) }));
  }

  /* 工具调用 */
  if (methodName === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>;
    const started = Date.now();
    const ip = await hashIp(request);
    const paramsDigest = await digest(JSON.stringify(args));
    const logBase = {
      account_id: account.id,
      token_id: token.id,
      platform: account.platform,
      integration_key: "lingxing-mcp" as string | null,
      tool_name: toolName,
      kind: null as string | null,
      latency_ms: null as number | null,
      ip_hash: ip
    };

    const internal = getInternalTool(toolName);

    // 领星代理入口：第二层拦截。即使外部客户端知道工具名直接调用，也在此拒绝，
    // 不会走到领星上游；返回固定错误码，便于审计与排查。
    if (isLingxingProxyTool(toolName)) {
      await aiDb.insertCallLog(env.DB, {
        ...logBase,
        integration_key: null,
        kind: "read",
        status: "rejected",
        params_digest: paramsDigest,
        result_digest: null,
        latency_ms: 0,
        error_code: "LINGXING_PROXY_DISABLED"
      });
      return jsonResponse(
        rpcError(
          id,
          -32010,
          "LINGXING_PROXY_DISABLED：AI-1 不提供领星代理工具。领星经营数据请直接调用豆包已连接的领星 MCP。",
          { tool: toolName, code: "LINGXING_PROXY_DISABLED" }
        )
      );
    }

    if (internal) {
      if (!permits(internal.kind, perm)) {
        await aiDb.insertCallLog(env.DB, { ...logBase, integration_key: null, kind: internal.kind, status: "denied", params_digest: paramsDigest, result_digest: null, error_code: "PERMISSION_DENIED" });
        return jsonResponse(rpcError(id, -32003, `权限不足：该工具需要 ${internal.kind === "read" ? "Read（读取）" : "Write（写入）"} 权限`, { tool: toolName, required: internal.kind }));
      }
      const limited = await aiDb.consumeRateLimit(env.DB, `ai:min:${account.id}`, 60, 60);
      if (!limited.allowed) {
        await aiDb.insertCallLog(env.DB, { ...logBase, integration_key: null, kind: internal.kind, status: "rate_limited", params_digest: paramsDigest, result_digest: null, error_code: "ACCOUNT_RATE_LIMITED" });
        return jsonResponse(rpcError(id, -32004, "当前账号调用频率超过限制（60 次/分钟），请稍后重试"));
      }
      try {
        const data = await callInternalTool(env, toolName, args);
        const latency = Date.now() - started;
        await aiDb.insertCallLog(env.DB, { ...logBase, integration_key: null, kind: internal.kind, status: "success", params_digest: paramsDigest, result_digest: await digest(JSON.stringify(data ?? null)), latency_ms: latency, error_code: null });
        await aiDb.updateAiAccount(env.DB, account.id, { last_used_at: new Date().toISOString(), status: "data_verified" });
        await aiDb.touchAiToken(env.DB, token.id);
        return jsonResponse(rpcResult(id, { content: [{ type: "text", text: JSON.stringify(data) }] }));
      } catch (e) {
        const latency = Date.now() - started;
        const message = e instanceof Error ? e.message : "INTERNAL_TOOL_FAILED";
        await aiDb.insertCallLog(env.DB, { ...logBase, integration_key: null, kind: internal.kind, status: "error", params_digest: paramsDigest, result_digest: null, latency_ms: latency, error_code: message.slice(0, 60) });
        return jsonResponse(rpcError(id, -32008, `AI-1 内部工具执行失败：${message}`));
      }
    }

    if (service) {
      await aiDb.insertCallLog(env.DB, {
        ...logBase,
        status: "rejected",
        params_digest: paramsDigest,
        result_digest: null,
        error_code: "SERVICE_TOKEN_TOOL_DENIED"
      });
      return jsonResponse(rpcError(id, -32602, "服务令牌仅允许调用 AI-1 内部业务工具，不开放领星上游工具"));
    }

    const row = await aiDb.getToolByExposedName(env.DB, toolName);
    if (!row || row.available !== 1 || row.behavior_verified !== 1) {
      await aiDb.insertCallLog(env.DB, { ...logBase, status: "rejected", params_digest: paramsDigest, result_digest: null, error_code: "TOOL_NOT_AVAILABLE" });
      return jsonResponse(rpcError(id, -32602, `工具不可用：${toolName || "(空)"}`));
    }
    // 领星只暴露 help/search/action 四个网关工具，真实业务读写都经 action 转发。
    // 因此 action 的权限必须按目标业务工具的真实类型判定，而不是一律要求 Write。
    let effectiveKind: string = row.kind;
    let targetToolId = "";
    if (row.upstream_name === "action") {
      targetToolId = typeof args.toolId === "string" ? args.toolId.trim() : "";
      if (!targetToolId) {
        await aiDb.insertCallLog(env.DB, { ...logBase, kind: "unknown", status: "rejected", params_digest: paramsDigest, result_digest: null, error_code: "ACTION_TOOL_ID_MISSING" });
        return jsonResponse(rpcError(id, -32602, "lingxing_action 必须提供 toolId（先用 lingxing_search 获取）"));
      }
      const resolved = await resolveActionKind(env, row.integration_key, targetToolId);
      if (!resolved) {
        await aiDb.insertCallLog(env.DB, { ...logBase, kind: "unknown", status: "rejected", params_digest: paramsDigest, result_digest: null, error_code: "ACTION_TOOL_UNKNOWN" });
        return jsonResponse(
          rpcError(id, -32602, `无法确认工具 ${targetToolId} 的读写类型，暂不开放；请先用 lingxing_search 核对 toolId`)
        );
      }
      effectiveKind = resolved;
    }
    logBase.kind = effectiveKind;

    if (!permits(effectiveKind, perm)) {
      const need = effectiveKind === "read" ? "Read（读取）" : "Write（写入）";
      await aiDb.insertCallLog(env.DB, { ...logBase, status: "denied", params_digest: paramsDigest, result_digest: null, error_code: "PERMISSION_DENIED" });
      return jsonResponse(
        rpcError(id, -32003, `权限不足：该工具需要 ${need} 权限，请在 AI-1 后台为当前账号开启`, {
          tool: toolName,
          target: targetToolId || undefined,
          required: effectiveKind
        })
      );
    }

    // 共享限流：账号 60 次/分；上游 60 次/分 + 1 次/秒（跨 Worker 实例，D1 计数）
    const perAccount = await aiDb.consumeRateLimit(env.DB, `ai:min:${account.id}`, 60, 60);
    if (!perAccount.allowed) {
      await aiDb.insertCallLog(env.DB, { ...logBase, status: "rate_limited", params_digest: paramsDigest, result_digest: null, error_code: "ACCOUNT_RATE_LIMITED" });
      return jsonResponse(rpcError(id, -32004, "当前账号调用频率超过限制（60 次/分钟），请稍后重试"));
    }
    const upstreamMin = await aiDb.consumeRateLimit(env.DB, "gw:min:lingxing-mcp", 60, 60);
    if (!upstreamMin.allowed) {
      await aiDb.insertCallLog(env.DB, { ...logBase, status: "rate_limited", params_digest: paramsDigest, result_digest: null, error_code: "UPSTREAM_RATE_LIMITED" });
      return jsonResponse(rpcError(id, -32004, "上游 MCP 调用频率超过限制，请稍后重试"));
    }
    const upstreamSec = await aiDb.consumeRateLimit(env.DB, "gw:sec:lingxing-mcp", 1, 1);
    if (!upstreamSec.allowed) {
      await aiDb.insertCallLog(env.DB, { ...logBase, status: "rate_limited", params_digest: paramsDigest, result_digest: null, error_code: "UPSTREAM_QPS_LIMITED" });
      return jsonResponse(rpcError(id, -32004, "上游 MCP 限制约 1 次/秒，请稍后重试"));
    }

    const upstream = await callUpstream(env, row.integration_key, row.upstream_name, args);
    const latency = Date.now() - started;

    if (!upstream.ok) {
      await aiDb.insertCallLog(env.DB, {
        ...logBase,
        status: "upstream_error",
        params_digest: paramsDigest,
        result_digest: null,
        latency_ms: latency,
        error_code: upstream.errorCode ?? "UPSTREAM_ERROR"
      });
      if (upstream.errorCode === "UPSTREAM_NOT_CONNECTED" || upstream.errorCode === "UPSTREAM_NOT_FOUND") {
        return jsonResponse(rpcError(id, -32005, "上游领星 MCP 尚未连接，请先在 AI-1 后台完成领星 MCP 配置"));
      }
      return jsonResponse(rpcError(id, -32006, "上游 MCP 调用失败，请稍后重试或检查领星 MCP 连接状态"));
    }

    const result = upstream.result;
    const resultDigest = await digest(JSON.stringify(result ?? null));
    const authFail = detectUpstreamAuthFailure(result);
    await aiDb.insertCallLog(env.DB, {
      ...logBase,
      status: authFail ? "upstream_auth_failed" : "success",
      params_digest: paramsDigest,
      result_digest: resultDigest,
      latency_ms: latency,
      error_code: authFail ? "UPSTREAM_AUTH_FAILED" : null
    });
    await aiDb.updateAiAccount(env.DB, account.id, { last_used_at: new Date().toISOString(), status: "data_verified" });
    await aiDb.touchAiToken(env.DB, token.id);

    if (authFail) {
      return jsonResponse(rpcError(id, -32007, "上游领星 MCP 认证失败，请管理员在 AI-1 后台更新领星密钥"));
    }
    return jsonResponse(rpcResult(id, result));
  }

  return jsonResponse(rpcError(id, -32601, `不支持的方法：${methodName || "(空)"}`));
}

/** 上游把鉴权失败放在 200 的工具结果文本里（code=102），需要显式识别 */
function detectUpstreamAuthFailure(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  for (const item of content) {
    const text = (item as { text?: unknown })?.text;
    if (typeof text !== "string") continue;
    if (/"code"\s*:\s*102/.test(text) || /"success"\s*:\s*false/.test(text)) return true;
    if (/MCP\s*Key\s*无效|MCP Key 无效/.test(text)) return true;
  }
  return false;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return { type: "object", additionalProperties: true };
  }
}

/** 管理端：从上游已发现的工具同步注册表（只读工具自动继承 Read，写入工具继承 Write） */
export async function syncRegistryFromProfile(env: Env): Promise<{ total: number; read: number; write: number; unknown: number }> {
  const integration = await db.getIntegration(env.DB, "lingxing-mcp");
  const empty = { total: 0, read: 0, write: 0, unknown: 0 };
  if (!integration) return empty;
  const active = await db.getActiveCredential(env.DB, integration.id);
  if (!active) return empty;
  const profile = await db.getMcpProfile(env.DB, active.id);
  const tools = profile?.tools_json ? (JSON.parse(profile.tools_json) as { name: string; description?: string }[]) : [];
  let read = 0;
  let write = 0;
  let unknown = 0;
  for (const t of tools) {
    const kind = classifyGatewayTool(t.name);
    await aiDb.upsertTool(env.DB, {
      integrationKey: "lingxing-mcp",
      upstreamName: t.name,
      exposedName: exposedName(t.name),
      description: t.description ?? null,
      kind,
      source: "gateway",
      behaviorVerified: kind !== "unknown"
    });
    if (kind === "read") read += 1;
    else if (kind === "write" || kind === "mixed") write += 1;
    else unknown += 1;
  }
  return { total: tools.length, read, write, unknown };
}
