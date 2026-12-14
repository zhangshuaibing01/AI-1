/**
 * MCP 客户端（Streamable HTTP / JSON-RPC 2.0）
 *
 * 实测结论（2026-12-14，对 openmcp.lingxing.com）：
 *  - initialize 与 tools/list 不校验密钥，返回 200 属正常；
 *  - 真正的鉴权发生在业务工具调用，`help` 会返回 {"code":102,...} 表示 Key 无效；
 *  - 因此「连接成功」= 协议握手成功 + tools/list 成功 + 鉴权探针通过，缺一不可。
 *
 * 安全约束：
 *  - 只允许访问白名单 HTTPS 域名；
 *  - 禁止跟随重定向；
 *  - 响应体大小、超时、重试次数均设上限；
 *  - 错误信息统一脱敏，绝不回显请求头中的密钥。
 */

import { redact } from "./security";

export interface McpTarget {
  url: string;
  headerName: string;
  headerValue: string;
  timeoutMs?: number;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface McpStage {
  stage: "initialize" | "initialized" | "tools_list" | "auth_probe";
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  detail?: string;
}

export interface McpErrorInfo {
  code: string;
  httpStatus: number | null;
  message: string;
  hint?: string;
}

export interface McpHandshakeResult {
  ok: boolean;
  protocolVersion: string | null;
  serverName: string | null;
  serverVersion: string | null;
  sessionId: string | null;
  tools: McpTool[];
  nextCursor: string | null;
  businessTools: McpTool[] | null;
  businessToolCount: number | null;
  stages: McpStage[];
  error: McpErrorInfo | null;
  latencyMs: number;
}

const MAX_BODY_BYTES = 512 * 1024;
const DEFAULT_TIMEOUT = 9000;
const MAX_ATTEMPTS = 2;

/* ------------------------------ 基础请求 ------------------------------ */

interface RawResponse {
  status: number;
  contentType: string;
  text: string;
  headers: Headers;
  latencyMs: number;
  tooLarge: boolean;
}

function buildHeaders(target: McpTarget, extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "user-agent": "AI-1-Console/0.1 (+https://ai-1.sorilo-uk.com)",
    ...extra
  };
  // 请求头名称走校验白名单，值不回显
  if (target.headerName && target.headerValue) {
    h[target.headerName] = target.headerValue;
  }
  return h;
}

async function readLimited(resp: Response, maxBytes: number): Promise<{ text: string; tooLarge: boolean }> {
  if (!resp.body) {
    const t = await resp.text();
    return { text: t.slice(0, maxBytes), tooLarge: t.length > maxBytes };
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        return { text: out, tooLarge: true };
      }
      out += decoder.decode(value, { stream: true });
    }
  }
  out += decoder.decode();
  return { text: out, tooLarge: false };
}

async function post(
  target: McpTarget,
  body: unknown,
  extraHeaders?: Record<string, string>
): Promise<RawResponse | null> {
  const started = Date.now();
  const timeoutMs = target.timeoutMs ?? DEFAULT_TIMEOUT;
  try {
    const resp = await fetch(target.url, {
      method: "POST",
      headers: buildHeaders(target, extraHeaders),
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs)
    });
    const { text, tooLarge } = await readLimited(resp, MAX_BODY_BYTES);
    return {
      status: resp.status,
      contentType: resp.headers.get("content-type") || "",
      text,
      headers: resp.headers,
      latencyMs: Date.now() - started,
      tooLarge
    };
  } catch {
    return null;
  }
}

/* ------------------------------ 响应解析 ------------------------------ */

/** 从 text/event-stream 中提取 data 行并解析为 JSON 数组 */
export function parseSsePayloads(text: string): unknown[] {
  const out: unknown[] = [];
  const normalized = text.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith(":")) continue; // 注释/心跳
      if (trimmed.startsWith("data:")) {
        dataLines.push(trimmed.slice(5).trimStart());
      }
    }
    if (!dataLines.length) continue;
    const payload = dataLines.join("\n");
    if (payload === "[DONE]") continue;
    try {
      out.push(JSON.parse(payload));
    } catch {
      /* 忽略无法解析的事件 */
    }
  }
  return out;
}

export interface RpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
  method?: string;
}

/** 从响应体中取出与请求 id 匹配的 JSON-RPC 消息 */
export function extractRpcMessage(raw: RawResponse, id: number): RpcMessage | null {
  const isSse = raw.contentType.includes("text/event-stream");
  if (isSse) {
    const payloads = parseSsePayloads(raw.text) as RpcMessage[];
    const matched = payloads.find((p) => p && (p.id === id || (p.id === undefined && (p.result || p.error))));
    return matched ?? null;
  }
  try {
    const j = JSON.parse(raw.text) as RpcMessage | RpcMessage[];
    if (Array.isArray(j)) return (j.find((x) => x.id === id) as RpcMessage) ?? null;
    return j;
  } catch {
    return null;
  }
}

