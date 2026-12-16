/**
 * P08-005-A02 / A03 / A04：内置智能模型 API（第 12 页配置 + 第 11 页调用 + 预算审计）
 *
 * 路由前缀：/api/models
 *  - GET    /api/models/meta                      供应商与协议注册表、内置模型模式状态
 *  - GET    /api/models/status                    规则助手 / 内置模型助手的可用状态
 *  - GET    /api/models/configs                   模型配置列表（仅掩码）
 *  - POST   /api/models/configs                   新建模型配置（API Key 加密存入 D1）
 *  - GET    /api/models/configs/:id               单个配置（仅掩码）
 *  - PATCH  /api/models/configs/:id               修改配置；api_key 字段进入「待验证」不覆盖现有可用密钥
 *  - POST   /api/models/configs/:id/test          连接测试（最小真实调用；待验证密钥成功后才替换生效）
 *  - POST   /api/models/configs/:id/enable        启用（需已验证）
 *  - POST   /api/models/configs/:id/disable       停用
 *  - POST   /api/models/configs/:id/default       设为默认模型
 *  - POST   /api/models/configs/:id/keys/rollback 将上一把已退役密钥恢复为待验证密钥
 *  - POST   /api/models/chat                      内置模型对话（真实调用供应商 API，失败不回退规则回复）
 *  - GET    /api/models/usage                     用量、费用、预算汇总
 *  - GET    /api/models/sessions[/:id]            内置模型会话与消息
 *  - GET    /api/models/identity/audit            未映射业务主体的店铺归属检查（只读）
 *
 * 说明：本模块不修改任何 Cloudflare Secrets，不输出 API Key 明文或密文。
 */

import { requireAuth } from "./auth";
import { decryptSecret, encryptSecret, randomToken } from "./crypto";
import { fail, isSameOrigin, json, ok, readJson } from "./http";
import { CREDENTIAL_KEY_VERSION } from "./config";
import { nowIso } from "./db";
import {
  MODEL_PROVIDERS,
  ModelGatewayError,
  buildChatRequest,
  mapUpstreamStatus,
  parseChatResponse,
  validateMessages,
  validateModelBaseUrl,
  validateModelConfigInput,
  type ModelMessage,
  type ModelProtocol
} from "./model-adapters";
import { checkBudgetPolicy, computeUsageCost, estimatePromptTokens, summarizeUsage, type BudgetConfig } from "./model-budget";
import { auditUnmappedStores } from "./business-identity";
import type { Env } from "./types";

const ALLOWED_ORIGIN_HOSTS = ["ai-1.sorilo-uk.com"];

function allowedOrigins(request: Request): string[] {
  const host = (request.headers.get("host") || "").toLowerCase();
  const list = [...ALLOWED_ORIGIN_HOSTS];
  if (host && !list.includes(host)) list.push(host);
  return list;
}