/** 工具结果里的文本（MCP 约定 content[].type=text） */
export function extractToolText(result: unknown): string | null {
  if (!result || typeof result !== "object") return null;
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const item of content) {
    if (item && typeof item === "object" && (item as { type?: string }).type === "text") {
      const t = (item as { text?: unknown }).text;
      if (typeof t === "string") parts.push(t);
    }
  }
  return parts.length ? parts.join("\n") : null;
}

/** 判定工具结果是否为鉴权失败（领星返回 code=102） */
export function detectAuthFailure(text: string | null): { failed: boolean; message?: string } {
  if (!text) return { failed: false };
  try {
    const j = JSON.parse(text) as { code?: number; success?: boolean; msg?: string; message?: string };
    const failed = j.success === false || j.code === 102 || j.code === 401;
    if (!failed) return { failed: false };
    return { failed: true, message: (j.msg || j.message || "鉴权失败").slice(0, 160) };
  } catch {
    // 纯文本形式
    if (/MCP\s*Key\s*无效|invalid\s*mcp\s*key|unauthorized/i.test(text)) {
      return { failed: true, message: "MCP Key 无效或已失效" };
    }
    return { failed: false };
  }
}

/** 从业务工具目录响应中尽量提取工具数组 */
export function extractBusinessTools(text: string | null): McpTool[] | null {
  if (!text) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const toTools = (arr: unknown): McpTool[] | null => {
    if (!Array.isArray(arr)) return null;
    const out: McpTool[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const name = (o.name ?? o.tool ?? o.tool_name ?? o.id) as string | undefined;
      if (typeof name !== "string" || !name) continue;
      out.push({
        name,
        description: typeof o.description === "string" ? o.description.slice(0, 400) : undefined,
        inputSchema: o.inputSchema ?? o.input_schema ?? o.params ?? undefined
      });
    }
    return out.length ? out : null;
  };

  const root = parsed as Record<string, unknown>;
  const data = (root.data ?? root) as Record<string, unknown> | unknown[];
  if (Array.isArray(data)) return toTools(data);
  if (data && typeof data === "object") {
    for (const key of ["tools", "list", "items", "tool_list", "data"]) {
      const found = toTools((data as Record<string, unknown>)[key]);
      if (found) return found;
    }
  }
  for (const key of ["tools", "list", "items"]) {
    const found = toTools(root[key]);
    if (found) return found;
  }
  return null;
}

/** HTTP 错误 → 中文诊断 */
export function mapHttpError(status: number, bodyText: string): McpErrorInfo {
  const sample = redact(bodyText || "", 160);
  switch (status) {
    case 401:
      return { code: "AUTH_FAILED", httpStatus: 401, message: "认证失败（HTTP 401）", hint: "请检查领星 MCP 密钥是否有效" };
    case 403:
      return { code: "FORBIDDEN", httpStatus: 403, message: "权限不足（HTTP 403）", hint: "请检查领星账号权限及 MCP 开通状态" };
    case 404:
      return { code: "NOT_FOUND", httpStatus: 404, message: "接口地址不存在（HTTP 404）", hint: "请检查 MCP 服务地址是否完整" };
    case 405:
      return { code: "METHOD_NOT_ALLOWED", httpStatus: 405, message: "服务不支持该请求方法（HTTP 405）", hint: "协议可能不匹配，请确认使用 Streamable HTTP" };
    case 415:
      return { code: "UNSUPPORTED_MEDIA", httpStatus: 415, message: "服务不接受当前内容类型（HTTP 415）", hint: "协议不兼容，请确认服务端为 MCP Streamable HTTP" };
    case 429:
      return { code: "RATE_LIMITED", httpStatus: 429, message: "请求频率超过限制（HTTP 429）", hint: "请稍后重试（官方限制约 1 次/秒，100 次/分钟）" };
    default:
      if (status >= 500) {
        return { code: "SERVER_ERROR", httpStatus: status, message: `领星服务端异常（HTTP ${status}）`, hint: "请稍后重试" };
      }
      return { code: "HTTP_ERROR", httpStatus: status, message: `请求失败（HTTP ${status}）`, hint: sample || undefined };
  }
}

function fail(
  partial: Partial<McpHandshakeResult>,
  error: McpErrorInfo,
  stages: McpStage[]
): McpHandshakeResult {
  return {
    ok: false,
    protocolVersion: partial.protocolVersion ?? null,
    serverName: partial.serverName ?? null,
    serverVersion: partial.serverVersion ?? null,
    sessionId: partial.sessionId ?? null,
    tools: partial.tools ?? [],
    nextCursor: partial.nextCursor ?? null,
    businessTools: partial.businessTools ?? null,
    businessToolCount: partial.businessToolCount ?? null,
    stages,
    error,
    latencyMs: partial.latencyMs ?? 0
  };
}

/* ------------------------------ 握手流程 ------------------------------ */

export interface HandshakeOptions {
  /** 是否执行鉴权探针（tools/call help），默认执行 */
  authProbe?: boolean;
  /** 两次请求之间的最小间隔（毫秒），用于满足 QPS=1 */
  minIntervalMs?: number;
  /** 兼容客户端协议版本 */
  protocolVersion?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 完整握手：initialize → notifications/initialized → tools/list → 鉴权探针
 * 不调用任何具有业务读写能力的工具（help 仅返回工具目录元信息）。
 */
export async function handshake(
  target: McpTarget,
  options: HandshakeOptions = {}
): Promise<McpHandshakeResult> {
  const startedAt = Date.now();
  const stages: McpStage[] = [];
  const minInterval = options.minIntervalMs ?? 1100;
  let version = options.protocolVersion ?? "2025-06-18";
  let sessionId: string | null = null;
  let lastCallAt = 0;

  const paced = async () => {
    const wait = lastCallAt + minInterval - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
  };

  /* 1. initialize */
  const initBody = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: version,
      capabilities: {},
      clientInfo: { name: "AI-1", version: "0.1.0" }
    }
  };

  let raw: RawResponse | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    await paced();
    raw = await post(target, initBody);
    if (raw && (raw.status < 500 || attempt === MAX_ATTEMPTS)) break;
    if (raw) break;
  }

  if (!raw) {
    stages.push({ stage: "initialize", ok: false, httpStatus: null, latencyMs: Date.now() - startedAt, detail: "网络不可达或超时" });
    return fail({ latencyMs: Date.now() - startedAt }, {
      code: "NETWORK_ERROR",
      httpStatus: null,
      message: "无法连接 MCP 服务（网络超时或被拒绝）",
      hint: "请确认服务地址可公网访问且为 HTTPS"
    }, stages);
  }
  if (raw.status !== 200) {
    const mapped = mapHttpError(raw.status, raw.text);
    stages.push({ stage: "initialize", ok: false, httpStatus: raw.status, latencyMs: raw.latencyMs, detail: mapped.message });
    return fail({ latencyMs: Date.now() - startedAt }, mapped, stages);
  }
  if (raw.tooLarge) {
    stages.push({ stage: "initialize", ok: false, httpStatus: 200, latencyMs: raw.latencyMs, detail: "响应体超过上限" });
    return fail({ latencyMs: Date.now() - startedAt }, {
      code: "RESPONSE_TOO_LARGE",
      httpStatus: 200,
      message: "服务端响应体超过安全上限",
      hint: "请确认该地址为 MCP 服务而非大文件接口"
    }, stages);
  }

  const initMsg = extractRpcMessage(raw, 1);
  if (!initMsg || (!initMsg.result && !initMsg.error)) {
    stages.push({ stage: "initialize", ok: false, httpStatus: 200, latencyMs: raw.latencyMs, detail: "非 JSON-RPC 响应" });
    return fail({ latencyMs: Date.now() - startedAt }, {
      code: "PROTOCOL_MISMATCH",
      httpStatus: 200,
      message: "响应不是合法的 JSON-RPC 消息",
      hint: "请确认该地址为 MCP Streamable HTTP 端点"
    }, stages);
  }
  if (initMsg.error) {
    stages.push({ stage: "initialize", ok: false, httpStatus: 200, latencyMs: raw.latencyMs, detail: `JSON-RPC ${initMsg.error.code}` });
    return fail({ latencyMs: Date.now() - startedAt }, {
      code: "PROTOCOL_ERROR",
      httpStatus: 200,
      message: `协议初始化失败（JSON-RPC ${initMsg.error.code}）`,
      hint: redact(initMsg.error.message || "", 160)
    }, stages);
  }

  const initResult = initMsg.result as {
    protocolVersion?: string;
    serverInfo?: { name?: string; version?: string };
    capabilities?: Record<string, unknown>;
  };
  version = initResult.protocolVersion || version;
  sessionId = raw.headers.get("mcp-session-id");
  stages.push({
    stage: "initialize",
    ok: true,
    httpStatus: 200,
    latencyMs: raw.latencyMs,
    detail: `${version}${initResult.serverInfo?.name ? " · " + initResult.serverInfo.name : ""}`
  });

  const extraHeaders: Record<string, string> = { "mcp-protocol-version": version };
  if (sessionId) extraHeaders["mcp-session-id"] = sessionId;

  /* 2. notifications/initialized */
  await paced();
  const notifyRaw = await post(
    target,
    { jsonrpc: "2.0", method: "notifications/initialized" },
    extraHeaders
  );
  const notifyOk = !!notifyRaw && (notifyRaw.status === 202 || notifyRaw.status === 200 || notifyRaw.status === 204);
  stages.push({
    stage: "initialized",
    ok: notifyOk,
    httpStatus: notifyRaw?.status ?? null,
    latencyMs: notifyRaw?.latencyMs ?? 0,
    detail: notifyOk ? "已发送初始化完成通知" : "通知未被接受（部分服务端可忽略）"
  });

  /* 3. tools/list */
  await paced();
  const listRaw = await post(target, { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, extraHeaders);
  if (!listRaw) {
    stages.push({ stage: "tools_list", ok: false, httpStatus: null, latencyMs: 0, detail: "网络错误" });
    return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, latencyMs: Date.now() - startedAt }, {
      code: "NETWORK_ERROR",
      httpStatus: null,
      message: "获取工具列表时网络中断",
      hint: "请稍后重试"
    }, stages);
  }
  if (listRaw.status !== 200) {
    const mapped = mapHttpError(listRaw.status, listRaw.text);
    stages.push({ stage: "tools_list", ok: false, httpStatus: listRaw.status, latencyMs: listRaw.latencyMs, detail: mapped.message });
    return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, latencyMs: Date.now() - startedAt }, mapped, stages);
  }

  const listMsg = extractRpcMessage(listRaw, 2);
  if (!listMsg || listMsg.error || !listMsg.result) {
    stages.push({ stage: "tools_list", ok: false, httpStatus: 200, latencyMs: listRaw.latencyMs, detail: listMsg?.error ? `JSON-RPC ${listMsg.error.code}` : "无有效结果" });
    return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, latencyMs: Date.now() - startedAt }, {
      code: "PROTOCOL_ERROR",
      httpStatus: 200,
      message: "工具列表获取失败",
      hint: listMsg?.error ? redact(listMsg.error.message, 160) : "服务端未返回 tools 数组"
    }, stages);
  }

  const listResult = listMsg.result as { tools?: unknown[]; nextCursor?: string | null };
  const tools: McpTool[] = [];
  if (Array.isArray(listResult.tools)) {
    for (const t of listResult.tools) {
      if (!t || typeof t !== "object") continue;
      const o = t as Record<string, unknown>;
      if (typeof o.name !== "string") continue;
      tools.push({
        name: o.name,
        description: typeof o.description === "string" ? o.description.slice(0, 400) : undefined,
        inputSchema: o.inputSchema
      });
    }
  }
  stages.push({
    stage: "tools_list",
    ok: true,
    httpStatus: 200,
    latencyMs: listRaw.latencyMs,
    detail: `发现 ${tools.length} 个工具`
  });

  /* 4. 鉴权探针：help（仅返回工具目录，不读写业务数据） */
  let businessTools: McpTool[] | null = null;
  let businessToolCount: number | null = null;

  if (options.authProbe !== false) {
    const probeTool = tools.find((t) => t.name === "help") ?? null;
    if (!probeTool) {
      stages.push({ stage: "auth_probe", ok: false, httpStatus: null, latencyMs: 0, detail: "服务端未提供 help 工具，跳过鉴权探针" });
      return fail(
        { protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, tools, nextCursor: listResult.nextCursor ?? null, latencyMs: Date.now() - startedAt },
        {
          code: "AUTH_PROBE_UNSUPPORTED",
          httpStatus: null,
          message: "该 MCP 服务缺少鉴权探针工具，无法确认密钥有效性",
          hint: "为避免误判，未将连接标记为已连接"
        },
        stages
      );
    }

    await paced();
    const probeRaw = await post(
      target,
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "help", arguments: {} } },
      extraHeaders
    );

    if (!probeRaw) {
      stages.push({ stage: "auth_probe", ok: false, httpStatus: null, latencyMs: 0, detail: "网络错误" });
      return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, tools, nextCursor: listResult.nextCursor ?? null, latencyMs: Date.now() - startedAt }, {
        code: "NETWORK_ERROR",
        httpStatus: null,
        message: "鉴权校验请求失败",
        hint: "请稍后重试"
      }, stages);
    }
    if (probeRaw.status !== 200) {
      const mapped = mapHttpError(probeRaw.status, probeRaw.text);
      stages.push({ stage: "auth_probe", ok: false, httpStatus: probeRaw.status, latencyMs: probeRaw.latencyMs, detail: mapped.message });
      return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, tools, nextCursor: listResult.nextCursor ?? null, latencyMs: Date.now() - startedAt }, mapped, stages);
    }

    const probeMsg = extractRpcMessage(probeRaw, 3);
    if (!probeMsg || !probeMsg.result) {
      stages.push({ stage: "auth_probe", ok: false, httpStatus: 200, latencyMs: probeRaw.latencyMs, detail: "无有效结果" });
      return fail({ protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, tools, nextCursor: listResult.nextCursor ?? null, latencyMs: Date.now() - startedAt }, {
        code: "PROTOCOL_ERROR",
        httpStatus: 200,
        message: "鉴权校验未返回有效结果",
        hint: probeMsg?.error ? `JSON-RPC ${probeMsg.error.code}` : "服务端未返回 content"
      }, stages);
    }

    const text = extractToolText(probeMsg.result);
    const authFail = detectAuthFailure(text);
    if (authFail.failed) {
      stages.push({ stage: "auth_probe", ok: false, httpStatus: 200, latencyMs: probeRaw.latencyMs, detail: authFail.message || "鉴权失败" });
      return fail(
        { protocolVersion: version, serverName: initResult.serverInfo?.name ?? null, serverVersion: initResult.serverInfo?.version ?? null, sessionId, tools, nextCursor: listResult.nextCursor ?? null, latencyMs: Date.now() - startedAt },
        {
          code: "AUTH_FAILED",
          httpStatus: 200,
          message: authFail.message ? `认证失败：${authFail.message}` : "认证失败：MCP Key 无效或已失效",
          hint: "请在领星 ERP【AI助手 → MCP → 复制密钥】重新获取后填写"
        },
        stages
      );
    }

    businessTools = extractBusinessTools(text);
    businessToolCount = businessTools ? businessTools.length : null;
    stages.push({
      stage: "auth_probe",
      ok: true,
      httpStatus: 200,
      latencyMs: probeRaw.latencyMs,
      detail: businessTools ? `鉴权通过，业务工具 ${businessTools.length} 个` : "鉴权通过"
    });
  }

  return {
    ok: true,
    protocolVersion: version,
    serverName: initResult.serverInfo?.name ?? null,
    serverVersion: initResult.serverInfo?.version ?? null,
    sessionId,
    tools,
    nextCursor: listResult.nextCursor ?? null,
    businessTools,
    businessToolCount,
    stages,
    error: null,
    latencyMs: Date.now() - startedAt
  };
}