/** 前端只显示掩码：前 4 后 4（短密钥全掩码） */
export function maskModelKey(secret: string): string {
  if (secret.length <= 8) return "••••••";
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

type ModelConfigRow = {
  id: string;
  name: string;
  provider: string;
  protocol: string;
  base_url: string;
  model: string;
  api_key_ciphertext: string | null;
  api_key_nonce: string | null;
  api_key_mask: string | null;
  key_version: string | null;
  pending_key_ciphertext: string | null;
  pending_key_nonce: string | null;
  pending_key_mask: string | null;
  pending_key_version: string | null;
  pending_key_created_at: string | null;
  is_default: number;
  enabled: number;
  status: string;
  last_error_code: string | null;
  last_error_message: string | null;
  last_verified_at: string | null;
  timeout_ms: number;
  max_output_tokens: number;
  daily_budget: number | null;
  monthly_budget: number | null;
  max_requests_per_day: number | null;
  max_concurrency: number;
  currency: string;
  price_input_per_mtok: number | null;
  price_output_per_mtok: number | null;
  price_source: string | null;
  created_at: string;
  updated_at: string;
};

export function publicModelConfig(row: ModelConfigRow) {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    provider_label: MODEL_PROVIDERS[row.provider]?.label ?? row.provider,
    protocol: row.protocol,
    base_url: row.base_url,
    model: row.model,
    has_key: Boolean(row.api_key_ciphertext && row.api_key_mask),
    api_key_mask: row.api_key_mask ?? null,
    has_pending_key: Boolean(row.pending_key_ciphertext),
    pending_key_mask: row.pending_key_mask ?? null,
    is_default: row.is_default === 1,
    enabled: row.enabled === 1,
    status: row.status,
    last_error_code: row.last_error_code,
    last_error_message: row.last_error_message,
    last_verified_at: row.last_verified_at,
    timeout_ms: row.timeout_ms,
    max_output_tokens: row.max_output_tokens,
    daily_budget: row.daily_budget,
    monthly_budget: row.monthly_budget,
    max_requests_per_day: row.max_requests_per_day,
    max_concurrency: row.max_concurrency,
    currency: row.currency,
    price_input_per_mtok: row.price_input_per_mtok,
    price_output_per_mtok: row.price_output_per_mtok,
    price_source: row.price_source,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

export function validateApiKeyShape(raw: unknown): string {
  const key = String(raw ?? "").trim();
  if (key.length < 8 || key.length > 512 || !/^[\x21-\x7e]+$/.test(key)) {
    throw new ModelGatewayError("MODEL_CONFIG_INVALID", "API Key 格式不合法（8-512 位可见 ASCII 字符，无空格）");
  }
  return key;
}

async function encryptKey(env: Env, plain: string): Promise<{ ciphertext: string; nonce: string; key_version: string; mask: string }> {
  if (!env.CREDENTIAL_MASTER_KEY) {
    throw new ModelGatewayError("MODEL_KEY_DECRYPT_FAILED", "服务端未配置 CREDENTIAL_MASTER_KEY，无法保存模型密钥");
  }
  const payload = await encryptSecret(plain, env.CREDENTIAL_MASTER_KEY, CREDENTIAL_KEY_VERSION);
  return { ciphertext: payload.ciphertext, nonce: payload.nonce, key_version: payload.keyVersion, mask: maskModelKey(plain) };
}

async function decryptKey(env: Env, ciphertext: string | null, nonce: string | null, keyVersion: string | null): Promise<string> {
  if (!ciphertext || !nonce) throw new ModelGatewayError("MODEL_CREDENTIAL_MISSING", "模型 API Key 未配置");
  if (!env.CREDENTIAL_MASTER_KEY) throw new ModelGatewayError("MODEL_KEY_DECRYPT_FAILED", "服务端未配置 CREDENTIAL_MASTER_KEY");
  try {
    return await decryptSecret({ ciphertext, nonce, keyVersion: keyVersion || CREDENTIAL_KEY_VERSION }, env.CREDENTIAL_MASTER_KEY);
  } catch {
    throw new ModelGatewayError("MODEL_KEY_DECRYPT_FAILED", "模型密钥解密失败（主密钥可能已变更），请重新录入 API Key");
  }
}

async function getConfig(env: Env, id: string): Promise<ModelConfigRow | null> {
  return await env.DB.prepare("SELECT * FROM ai_model_configs WHERE id = ?").bind(id).first<ModelConfigRow>();
}

function errorResponse(err: unknown): Response {
  if (err instanceof ModelGatewayError) {
    const status = err.status >= 400 && err.status <= 599 ? err.status : 400;
    return fail(status, err.code, err.message);
  }
  return fail(500, "INTERNAL_ERROR", "服务内部错误");
}

/** 直接调用供应商 API 的最小封装（带超时 / 客户端取消 / 状态码映射） */
async function callModel(
  config: Pick<ModelConfigRow, "provider" | "protocol" | "base_url" | "model" | "max_output_tokens" | "timeout_ms">,
  apiKey: string,
  messages: ModelMessage[],
  opts: { max_output_tokens?: number; temperature?: number; signal?: AbortSignal }
): Promise<{ parsed: ReturnType<typeof parseChatResponse>; duration_ms: number }> {
  // 防御性二次校验：即使 D1 中地址被篡改也不携带密钥请求非白名单主机
  const base = validateModelBaseUrl(config.provider, config.base_url);
  const built = buildChatRequest(
    { protocol: config.protocol as ModelProtocol, base_url: base, model: config.model, max_output_tokens: config.max_output_tokens },
    apiKey,
    messages,
    opts
  );
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = Math.max(1000, Math.min(config.timeout_ms || 20000, 60000));
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", onAbort);
  }
  const started = Date.now();
  try {
    let res: Response;
    try {
      res = await fetch(built.url, { method: built.method, headers: built.headers, body: built.body, signal: controller.signal });
    } catch {
      if (timedOut) throw new ModelGatewayError("MODEL_TIMEOUT", `模型请求超时（${timeoutMs}ms）`, { status: 504, retryable: true });
      if (opts.signal?.aborted) throw new ModelGatewayError("MODEL_ABORTED", "模型请求已被用户取消", { status: 499 });
      throw new ModelGatewayError("MODEL_UNAVAILABLE", "无法连接模型供应商服务", { status: 502, retryable: true });
    }
    if (!res.ok) {
      // 不读取/回显上游响应正文，避免任何凭据或敏感信息进入错误响应
      throw mapUpstreamStatus(res.status);
    }
    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      throw new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型供应商返回了非 JSON 响应", { status: 502, retryable: true });
    }
    const parsed = parseChatResponse(config.protocol as ModelProtocol, payload);
    return { parsed, duration_ms: Date.now() - started };
  } catch (err) {
    if (err instanceof ModelGatewayError) throw err;
    throw new ModelGatewayError("MODEL_UNAVAILABLE", "模型调用失败", { status: 502, retryable: true });
  } finally {
    clearTimeout(timer);
    if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
  }
}

async function recordUsageRow(
  env: Env,
  row: {
    id: string;
    request_id: string;
    config: ModelConfigRow;
    source: string;
    status: string;
    error_code?: string | null;
    prompt_tokens?: number | null;
    completion_tokens?: number | null;
    total_tokens?: number | null;
    duration_ms?: number | null;
    cost_status?: string;
    cost_amount?: number | null;
    currency?: string | null;
    created_at: string;
    finished_at?: string | null;
  }
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO ai_model_usage
      (id, request_id, config_id, provider, protocol, model, source, status, error_code, prompt_tokens, completion_tokens, total_tokens, duration_ms, cost_status, cost_amount, currency, created_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      row.id,
      row.request_id,
      row.config.id,
      row.config.provider,
      row.config.protocol,
      row.config.model,
      row.source,
      row.status,
      row.error_code ?? null,
      row.prompt_tokens ?? null,
      row.completion_tokens ?? null,
      row.total_tokens ?? null,
      row.duration_ms ?? null,
      row.cost_status ?? "unknown",
      row.cost_amount ?? null,
      row.currency ?? row.config.currency ?? "USD",
      row.created_at,
      row.finished_at ?? null
    )
    .run();
}

async function finishUsageRow(
  env: Env,
  id: string,
  patch: {
    status: string;
    error_code?: string | null;
    prompt_tokens?: number | null;
    completion_tokens?: number | null;
    total_tokens?: number | null;
    duration_ms?: number | null;
    cost_status?: string;
    cost_amount?: number | null;
    currency?: string | null;
    finished_at: string;
  }
): Promise<void> {
  await env.DB.prepare(
    `UPDATE ai_model_usage
        SET status = ?, error_code = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, duration_ms = ?, cost_status = ?, cost_amount = ?, currency = ?, finished_at = ?
      WHERE id = ?`
  )
    .bind(
      patch.status,
      patch.error_code ?? null,
      patch.prompt_tokens ?? null,
      patch.completion_tokens ?? null,
      patch.total_tokens ?? null,
      patch.duration_ms ?? null,
      patch.cost_status ?? "unknown",
      patch.cost_amount ?? null,
      patch.currency ?? null,
      patch.finished_at,
      id
    )
    .run();
}

function budgetConfigOf(row: ModelConfigRow): BudgetConfig {
  return {
    price_input_per_mtok: row.price_input_per_mtok,
    price_output_per_mtok: row.price_output_per_mtok,
    daily_budget: row.daily_budget,
    monthly_budget: row.monthly_budget,
    max_requests_per_day: row.max_requests_per_day,
    max_concurrency: row.max_concurrency,
    currency: row.currency || "USD"
  };
}

async function readSpend(env: Env, configId: string, now: Date) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const inflightCutoff = new Date(now.getTime() - 120_000).toISOString();
  const daily = await env.DB.prepare(
    "SELECT COALESCE(SUM(cost_amount), 0) AS cost FROM ai_model_usage WHERE config_id = ? AND status = 'success' AND created_at >= ?"
  )
    .bind(configId, dayStart)
    .first<{ cost: number }>();
  const monthly = await env.DB.prepare(
    "SELECT COALESCE(SUM(cost_amount), 0) AS cost FROM ai_model_usage WHERE config_id = ? AND status = 'success' AND created_at >= ?"
  )
    .bind(configId, monthStart)
    .first<{ cost: number }>();
  const requests = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM ai_model_usage WHERE config_id = ? AND source != 'test' AND created_at >= ?"
  )
    .bind(configId, dayStart)
    .first<{ cnt: number }>();
  const inflight = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM ai_model_usage WHERE config_id = ? AND status = 'in_flight' AND created_at >= ?"
  )
    .bind(configId, inflightCutoff)
    .first<{ cnt: number }>();
  return {
    dailyCost: Number(daily?.cost ?? 0),
    monthlyCost: Number(monthly?.cost ?? 0),
    todayRequests: Number(requests?.cnt ?? 0),
    inFlight: Number(inflight?.cnt ?? 0)
  };
}