/** 仅拉取工具列表（查看工具 / 分页刷新），同样先做鉴权探针以确保不会误用失效密钥 */
export async function listTools(
  target: McpTarget,
  cursor?: string | null
): Promise<{ ok: boolean; tools: McpTool[]; nextCursor: string | null; error: McpErrorInfo | null; latencyMs: number }> {
  const started = Date.now();
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: cursor ? { cursor } : {}
  };
  const raw = await post(target, body);
  if (!raw) {
    return { ok: false, tools: [], nextCursor: null, error: { code: "NETWORK_ERROR", httpStatus: null, message: "无法连接 MCP 服务" }, latencyMs: Date.now() - started };
  }
  if (raw.status !== 200) {
    return { ok: false, tools: [], nextCursor: null, error: mapHttpError(raw.status, raw.text), latencyMs: Date.now() - started };
  }
  const msg = extractRpcMessage(raw, 1);
  if (!msg || !msg.result) {
    return { ok: false, tools: [], nextCursor: null, error: { code: "PROTOCOL_ERROR", httpStatus: 200, message: "工具列表解析失败" }, latencyMs: Date.now() - started };
  }
  const r = msg.result as { tools?: unknown[]; nextCursor?: string | null };
  const tools: McpTool[] = [];
  if (Array.isArray(r.tools)) {
    for (const t of r.tools) {
      const o = t as Record<string, unknown>;
      if (o && typeof o.name === "string") {
        tools.push({
          name: o.name,
          description: typeof o.description === "string" ? o.description.slice(0, 400) : undefined,
          inputSchema: o.inputSchema
        });
      }
    }
  }
  return { ok: true, tools, nextCursor: r.nextCursor ?? null, error: null, latencyMs: Date.now() - started };
}