async function saveChatMessage(env: Env, sessionId: string, role: string, content: string, usageId: string | null, at: string) {
  await env.DB.prepare(
    "INSERT INTO ai_model_chat_messages (id, session_id, role, content, usage_id, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(randomToken(12), sessionId, role, content, usageId, at)
    .run();
}

/* ------------------------------------------------------------------ */
/* 配置管理                                                             */
/* ------------------------------------------------------------------ */

async function handleCreateConfig(request: Request, env: Env): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(request);
  if (!body) return fail(400, "MODEL_CONFIG_INVALID", "请求体不是合法 JSON 或过大");
  try {
    const input = validateModelConfigInput(body, { requireKey: true });
    const apiKey = input.api_key as string;
    const enc = await encryptKey(env, apiKey);
    const existing = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM ai_model_configs").first<{ cnt: number }>();
    const isFirst = Number(existing?.cnt ?? 0) === 0;
    const wantDefault = body.is_default === true || isFirst;
    const id = `mdl_${randomToken(10)}`;
    const now = nowIso();
    if (wantDefault) await env.DB.prepare("UPDATE ai_model_configs SET is_default = 0").run();
    await env.DB.prepare(
      `INSERT INTO ai_model_configs
        (id, name, provider, protocol, base_url, model, api_key_ciphertext, api_key_nonce, api_key_mask, key_version,
         is_default, enabled, status, timeout_ms, max_output_tokens, daily_budget, monthly_budget, max_requests_per_day,
         max_concurrency, currency, price_input_per_mtok, price_output_per_mtok, price_source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending_verify', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        input.name,
        input.provider,
        input.protocol,
        input.base_url,
        input.model,
        enc.ciphertext,
        enc.nonce,
        enc.mask,
        enc.key_version,
        wantDefault ? 1 : 0,
        input.timeout_ms,
        input.max_output_tokens,
        input.daily_budget,
        input.monthly_budget,
        input.max_requests_per_day,
        input.max_concurrency,
        input.currency,
        input.price_input_per_mtok,
        input.price_output_per_mtok,
        input.price_source,
        now,
        now
      )
      .run();
    await env.DB.prepare(
      `INSERT INTO ai_model_key_history (id, config_id, ciphertext, nonce, mask, key_version, status, created_at, activated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL)`
    )
      .bind(`mkh_${randomToken(8)}`, id, enc.ciphertext, enc.nonce, enc.mask, enc.key_version, now)
      .run();
    const saved = await getConfig(env, id);
    return json({ success: true, data: saved ? publicModelConfig(saved) : null, message: "模型配置已保存，请执行连接测试验证后启用" });
  } catch (err) {
    return errorResponse(err);
  }
}

async function handlePatchConfig(request: Request, env: Env, id: string): Promise<Response> {
  const row = await getConfig(env, id);
  if (!row) return fail(404, "MODEL_CONFIG_NOT_FOUND", "模型配置不存在");
  const body = await readJson<Record<string, unknown>>(request);
  if (!body) return fail(400, "MODEL_CONFIG_INVALID", "请求体不是合法 JSON 或过大");
  try {
    const merged: Record<string, unknown> = {
      name: body.name !== undefined ? body.name : row.name,
      provider: body.provider !== undefined ? body.provider : row.provider,
      protocol: body.protocol !== undefined ? body.protocol : row.protocol,
      base_url: body.base_url !== undefined ? body.base_url : row.base_url,
      model: body.model !== undefined ? body.model : row.model,
      timeout_ms: body.timeout_ms !== undefined ? body.timeout_ms : row.timeout_ms,
      max_output_tokens: body.max_output_tokens !== undefined ? body.max_output_tokens : row.max_output_tokens,
      daily_budget: body.daily_budget !== undefined ? body.daily_budget : row.daily_budget,
      monthly_budget: body.monthly_budget !== undefined ? body.monthly_budget : row.monthly_budget,
      max_requests_per_day: body.max_requests_per_day !== undefined ? body.max_requests_per_day : row.max_requests_per_day,
      max_concurrency: body.max_concurrency !== undefined ? body.max_concurrency : row.max_concurrency,
      currency: body.currency !== undefined ? body.currency : row.currency,
      price_input_per_mtok: body.price_input_per_mtok !== undefined ? body.price_input_per_mtok : row.price_input_per_mtok,
      price_output_per_mtok: body.price_output_per_mtok !== undefined ? body.price_output_per_mtok : row.price_output_per_mtok,
      price_source: body.price_source !== undefined ? body.price_source : row.price_source
    };
    const input = validateModelConfigInput(merged, { requireKey: false });
    const now = nowIso();
    const endpointChanged = input.provider !== row.provider || input.protocol !== row.protocol || input.base_url !== row.base_url || input.model !== row.model;
    await env.DB.prepare(
      `UPDATE ai_model_configs
          SET name = ?, provider = ?, protocol = ?, base_url = ?, model = ?, timeout_ms = ?, max_output_tokens = ?,
              daily_budget = ?, monthly_budget = ?, max_requests_per_day = ?, max_concurrency = ?, currency = ?,
              price_input_per_mtok = ?, price_output_per_mtok = ?, price_source = ?, updated_at = ?
        WHERE id = ?`
    )
      .bind(
        input.name,
        input.provider,
        input.protocol,
        input.base_url,
        input.model,
        input.timeout_ms,
        input.max_output_tokens,
        input.daily_budget,
        input.monthly_budget,
        input.max_requests_per_day,
        input.max_concurrency,
        input.currency,
        input.price_input_per_mtok,
        input.price_output_per_mtok,
        input.price_source,
        now,
        id
      )
      .run();

    let pendingSet = false;
    if (body.api_key !== undefined && body.api_key !== null && body.api_key !== "") {
      const apiKey = validateApiKeyShape(body.api_key);
      const enc = await encryptKey(env, apiKey);
      // 新密钥先写入 pending_*，不覆盖现有 api_key_*；连接测试成功后才替换
      await env.DB.prepare(
        `UPDATE ai_model_configs
            SET pending_key_ciphertext = ?, pending_key_nonce = ?, pending_key_mask = ?, pending_key_version = ?, pending_key_created_at = ?, updated_at = ?
          WHERE id = ?`
      )
        .bind(enc.ciphertext, enc.nonce, enc.mask, enc.key_version, now, now, id)
        .run();
      await env.DB.prepare(
        `INSERT INTO ai_model_key_history (id, config_id, ciphertext, nonce, mask, key_version, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
        .bind(`mkh_${randomToken(8)}`, id, enc.ciphertext, enc.nonce, enc.mask, enc.key_version, now)
        .run();
      pendingSet = true;
    } else if (endpointChanged && row.status === "connected") {
      // 供应商/地址/模型变更后原验证结果失效
      await env.DB.prepare("UPDATE ai_model_configs SET status = 'pending_verify', enabled = 0, updated_at = ? WHERE id = ?").bind(now, id).run();
    }

    const saved = await getConfig(env, id);
    return ok({
      config: saved ? publicModelConfig(saved) : null,
      pending_key_set: pendingSet,
      message: pendingSet ? "新 API Key 已进入待验证状态，原可用密钥保持不变；连接测试成功后才替换" : "配置已更新"
    });
  } catch (err) {
    return errorResponse(err);
  }
}

async function handleTestConfig(request: Request, env: Env, id: string): Promise<Response> {
  const row = await getConfig(env, id);
  if (!row) return fail(404, "MODEL_CONFIG_NOT_FOUND", "模型配置不存在");
  const usingPending = Boolean(row.pending_key_ciphertext && row.pending_key_nonce);
  const cipher = usingPending ? row.pending_key_ciphertext : row.api_key_ciphertext;
  const nonce = usingPending ? row.pending_key_nonce : row.api_key_nonce;
  const version = usingPending ? row.pending_key_version : row.key_version;
  const now = nowIso();
  const usageId = `use_${randomToken(10)}`;
  const requestId = `req_${randomToken(8)}`;
  try {
    const apiKey = await decryptKey(env, cipher, nonce, version);
    // 连接测试为单次最小调用（max_output_tokens=16），不要求先配置预算；若已配置预算则仍执行超限检查
    const messages: ModelMessage[] = [{ role: "user", content: "ping" }];
    if (row.daily_budget !== null || row.monthly_budget !== null || row.price_input_per_mtok !== null) {
      const spend = await readSpend(env, id, new Date());
      const decision = checkBudgetPolicy(budgetConfigOf(row), spend, { promptTokens: estimatePromptTokens(messages), maxOutputTokens: 16 });
      if (!decision.allowed && decision.code === "MODEL_BUDGET_EXCEEDED") {
        throw new ModelGatewayError("MODEL_BUDGET_EXCEEDED", decision.message, { status: 429 });
      }
      if (!decision.allowed && decision.code === "MODEL_CONCURRENCY_LIMIT") {
        throw new ModelGatewayError("MODEL_CONCURRENCY_LIMIT", decision.message, { status: 429 });
      }
    }
    const started = Date.now();
    let parsed: ReturnType<typeof parseChatResponse> | null = null;
    let failure: ModelGatewayError | null = null;
    try {
      const out = await callModel({ ...row, timeout_ms: Math.min(row.timeout_ms || 15000, 15000) }, apiKey, messages, {
        max_output_tokens: 16,
        signal: request.signal
      });
      parsed = out.parsed;
    } catch (err) {
      failure = err instanceof ModelGatewayError ? err : new ModelGatewayError("MODEL_UNAVAILABLE", "模型连接测试失败", { status: 502 });
    }
    const duration = Date.now() - started;
    if (failure || !parsed) {
      const err = failure ?? new ModelGatewayError("INVALID_MODEL_RESPONSE", "模型响应无效", { status: 502 });
      await recordUsageRow(env, {
        id: usageId,
        request_id: requestId,
        config: row,
        source: "test",
        status: "error",
        error_code: err.code,
        duration_ms: duration,
        cost_status: "unknown",
        created_at: now,
        finished_at: nowIso()
      });
      if (usingPending) {
        // 新密钥验证失败：保留原有可用配置与状态，仅记录 pending 失败
        return fail(400, "MODEL_KEY_REPLACEMENT_FAILED", `新 API Key 验证失败（${err.code}），已保留原有可用配置`, {
          error_code: err.code,
          upstream_error: err.message,
          using_pending_key: true,
          active_key_untouched: true
        });
      }
      await env.DB.prepare(
        "UPDATE ai_model_configs SET status = 'error', last_error_code = ?, last_error_message = ?, updated_at = ? WHERE id = ?"
      )
        .bind(err.code, err.message, nowIso(), id)
        .run();
      return fail(400, err.code, err.message, { error_code: err.code, using_pending_key: false });
    }

    const cost = computeUsageCost({ prompt_tokens: parsed.prompt_tokens, completion_tokens: parsed.completion_tokens }, budgetConfigOf(row));
    await recordUsageRow(env, {
      id: usageId,
      request_id: requestId,
      config: row,
      source: "test",
      status: "success",
      prompt_tokens: parsed.prompt_tokens,
      completion_tokens: parsed.completion_tokens,
      total_tokens: parsed.total_tokens,
      duration_ms: duration,
      cost_status: cost.cost_status,
      cost_amount: cost.cost_amount,
      currency: cost.currency,
      created_at: now,
      finished_at: nowIso()
    });

    const verifiedAt = nowIso();
    if (usingPending) {
      await env.DB.prepare(
        `UPDATE ai_model_key_history SET status = 'retired', retired_at = ? WHERE config_id = ? AND status = 'active'`
      )
        .bind(verifiedAt, id)
        .run();
      await env.DB.prepare(
        `UPDATE ai_model_configs
            SET api_key_ciphertext = pending_key_ciphertext, api_key_nonce = pending_key_nonce, api_key_mask = pending_key_mask, key_version = pending_key_version,
                pending_key_ciphertext = NULL, pending_key_nonce = NULL, pending_key_mask = NULL, pending_key_version = NULL, pending_key_created_at = NULL,
                status = 'connected', last_error_code = NULL, last_error_message = NULL, last_verified_at = ?, updated_at = ?
          WHERE id = ?`
      )
        .bind(verifiedAt, verifiedAt, id)
        .run();
      await env.DB.prepare(
        `UPDATE ai_model_key_history SET status = 'active', activated_at = ? WHERE config_id = ? AND status = 'pending'`
      )
        .bind(verifiedAt, id)
        .run();
    } else {
      await env.DB.prepare(
        "UPDATE ai_model_configs SET status = 'connected', last_error_code = NULL, last_error_message = NULL, last_verified_at = ?, updated_at = ? WHERE id = ?"
      )
        .bind(verifiedAt, verifiedAt, id)
        .run();
    }
    const saved = await getConfig(env, id);
    return ok({
      verified: true,
      key_replaced: usingPending,
      config: saved ? publicModelConfig(saved) : null,
      probe: {
        reply_preview: parsed.content.slice(0, 80),
        model: parsed.model || row.model,
        duration_ms: duration,
        usage: { prompt_tokens: parsed.prompt_tokens, completion_tokens: parsed.completion_tokens, total_tokens: parsed.total_tokens }
      },
      message: usingPending ? "新 API Key 验证成功并已替换为当前密钥" : "连接测试成功"
    });
  } catch (err) {
    if (err instanceof ModelGatewayError) {
      await recordUsageRow(env, {
        id: usageId,
        request_id: requestId,
        config: row,
        source: "test",
        status: "error",
        error_code: err.code,
        cost_status: "unknown",
        created_at: now,
        finished_at: nowIso()
      }).catch(() => undefined);
    }
    return errorResponse(err);
  }
}

async function handleRollbackKey(env: Env, id: string): Promise<Response> {
  const row = await getConfig(env, id);
  if (!row) return fail(404, "MODEL_CONFIG_NOT_FOUND", "模型配置不存在");
  const prev = await env.DB.prepare(
    "SELECT * FROM ai_model_key_history WHERE config_id = ? AND status = 'retired' AND ciphertext IS NOT NULL ORDER BY retired_at DESC LIMIT 1"
  )
    .bind(id)
    .first<{ id: string; ciphertext: string; nonce: string; mask: string; key_version: string }>();
  if (!prev) return fail(404, "MODEL_KEY_HISTORY_EMPTY", "没有可回滚的历史密钥");
  const now = nowIso();
  await env.DB.prepare(
    `UPDATE ai_model_configs
        SET pending_key_ciphertext = ?, pending_key_nonce = ?, pending_key_mask = ?, pending_key_version = ?, pending_key_created_at = ?, updated_at = ?
      WHERE id = ?`
  )
    .bind(prev.ciphertext, prev.nonce, prev.mask, prev.key_version, now, now, id)
    .run();
  await env.DB.prepare(
    `INSERT INTO ai_model_key_history (id, config_id, ciphertext, nonce, mask, key_version, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  )
    .bind(`mkh_${randomToken(8)}`, id, prev.ciphertext, prev.nonce, prev.mask, prev.key_version, now)
    .run();
  return ok({ pending_key_mask: prev.mask, message: "已将上一把历史密钥恢复为待验证密钥，请执行连接测试确认后生效" });
}

/* ------------------------------------------------------------------ */
/* 对话与用量                                                           */
/* ------------------------------------------------------------------ */

async function handleChat(request: Request, env: Env): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(request);
  if (!body) return fail(400, "MODEL_REQUEST_INVALID", "请求体不是合法 JSON 或过大");
  // 先做配置解析，model 不可用时明确返回对应错误码，绝不用规则回复冒充
  let row: ModelConfigRow | null = null;
  if (typeof body.config_id === "string" && body.config_id) {
    row = await getConfig(env, body.config_id);
    if (!row) return fail(404, "MODEL_NOT_CONFIGURED", "指定的模型配置不存在", { mode: "model" });
  } else {
    row = await env.DB.prepare("SELECT * FROM ai_model_configs WHERE enabled = 1 AND status = 'connected' ORDER BY is_default DESC, updated_at DESC LIMIT 1").first<ModelConfigRow>();
    if (!row) return fail(400, "MODEL_NOT_CONFIGURED", "内置模型尚未配置或未启用，请先在第 12 页完成模型配置与连接测试", { mode: "model_unconfigured" });
  }
  if (row.enabled !== 1 || row.status === "disabled") {
    return fail(400, "MODEL_DISABLED", "该模型配置已停用", { mode: "model" });
  }
  if (row.status !== "connected") {
    return fail(400, "MODEL_NOT_VERIFIED", "该模型配置尚未通过连接测试，请先验证", { mode: "model_connection_failed" });
  }

  let messages: ModelMessage[];
  try {
    messages = validateMessages(body.messages);
  } catch (err) {
    return errorResponse(err);
  }

  const now = new Date();
  const nowText = now.toISOString();
  const usageId = `use_${randomToken(10)}`;
  const requestId = `req_${randomToken(8)}`;
  const temperature = typeof body.temperature === "number" && body.temperature >= 0 && body.temperature <= 2 ? body.temperature : undefined;
  const maxOutput = typeof body.max_output_tokens === "number" ? Math.max(16, Math.min(Math.floor(body.max_output_tokens), row.max_output_tokens, 8192)) : row.max_output_tokens;

  try {
    const apiKey = await decryptKey(env, row.api_key_ciphertext, row.api_key_nonce, row.key_version);
    validateModelBaseUrl(row.provider, row.base_url);

    const spend = await readSpend(env, row.id, now);
    const decision = checkBudgetPolicy(budgetConfigOf(row), spend, {
      promptTokens: estimatePromptTokens(messages),
      maxOutputTokens: maxOutput
    });
    if (!decision.allowed) {
      const status = decision.code === "MODEL_BUDGET_NOT_CONFIGURED" ? 400 : 429;
      await recordUsageRow(env, {
        id: usageId,
        request_id: requestId,
        config: row,
        source: typeof body.source === "string" ? body.source.slice(0, 20) : "manual",
        status: "rejected",
        error_code: decision.code,
        cost_status: "unknown",
        created_at: nowText,
        finished_at: nowIso()
      }).catch(() => undefined);
      return fail(status, decision.code, decision.message, { mode: "model" });
    }

    // 预占并发槽位
    await recordUsageRow(env, {
      id: usageId,
      request_id: requestId,
      config: row,
      source: typeof body.source === "string" ? body.source.slice(0, 20) : "manual",
      status: "in_flight",
      cost_status: "unknown",
      created_at: nowText
    });

    const started = Date.now();
    let parsed: ReturnType<typeof parseChatResponse>;
    try {
      const out = await callModel(row, apiKey, messages, { max_output_tokens: maxOutput, temperature, signal: request.signal });
      parsed = out.parsed;
    } catch (err) {
      const gw = err instanceof ModelGatewayError ? err : new ModelGatewayError("MODEL_UNAVAILABLE", "模型调用失败", { status: 502 });
      await finishUsageRow(env, usageId, {
        status: "error",
        error_code: gw.code,
        duration_ms: Date.now() - started,
        cost_status: "unknown",
        finished_at: nowIso()
      });
      await env.DB.prepare(
        "UPDATE ai_model_configs SET last_error_code = ?, last_error_message = ?, updated_at = ? WHERE id = ?"
      )
        .bind(gw.code, gw.message, nowIso(), row.id)
        .run()
        .catch(() => undefined);
      return fail(gw.status >= 400 && gw.status <= 599 ? gw.status : 502, gw.code, gw.message, { mode: "model", request_id: requestId });
    }

    const duration = Date.now() - started;
    const cost = computeUsageCost({ prompt_tokens: parsed.prompt_tokens, completion_tokens: parsed.completion_tokens }, budgetConfigOf(row));
    await finishUsageRow(env, usageId, {
      status: "success",
      prompt_tokens: parsed.prompt_tokens,
      completion_tokens: parsed.completion_tokens,
      total_tokens: parsed.total_tokens,
      duration_ms: duration,
      cost_status: cost.cost_status,
      cost_amount: cost.cost_amount,
      currency: cost.currency,
      finished_at: nowIso()
    });

    // 会话与消息落库（多轮历史）；此处失败不影响已成功的模型回复
    let sessionId = typeof body.session_id === "string" && body.session_id ? body.session_id : null;
    let sessionWarning: string | null = null;
    try {
      if (sessionId) {
        const exists = await env.DB.prepare("SELECT id FROM ai_model_chat_sessions WHERE id = ?").bind(sessionId).first<{ id: string }>();
        if (!exists) return fail(404, "MODEL_SESSION_NOT_FOUND", "会话不存在", { mode: "model" });
      } else {
        sessionId = `mcs_${randomToken(10)}`;
        const firstUser = messages.find((m) => m.role === "user")?.content ?? "新会话";
        await env.DB.prepare("INSERT INTO ai_model_chat_sessions (id, title, config_id, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(sessionId, firstUser.slice(0, 40), row.id, parsed.model || row.model, nowText, nowIso())
          .run();
      }
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      if (lastUser) await saveChatMessage(env, sessionId, "user", lastUser.content, null, nowText);
      await saveChatMessage(env, sessionId, "assistant", parsed.content, usageId, nowIso());
      await env.DB.prepare("UPDATE ai_model_chat_sessions SET updated_at = ? WHERE id = ?").bind(nowIso(), sessionId).run();
    } catch {
      sessionWarning = "会话历史保存失败，但模型回复已成功生成";
    }

    return ok({
      mode: "model",
      session_id: sessionId,
      session_warning: sessionWarning,
      request_id: requestId,
      reply: parsed.content,
      model: parsed.model || row.model,
      config: { id: row.id, name: row.name, provider: row.provider, protocol: row.protocol, model: row.model },
      usage: {
        prompt_tokens: parsed.prompt_tokens,
        completion_tokens: parsed.completion_tokens,
        total_tokens: parsed.total_tokens,
        duration_ms: duration
      },
      cost: { cost_status: cost.cost_status, cost_amount: cost.cost_amount, currency: cost.currency }
    });
  } catch (err) {
    if (err instanceof ModelGatewayError) {
      await finishUsageRow(env, usageId, {
        status: "error",
        error_code: err.code,
        cost_status: "unknown",
        finished_at: nowIso()
      }).catch(() => undefined);
    }
    return errorResponse(err);
  }
}

async function handleUsage(env: Env, url: URL): Promise<Response> {
  const daysRaw = Number(url.searchParams.get("days") ?? 7);
  const days = Number.isFinite(daysRaw) ? Math.max(1, Math.min(90, Math.floor(daysRaw))) : 7;
  const configId = url.searchParams.get("config_id") || null;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rowsRes = configId
    ? await env.DB.prepare("SELECT * FROM ai_model_usage WHERE created_at >= ? AND config_id = ? ORDER BY created_at DESC LIMIT 2000").bind(since, configId).all<Record<string, any>>()
    : await env.DB.prepare("SELECT * FROM ai_model_usage WHERE created_at >= ? ORDER BY created_at DESC LIMIT 2000").bind(since).all<Record<string, any>>();
  const rows = rowsRes.results ?? [];
  const summary = summarizeUsage(
    rows.filter((r) => r.status !== "in_flight").map((r) => ({
      status: r.status,
      prompt_tokens: r.prompt_tokens ?? null,
      completion_tokens: r.completion_tokens ?? null,
      total_tokens: r.total_tokens ?? null,
      cost_status: r.cost_status ?? "unknown",
      cost_amount: r.cost_amount ?? null,
      duration_ms: r.duration_ms ?? null
    }))
  );
  const recent = rows.slice(0, 50).map((r) => ({
    id: r.id,
    request_id: r.request_id,
    config_id: r.config_id,
    provider: r.provider,
    protocol: r.protocol,
    model: r.model,
    source: r.source,
    status: r.status,
    error_code: r.error_code ?? null,
    prompt_tokens: r.prompt_tokens ?? null,
    completion_tokens: r.completion_tokens ?? null,
    total_tokens: r.total_tokens ?? null,
    duration_ms: r.duration_ms ?? null,
    cost_status: r.cost_status ?? "unknown",
    cost_amount: r.cost_amount ?? null,
    currency: r.currency ?? null,
    created_at: r.created_at
  }));
  return ok({ days, summary, recent });
}

/* ------------------------------------------------------------------ */
/* 入口                                                                 */
/* ------------------------------------------------------------------ */

export async function handleModelsApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const mutating = method !== "GET" && method !== "HEAD";

  const gate = await requireAuth(request, env, mutating);
  if (!gate.ok) return gate.response;
  if (mutating && !isSameOrigin(request, allowedOrigins(request))) {
    return fail(403, "ORIGIN_REJECTED", "来源校验失败");
  }

  const rel = path.replace(/^\/api\/models/, "") || "/";

  try {
    if (rel === "/meta" && method === "GET") {
      return ok({
        providers: Object.values(MODEL_PROVIDERS).map((p) => ({ id: p.id, label: p.label, protocols: p.protocols, hosts: p.hosts, path_prefix: p.pathPrefix, docs: p.docs })),
        modes: [
          { id: "rule", label: "规则助手", available: true, note: "确定性规则与意图引擎，保留原有业务能力" },
          { id: "model", label: "内置模型助手", available: true, note: "需在软件对接中心配置官方模型 API 并通过连接测试" },
          { id: "model_unconfigured", label: "模型未配置", available: true },
          { id: "model_connection_failed", label: "模型连接失败", available: true },
          { id: "model_service_unavailable", label: "模型服务不可用", available: true }
        ]
      });
    }

    if (rel === "/status" && method === "GET") {
      const configs = await env.DB.prepare("SELECT id, name, provider, protocol, model, enabled, status, is_default, last_error_code, last_verified_at FROM ai_model_configs ORDER BY is_default DESC, updated_at DESC").all<Record<string, any>>();
      const list = configs.results ?? [];
      const active = list.find((c) => c.enabled === 1 && c.status === "connected") ?? null;
      return ok({
        rule_assistant: { available: true, engine: "deterministic-rules" },
        builtin_model: {
          configured: list.length > 0,
          available: Boolean(active),
          state: active ? "model" : list.length === 0 ? "model_unconfigured" : "model_connection_failed",
          default_config_id: active ? active.id : null,
          default_model: active ? active.model : null,
          configs: list
        }
      });
    }

    if (rel === "/configs" && method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM ai_model_configs ORDER BY is_default DESC, updated_at DESC").all<ModelConfigRow>();
      return ok({ configs: (res.results ?? []).map(publicModelConfig) });
    }
    if (rel === "/configs" && method === "POST") {
      return await handleCreateConfig(request, env);
    }

    const cfgMatch = rel.match(/^\/configs\/([^/]+)$/);
    if (cfgMatch) {
      const id = decodeURIComponent(cfgMatch[1]);
      if (method === "GET") {
        const row = await getConfig(env, id);
        if (!row) return fail(404, "MODEL_CONFIG_NOT_FOUND", "模型配置不存在");
        return ok({ config: publicModelConfig(row) });
      }
      if (method === "PATCH") return await handlePatchConfig(request, env, id);
      return fail(405, "METHOD_NOT_ALLOWED", "不支持的请求方法");
    }

    const actionMatch = rel.match(/^\/configs\/([^/]+)\/(test|enable|disable|default|keys\/rollback)$/);
    if (actionMatch && method === "POST") {
      const id = decodeURIComponent(actionMatch[1]);
      const action = actionMatch[2];
      if (action === "test") return await handleTestConfig(request, env, id);
      if (action === "keys/rollback") return await handleRollbackKey(env, id);
      const row = await getConfig(env, id);
      if (!row) return fail(404, "MODEL_CONFIG_NOT_FOUND", "模型配置不存在");
      const now = nowIso();
      if (action === "enable") {
        if (row.status !== "connected" || !row.api_key_ciphertext) {
          return fail(400, "MODEL_NOT_VERIFIED", "请先完成连接测试并验证成功后再启用");
        }
        await env.DB.prepare("UPDATE ai_model_configs SET enabled = 1, updated_at = ? WHERE id = ?").bind(now, id).run();
        return ok({ enabled: true, message: "模型配置已启用" });
      }
      if (action === "disable") {
        await env.DB.prepare("UPDATE ai_model_configs SET enabled = 0, is_default = 0, updated_at = ? WHERE id = ?").bind(now, id).run();
        return ok({ enabled: false, message: "模型配置已停用" });
      }
      if (action === "default") {
        if (row.enabled !== 1) return fail(400, "MODEL_DISABLED", "请先启用该模型配置再设为默认");
        await env.DB.prepare("UPDATE ai_model_configs SET is_default = 0").run();
        await env.DB.prepare("UPDATE ai_model_configs SET is_default = 1, updated_at = ? WHERE id = ?").bind(now, id).run();
        return ok({ is_default: true, message: "已设为默认模型" });
      }
    }

    if (rel === "/chat" && method === "POST") {
      return await handleChat(request, env);
    }

    if (rel === "/usage" && method === "GET") {
      return await handleUsage(env, url);
    }

    if (rel === "/sessions" && method === "GET") {
      const res = await env.DB.prepare(
        `SELECT s.id, s.title, s.config_id, s.model, s.created_at, s.updated_at,
                (SELECT COUNT(*) FROM ai_model_chat_messages m WHERE m.session_id = s.id) AS message_count
           FROM ai_model_chat_sessions s ORDER BY s.updated_at DESC LIMIT 30`
      ).all<Record<string, any>>();
      return ok({ sessions: res.results ?? [] });
    }
    const sessMatch = rel.match(/^\/sessions\/([^/]+)$/);
    if (sessMatch && method === "GET") {
      const id = decodeURIComponent(sessMatch[1]);
      const session = await env.DB.prepare("SELECT * FROM ai_model_chat_sessions WHERE id = ?").bind(id).first<Record<string, any>>();
      if (!session) return fail(404, "MODEL_SESSION_NOT_FOUND", "会话不存在");
      const msgs = await env.DB.prepare("SELECT id, role, content, usage_id, created_at FROM ai_model_chat_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 200").bind(id).all<Record<string, any>>();
      return ok({ session, messages: msgs.results ?? [] });
    }

    if (rel === "/identity/audit" && method === "GET") {
      const audit = await auditUnmappedStores(env.DB);
      return ok({
        ...audit,
        note: "仅只读检查，未映射店铺不会被自动归入任何默认客户；请先确认归属后再建立授权关系"
      });
    }

    return fail(404, "NOT_FOUND", "接口不存在");
  } catch (err) {
    return errorResponse(err);
  }
}
