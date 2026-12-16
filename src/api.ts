/**
 * 管理 API 处理器
 */

import * as db from "./db";
import { fail, isSameOrigin, json, ok, readJson } from "./http";
import { handleLogin, handleLogout, handleSessionInfo, requireAuth } from "./auth";
import { encryptSecret, hashPassword, verifyPassword } from "./crypto";
import { ADAPTERS, computeStatus, runCheck, type AdapterId } from "./integrations";
import {
  APP_SUBTITLE,
  APP_VERSION,
  CREDENTIAL_KEY_VERSION,
  DEFAULT_ALLOWED_HOSTS,
  LINGXING_MCP_HEADER,
  LINGXING_MCP_URL,
  LOG_DEFAULT_LIMIT,
  LOG_MAX_LIMIT,
  MCP_MAX_PER_MINUTE,
  MCP_TIMEOUT_MS,
  PASSWORD_MIN_LENGTH,
  PBKDF2_ITERATIONS,
  SESSION_MAX_LIFETIME_HOURS,
  SESSION_TTL_HOURS,
  STATUS_LABELS
} from "./config";
import { redact, validateServiceUrl } from "./security";
import { handshake, listTools as mcpListTools, type McpTool } from "./mcp";
import { handleSetupInit, handleSetupStatus } from "./setup";
import { handleAiApi } from "./ai-api";
import { handleProductsApi } from "./products-api";
import { handleOperationsApi } from "./operations-api";
import { handleIntelligenceApi } from "./intelligence-api";
import type { CredentialRow, Env, IntegrationRow } from "./types";

const ALLOWED_ORIGIN_HOSTS = ["ai-1.sorilo-uk.com"];

function allowedOrigins(request: Request): string[] {
  const host = (request.headers.get("host") || "").toLowerCase();
  const list = [...ALLOWED_ORIGIN_HOSTS];
  if (host && !list.includes(host)) list.push(host);
  return list;
}

export function makeMask(secret: string): string {
  if (secret.length <= 8) return "••••••";
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

function publicCredential(c: CredentialRow) {
  return {
    id: c.id,
    label: c.label,
    status: c.status,
    mask: c.mask || "••••••",
    created_at: c.created_at,
    activated_at: c.activated_at,
    retired_at: c.retired_at,
    last_verified_at: c.last_verified_at,
    header_name: c.header_name ?? null,
    account_note: c.account_note ?? null,
    base_url: c.base_url ?? null
  };
}

function publicIntegration(
  i: IntegrationRow,
  extra: { credentialCount: number; activeCredential: CredentialRow | null }
) {
  const adapter = (i.adapter as AdapterId) ?? "unsupported";
  const meta = ADAPTERS[adapter] ?? ADAPTERS.unsupported;
  return {
    key: i.key,
    name: i.name,
    description: i.description,
    category: i.category,
    base_url: i.base_url,
    auth_type: i.auth_type,
    adapter: i.adapter,
    is_mcp: i.adapter === "mcp",
    adapter_label: meta.label,
    adapter_note: meta.note,
    business_level: meta.businessLevel,
    enabled: i.enabled === 1,
    status: i.status,
    status_label: STATUS_LABELS[i.status] ?? i.status,
    last_checked_at: i.last_checked_at,
    last_error: i.last_error,
    credential_count: extra.credentialCount,
    active_credential: extra.activeCredential
      ? {
          id: extra.activeCredential.id,
          label: extra.activeCredential.label,
          mask: extra.activeCredential.mask || "••••••"
        }
      : null
  };
}

async function loadIntegrationDetail(env: Env, key: string) {
  const integration = await db.getIntegration(env.DB, key);
  if (!integration) return null;
  const creds = await db.listCredentials(env.DB, integration.id);
  const active = creds.find((c) => c.status === "active") ?? null;
  return { integration, creds, active };
}

/** 用指定凭证执行检测，并回写模块状态与检测记录 */
export async function runIntegrationCheck(
  env: Env,
  integration: IntegrationRow,
  credential: CredentialRow | null,
  trigger: "manual" | "activation"
): Promise<{ result: Awaited<ReturnType<typeof runCheck>>; checkId: string }> {
  const adapter = (integration.adapter as AdapterId) ?? "unsupported";

  if (!credential && adapter !== "unsupported") {
    const result = {
      ok: false,
      status: "error" as const,
      httpStatus: null,
      latencyMs: 0,
      code: "NO_CREDENTIAL",
      message: "尚未录入有效凭证"
    };
    const checkId = await db.insertCheck(env.DB, integration.id, null, result);
    await db.setIntegrationStatus(env.DB, integration.key, "unconfigured", result.message, db.nowIso());
    return { result, checkId };
  }

  let secret = "";
  if (credential && env.CREDENTIAL_MASTER_KEY) {
    try {
      secret = await decryptText(env, credential);
    } catch {
      const result = {
        ok: false,
        status: "error" as const,
        httpStatus: null,
        latencyMs: 0,
        code: "DECRYPT_FAILED",
        message: "凭证解密失败，请重新录入"
      };
      const checkId = await db.insertCheck(env.DB, integration.id, credential.id, result);
      await db.setIntegrationStatus(env.DB, integration.key, "error", result.message, db.nowIso());
      return { result, checkId };
    }
  }

  const result = await runCheck(adapter, {
    baseUrl: credential?.base_url || integration.base_url,
    secret,
    headerName: credential?.header_name || LINGXING_MCP_HEADER,
    timeoutMs: adapter === "mcp" ? MCP_TIMEOUT_MS : 8000
  });

  const checkId = await db.insertCheck(env.DB, integration.id, credential ? credential.id : null, {
    ...result,
    message: redact(result.message, 240)
  });

  const computed = computeStatus({
    enabled: integration.enabled === 1,
    adapter,
    hasActiveCredential: Boolean(credential),
    lastCheckOk: result.ok,
    lastCheckStatus: result.status
  });
  const status = result.status === "unsupported" ? "pending_verify" : computed;
  const message = result.status === "unsupported" ? ADAPTERS.unsupported.note : redact(result.message, 240);

  await db.setIntegrationStatus(env.DB, integration.key, status, result.ok ? null : message, db.nowIso());

  await db.writeAudit(env.DB, {
    category: "check",
    action: `integration_check_${trigger}`,
    target: integration.key,
    detail: {
      status: result.status,
      http: result.httpStatus,
      latency_ms: result.latencyMs,
      code: result.code
    }
  });

  return { result, checkId };
}

async function decryptText(env: Env, credential: CredentialRow): Promise<string> {
  const { decryptSecret } = await import("./crypto");
  return decryptSecret(
    { ciphertext: credential.ciphertext, nonce: credential.nonce, keyVersion: credential.key_version },
    env.CREDENTIAL_MASTER_KEY as string
  );
}


/* ---------------------- 领星 MCP 状态与工具 ---------------------- */

function parseTools(json: string | null | undefined): McpTool[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json) as McpTool[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function serializeTools(tools: McpTool[] | null, max: number): string | null {
  if (!tools) return null;
  return JSON.stringify(tools.slice(0, max));
}

async function buildMcpState(
  env: Env,
  integration: IntegrationRow,
  creds: CredentialRow[],
  active: CredentialRow | null
) {
  const profile = active ? await db.getMcpProfile(env.DB, active.id) : null;
  const tools = parseTools(profile?.tools_json);
  return {
    base_url: active?.base_url || integration.base_url || LINGXING_MCP_URL,
    header_name: active?.header_name || LINGXING_MCP_HEADER,
    mask: active?.mask || null,
    account_label: active?.label || null,
    account_note: active?.account_note || null,
    protocol_version: profile?.protocol_version || null,
    server_name: profile?.server_name || null,
    server_version: profile?.server_version || null,
    tools_count: profile?.tools_count ?? tools.length,
    tools: tools.map((t) => ({ name: t.name, description: t.description || "" })),
    business_tools_count: profile?.business_tools_count ?? null,
    has_more: Boolean(profile?.next_cursor),
    connected_at: profile?.connected_at || null,
    status: integration.status,
    status_label: STATUS_LABELS[integration.status] ?? integration.status,
    last_checked_at: integration.last_checked_at,
    last_error: integration.last_error,
    defaults: { url: LINGXING_MCP_URL, header_name: LINGXING_MCP_HEADER },
    accounts: creds.map((c) => ({
      id: c.id,
      label: c.label,
      mask: c.mask || "••••••",
      account_note: c.account_note || null,
      header_name: c.header_name || LINGXING_MCP_HEADER,
      base_url: c.base_url || integration.base_url,
      status: c.status,
      is_active: c.status === "active",
      last_verified_at: c.last_verified_at,
      created_at: c.created_at
    }))
  };
}

/** 把 MCP 失败结果写回状态（不破坏其他账号的有效连接） */
async function applyMcpFailure(
  env: Env,
  integration: IntegrationRow,
  credential: CredentialRow,
  result: { status: string; code: string; message: string; httpStatus: number | null; latencyMs: number },
  fallbackStatus?: string | null
) {
  await db.insertCheck(env.DB, integration.id, credential.id, result as never);
  if (credential.status !== "active") {
    await db.updateCredentialStatus(env.DB, credential.id, "failed", false);
  }
  const hasOtherActive = await db.getActiveCredential(env.DB, integration.id);
  if (credential.status === "active" || !hasOtherActive) {
    await db.setIntegrationStatus(env.DB, integration.key, result.status, redact(result.message, 240), db.nowIso());
  } else {
    // 已有其他有效连接：只记录最近一次失败原因，状态回落到切换前的值
    await db.setIntegrationStatus(
      env.DB,
      integration.key,
      fallbackStatus || "connected",
      redact(result.message, 240),
      db.nowIso()
    );
  }
  await db.writeAudit(env.DB, {
    category: "check",
    action: "mcp_connect_failed",
    target: integration.key,
    detail: { code: result.code, status: result.status, credential_id: credential.id }
  });
}

/* ----------------------------- 路由分发 ----------------------------- */

export async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();

  // 公开：健康检查（不含任何管理数据）
  if (path === "/api/health" && method === "GET") {
    let dbOk = false;
    try {
      const row = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
      dbOk = row?.ok === 1;
    } catch {
      dbOk = false;
    }
    return json({
      success: true,
      service: "ai-1",
      version: env.APP_VERSION || APP_VERSION,
      status: dbOk ? "ok" : "degraded",
      database: dbOk ? "ok" : "error",
      time: db.nowIso()
    });
  }

  // 管理员密码安全初始化（一次性，受 SETUP_TOKEN 保护）
  if (path === "/api/setup/status" && method === "GET") {
    return await handleSetupStatus(env);
  }
  if (path === "/api/setup/init" && method === "POST") {
    return await handleSetupInit(request, env);
  }

  if (path === "/api/auth/login" && method === "POST") {
    if (!isSameOrigin(request, allowedOrigins(request))) return fail(403, "ORIGIN_REJECTED", "来源校验失败");
    return await handleLogin(request, env);
  }
  if (path === "/api/auth/logout" && method === "POST") {
    if (!isSameOrigin(request, allowedOrigins(request))) return fail(403, "ORIGIN_REJECTED", "来源校验失败");
    return await handleLogout(request, env);
  }
  if (path === "/api/session" && method === "GET") {
    return await handleSessionInfo(request, env);
  }
  // 修改密码：当前密码 + 会话双要素，需先通过会话校验
  if (path === "/api/auth/change-password" && method === "POST") {
    const gate = await requireAuth(request, env, true);
    if (!gate.ok) return gate.response;
    if (!isSameOrigin(request, allowedOrigins(request))) return fail(403, "ORIGIN_REJECTED", "来源校验失败");
    return await changePassword(request, env, gate.ctx.session.id);
  }

  // 以下全部需要登录
  const mutating = method !== "GET" && method !== "HEAD";
  const gate = await requireAuth(request, env, mutating);
  if (!gate.ok) return gate.response;
  if (mutating && !isSameOrigin(request, allowedOrigins(request))) {
    return fail(403, "ORIGIN_REJECTED", "来源校验失败");
  }

  /* ---------------- 系统总览 ---------------- */

  /* ---------------- AI 智能账号 / MCP 网关 ---------------- */
  if (path.startsWith("/api/ai/")) {
    return await handleAiApi(request, env, url);
  }

  /* ---------------- 产品资料库 ---------------- */
  if (path.startsWith("/api/products")) {
    return await handleProductsApi(request, env, url);
  }

  /* ---------------- 产品运营管理中心 ---------------- */
  if (path.startsWith("/api/operations")) {
    return await handleOperationsApi(request, env, url);
  }

  /* ---------------- AI 智能运营中枢 ---------------- */
  if (path.startsWith("/api/intel")) {
    return await handleIntelligenceApi(request, env, url);
  }

  if (path === "/api/overview" && method === "GET") {
    const integrations = await db.listIntegrations(env.DB);
    const byStatus = await db.countIntegrationsByStatus(env.DB);
    const checks = await db.recentChecks(env.DB, 5);
    const logs = await db.listAudit(env.DB, null, 8);

    const connected = byStatus["connected"] ?? 0;
    const abnormal = (byStatus["error"] ?? 0) + (byStatus["credential_invalid"] ?? 0);
    const unconnected =
      (byStatus["unconfigured"] ?? 0) + (byStatus["pending_verify"] ?? 0) + (byStatus["disabled"] ?? 0);

    const deployment = await env.DB.prepare(
      "SELECT version, commit_sha, deployed_at, environment FROM deployment_records ORDER BY deployed_at DESC LIMIT 1"
    ).first<{ version: string; commit_sha: string | null; deployed_at: string; environment: string }>();

    let dbStatus = "ok";
    try {
      await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    } catch {
      dbStatus = "error";
    }

    const workflowRow = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM workflow_definitions) AS defs, (SELECT COUNT(*) FROM workflow_runs) AS runs"
    ).first<{ defs: number; runs: number }>();

    return ok({
      app: {
        name: "AI-1",
        subtitle: APP_SUBTITLE,
        version: env.APP_VERSION || APP_VERSION,
        env: env.APP_ENV || "production"
      },
      status: dbStatus === "ok" ? "ok" : "degraded",
      runtime: {
        worker: { name: "ai-1", status: "running" },
        d1: { database: "ai-1-db", status: dbStatus },
        storage: { r2: "未启用", note: "本阶段未创建对象存储资源" }
      },
      deployment: deployment
        ? {
            version: deployment.version,
            commit_sha: deployment.commit_sha,
            deployed_at: deployment.deployed_at,
            environment: deployment.environment
          }
        : { version: env.APP_VERSION || APP_VERSION, commit_sha: null, deployed_at: null, environment: env.APP_ENV || "production" },
      counts: { integrations_total: integrations.length, connected, unconnected, abnormal },
      workflow_runs_today: Number(workflowRow?.runs ?? 0),
      workflow_definitions: Number(workflowRow?.defs ?? 0),
      workflow_note: "本阶段仅建立工作流入口，尚未开发具体业务流程",
      last_checks: checks,
      recent_logs: logs
    });
  }

  /* ---------------- 软件对接 ---------------- */

  if (path === "/api/integrations" && method === "GET") {
    const list = await db.listIntegrations(env.DB);
    const out = [];
    for (const i of list) {
      const creds = await db.listCredentials(env.DB, i.id);
      const active = creds.find((c) => c.status === "active") ?? null;
      out.push(publicIntegration(i, { credentialCount: creds.length, activeCredential: active }));
    }
    return ok({ integrations: out, status_labels: STATUS_LABELS, allowed_hosts: DEFAULT_ALLOWED_HOSTS });
  }

  const detailMatch = path.match(/^\/api\/integrations\/([a-z0-9-]+)$/);
  if (detailMatch && method === "GET") {
    const loaded = await loadIntegrationDetail(env, detailMatch[1]);
    if (!loaded) return fail(404, "NOT_FOUND", "对接模块不存在");
    const mcpState =
      loaded.integration.adapter === "mcp"
        ? await buildMcpState(env, loaded.integration, loaded.creds, loaded.active)
        : null;
    return ok({
      integration: publicIntegration(loaded.integration, {
        credentialCount: loaded.creds.length,
        activeCredential: loaded.active
      }),
      credentials: loaded.creds.map(publicCredential),
      test_listings: env.APP_ENV === "test" && loaded.integration.key === "lingxing-mcp",
      mcp: mcpState
    });
  }

  if (detailMatch && (method === "PATCH" || method === "PUT")) {
    const key = detailMatch[1];
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");

    const body = await readJson<{
      name?: string;
      description?: string;
      base_url?: string | null;
      auth_type?: string;
      enabled?: boolean;
    }>(request);
    if (!body) return fail(400, "BAD_REQUEST", "请求体格式错误");

    if (body.base_url) {
      const verdict = validateServiceUrl(body.base_url, DEFAULT_ALLOWED_HOSTS);
      if (!verdict.ok) return fail(400, "INVALID_URL", verdict.reason ?? "服务地址不被允许");
    }
    if (
      body.name !== undefined &&
      (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 60)
    ) {
      return fail(400, "INVALID_NAME", "名称长度需在 1-60 字符之间");
    }

    await db.updateIntegration(env.DB, key, {
      name: body.name?.trim(),
      description: body.description?.slice(0, 300),
      base_url: body.base_url === null ? null : body.base_url?.trim(),
      auth_type: body.auth_type,
      enabled: body.enabled === undefined ? undefined : body.enabled ? 1 : 0
    });

    const fresh = await db.getIntegration(env.DB, key);
    if (fresh) {
      const creds = await db.listCredentials(env.DB, fresh.id);
      const active = creds.find((c) => c.status === "active") ?? null;
      let nextStatus = fresh.status;
      if (fresh.enabled === 0) nextStatus = "disabled";
      else if (fresh.adapter === "unsupported") nextStatus = "pending_verify";
      else if (!active) nextStatus = "unconfigured";
      else if (fresh.status === "disabled") nextStatus = "pending_verify";
      await db.setIntegrationStatus(env.DB, key, nextStatus, fresh.last_error, null);
    }

    await db.writeAudit(env.DB, {
      category: "config",
      action: "integration_update",
      target: key,
      detail: { fields: Object.keys(body) }
    });

    // 记录非敏感配置版本，便于追溯（不含任何密钥）
    try {
      const row = await env.DB.prepare(
        "SELECT COALESCE(MAX(version), 0) + 1 AS v FROM integration_configs WHERE integration_id = ?"
      )
        .bind(integration.id)
        .first<{ v: number }>();
      const snapshot = await db.getIntegration(env.DB, key);
      await env.DB.prepare(
        "INSERT INTO integration_configs (id, integration_id, version, config_json, changed_by, created_at) VALUES (?, ?, ?, ?, 'admin', ?)"
      )
        .bind(
          crypto.randomUUID(),
          integration.id,
          Number(row?.v ?? 1),
          JSON.stringify({
            name: snapshot?.name,
            description: snapshot?.description,
            base_url: snapshot?.base_url,
            auth_type: snapshot?.auth_type,
            enabled: snapshot?.enabled
          }),
          db.nowIso()
        )
        .run();
    } catch {
      // 配置版本记录失败不影响主流程
    }

    const after = await loadIntegrationDetail(env, key);
    return ok({
      integration: after
        ? publicIntegration(after.integration, {
            credentialCount: after.creds.length,
            activeCredential: after.active
          })
        : null
    });
  }

  // 录入凭证
  const credCreate = path.match(/^\/api\/integrations\/([a-z0-9-]+)\/credentials$/);
  if (credCreate && method === "POST") {
    const key = credCreate[1];
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");
    if (!env.CREDENTIAL_MASTER_KEY) return fail(503, "NOT_READY", "凭证加密主密钥未配置");

    const body = await readJson<{ label?: string; secret?: string }>(request);
    if (!body?.secret || typeof body.secret !== "string" || body.secret.length < 8 || body.secret.length > 4096) {
      return fail(400, "INVALID_SECRET", "凭证内容长度需在 8-4096 字符之间");
    }

    const encrypted = await encryptSecret(body.secret, env.CREDENTIAL_MASTER_KEY, CREDENTIAL_KEY_VERSION);
    const id = crypto.randomUUID();
    const label = (body.label || "默认配置").slice(0, 60);

    await db.insertCredential(env.DB, {
      id,
      integrationId: integration.id,
      label,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      keyVersion: encrypted.keyVersion,
      status: "pending",
      mask: makeMask(body.secret)
    });

    await db.writeAudit(env.DB, {
      category: "config",
      action: "credential_create",
      target: key,
      detail: { credential_id: id, label }
    });

    const after = await loadIntegrationDetail(env, key);
    return ok({
      credential_id: id,
      integration: after
        ? publicIntegration(after.integration, {
            credentialCount: after.creds.length,
            activeCredential: after.active
          })
        : null,
      credentials: after ? after.creds.map(publicCredential) : []
    });
  }

  // 测试单条凭证（不影响现行生效配置）
  const credTest = path.match(/^\/api\/integrations\/([a-z0-9-]+)\/credentials\/([0-9a-fA-F-]{36})\/test$/);
  if (credTest && method === "POST") {
    const [, key, credId] = credTest;
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");
    const credential = await db.getCredential(env.DB, credId);
    if (!credential || credential.integration_id !== integration.id) {
      return fail(404, "NOT_FOUND", "凭证不存在");
    }
    const adapter = integration.adapter as AdapterId;
    if (adapter === "unsupported") {
      return fail(409, "ADAPTER_UNSUPPORTED", "该模块尚未取得接口规范，不支持检测");
    }

    const { result } = await runIntegrationCheck(env, integration, credential, "manual");

    const verified = result.status === "connected" || (adapter === "generic" && result.ok);
    if (credential.status !== "active") {
      await db.updateCredentialStatus(env.DB, credential.id, verified ? "verified" : "failed", verified);
    } else if (result.status === "connected") {
      await db.updateCredentialStatus(env.DB, credential.id, "active", true);
    }

    return json({
      success: true,
      result: {
        ok: result.ok,
        status: result.status,
        http_status: result.httpStatus,
        latency_ms: result.latencyMs,
        code: result.code,
        message: redact(result.message, 240)
      }
    });
  }

  // 启用某条已通过检测的凭证
  const credActivate = path.match(
    /^\/api\/integrations\/([a-z0-9-]+)\/credentials\/([0-9a-fA-F-]{36})\/activate$/
  );
  if (credActivate && method === "POST") {
    const [, key, credId] = credActivate;
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");
    const credential = await db.getCredential(env.DB, credId);
    if (!credential || credential.integration_id !== integration.id) {
      return fail(404, "NOT_FOUND", "凭证不存在");
    }
    if (credential.status !== "verified" && credential.status !== "active") {
      return fail(409, "NOT_VERIFIED", "该凭证尚未通过检测，不能启用");
    }
    if (integration.adapter === "unsupported") {
      return fail(409, "ADAPTER_UNSUPPORTED", "该模块尚未取得接口规范，不支持启用");
    }

    // 记录切换前的生效凭证，失败时回滚
    const before = await db.getActiveCredential(env.DB, integration.id);

    try {
      await db.activateCredential(env.DB, integration.id, credential.id);
    } catch {
      return fail(500, "ACTIVATE_FAILED", "切换失败，原配置保持不变");
    }

    const fresh = await db.getCredential(env.DB, credential.id);
    const { result } = await runIntegrationCheck(env, integration, fresh, "activation");

    if (!result.ok) {
      if (before && before.id !== credential.id) {
        await db.activateCredential(env.DB, integration.id, before.id);
        await db.writeAudit(env.DB, {
          category: "config",
          action: "credential_activate_rollback",
          target: key,
          detail: { failed_credential: credential.id, restored_credential: before.id }
        });
        return fail(409, "ACTIVATION_ROLLBACK", "新凭证复检未通过，已回滚到原配置");
      }
      await db.writeAudit(env.DB, {
        category: "config",
        action: "credential_activate_failed",
        target: key,
        detail: { failed_credential: credential.id }
      });
      return fail(409, "ACTIVATION_FAILED", "新凭证复检未通过，请检查后重试");
    }

    await db.writeAudit(env.DB, {
      category: "config",
      action: "credential_activate",
      target: key,
      detail: { credential_id: credential.id }
    });

    const after = await loadIntegrationDetail(env, key);
    return ok({
      activated: credential.id,
      check: { ok: result.ok, status: result.status, message: redact(result.message, 200) },
      integration: after
        ? publicIntegration(after.integration, {
            credentialCount: after.creds.length,
            activeCredential: after.active
          })
        : null
    });
  }

  // 删除凭证（不允许删除生效中凭证）
  const credDelete = path.match(/^\/api\/integrations\/([a-z0-9-]+)\/credentials\/([0-9a-fA-F-]{36})$/);
  if (credDelete && method === "DELETE") {
    const [, key, credId] = credDelete;
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");
    const credential = await db.getCredential(env.DB, credId);
    if (!credential || credential.integration_id !== integration.id) {
      return fail(404, "NOT_FOUND", "凭证不存在");
    }
    if (credential.status === "active") {
      return fail(409, "ACTIVE_CREDENTIAL", "生效中的凭证不可删除，请先切换其他配置");
    }
    await db.deleteCredential(env.DB, credential.id);
    await db.writeAudit(env.DB, {
      category: "config",
      action: "credential_delete",
      target: key,
      detail: { credential_id: credId }
    });
    const after = await loadIntegrationDetail(env, key);
    return ok({ credentials: after ? after.creds.map(publicCredential) : [] });
  }

  // 使用现行生效凭证检测
  const intTest = path.match(/^\/api\/integrations\/([a-z0-9-]+)\/test$/);
  if (intTest && method === "POST") {
    const key = intTest[1];
    const loaded = await loadIntegrationDetail(env, key);
    if (!loaded) return fail(404, "NOT_FOUND", "对接模块不存在");
    const { integration, active } = loaded;

    if (integration.adapter === "unsupported") {
      return fail(409, "ADAPTER_UNSUPPORTED", "该模块尚未取得接口规范，不支持检测");
    }
    if (!active) return fail(409, "NO_CREDENTIAL", "尚未启用任何凭证");

    await db.setIntegrationStatus(env.DB, key, "checking", integration.last_error, null);
    const { result } = await runIntegrationCheck(env, integration, active, "manual");

    const after = await loadIntegrationDetail(env, key);
    return json({
      success: true,
      result: {
        ok: result.ok,
        status: result.status,
        http_status: result.httpStatus,
        latency_ms: result.latencyMs,
        code: result.code,
        message: redact(result.message, 240)
      },
      integration: after
        ? publicIntegration(after.integration, {
            credentialCount: after.creds.length,
            activeCredential: after.active
          })
        : null
    });
  }


  /* ---------------- 领星 MCP（真实协议对接） ---------------- */

  const mcpMatch = path.match(/^\/api\/integrations\/([a-z0-9-]+)\/mcp\/(connect|recheck|tools|disable|enable)$/);
  if (mcpMatch) {
    const key = mcpMatch[1];
    const action = mcpMatch[2];
    const integration = await db.getIntegration(env.DB, key);
    if (!integration) return fail(404, "NOT_FOUND", "对接模块不存在");
    if (integration.adapter !== "mcp") return fail(409, "NOT_MCP", "该模块不是 MCP 类型");

    /* 停用连接 */
    if (action === "disable" && method === "POST") {
      await db.updateIntegration(env.DB, key, { enabled: 0 });
      await db.setIntegrationStatus(env.DB, key, "disabled", integration.last_error, db.nowIso());
      await db.writeAudit(env.DB, { category: "config", action: "mcp_disable", target: key, detail: {} });
      const after = await loadIntegrationDetail(env, key);
      return ok({
        mcp: after ? await buildMcpState(env, after.integration, after.creds, after.active) : null,
        integration: after
          ? publicIntegration(after.integration, { credentialCount: after.creds.length, activeCredential: after.active })
          : null
      });
    }

    /* 重新启用 */
    if (action === "enable" && method === "POST") {
      await db.updateIntegration(env.DB, key, { enabled: 1 });
      await db.setIntegrationStatus(env.DB, key, "pending_verify", null, db.nowIso());
      await db.writeAudit(env.DB, { category: "config", action: "mcp_enable", target: key, detail: {} });
      const after = await loadIntegrationDetail(env, key);
      return ok({
        mcp: after ? await buildMcpState(env, after.integration, after.creds, after.active) : null,
        integration: after
          ? publicIntegration(after.integration, { credentialCount: after.creds.length, activeCredential: after.active })
          : null
      });
    }

    /* 查看工具（真实 tools/list，支持 cursor 分页） */
    if (action === "tools" && method === "GET") {
      if (!env.CREDENTIAL_MASTER_KEY) return fail(503, "NOT_READY", "凭证加密主密钥未配置");
      const loaded = await loadIntegrationDetail(env, key);
      if (!loaded) return fail(404, "NOT_FOUND", "对接模块不存在");
      const wantId = url.searchParams.get("credential_id");
      const target = wantId
        ? loaded.creds.find((c) => c.id === wantId) ?? null
        : loaded.active;
      if (!target) return fail(409, "NO_CREDENTIAL", "尚未配置任何凭证");

      const rl = await db.consumeRateLimit(env.DB, `mcp:min:${integration.id}`, MCP_MAX_PER_MINUTE, 60);
      if (!rl.allowed) return fail(429, "RATE_LIMITED", "请求过于频繁，请稍后再试");

      let secret = "";
      try {
        secret = await decryptText(env, target);
      } catch {
        return fail(409, "DECRYPT_FAILED", "凭证解密失败，请重新录入密钥");
      }

      const cursor = url.searchParams.get("cursor");
      const res = await mcpListTools(
        {
          url: target.base_url || integration.base_url || LINGXING_MCP_URL,
          headerName: target.header_name || LINGXING_MCP_HEADER,
          headerValue: secret,
          timeoutMs: MCP_TIMEOUT_MS
        },
        cursor
      );
      if (!res.ok) {
        return fail(502, res.error?.code || "MCP_TOOLS_FAILED", res.error?.message || "工具列表获取失败", {
          hint: res.error?.hint || null
        });
      }
      return ok({ tools: res.tools, next_cursor: res.nextCursor, source: "tools/list", latency_ms: res.latencyMs });
    }

    const isConnect = action === "connect" && method === "POST";
    const isRecheck = action === "recheck" && method === "POST";
    if (!isConnect && !isRecheck) {
      return fail(405, "METHOD_NOT_ALLOWED", "请求方法不支持");
    }

    if (!env.CREDENTIAL_MASTER_KEY) return fail(503, "NOT_READY", "凭证加密主密钥未配置（基础设施故障，请单独处理）");

    const rawBody = await readJson<Record<string, unknown>>(request);
    const str = (v: unknown): string => (typeof v === "string" ? v : "");
    const body = {
      base_url: str(rawBody?.base_url),
      header_name: str(rawBody?.header_name),
      secret: str(rawBody?.secret),
      credential_id: str(rawBody?.credential_id),
      account_label: str(rawBody?.account_label),
      account_note: str(rawBody?.account_note)
    };

    /* 1) 地址校验 */
    const targetUrl = (body.base_url || integration.base_url || LINGXING_MCP_URL).trim();
    const urlVerdict = validateServiceUrl(targetUrl, DEFAULT_ALLOWED_HOSTS);
    if (!urlVerdict.ok) return fail(400, "INVALID_URL", urlVerdict.reason || "服务地址不被允许");

    /* 2) 请求头名称校验（领星专用：必须为 X-Mcp-Key） */
    const rawHeader = (body.header_name || LINGXING_MCP_HEADER).trim();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(rawHeader)) {
      return fail(400, "INVALID_HEADER_NAME", "请求头名称只能包含字母、数字与连字符，长度 1-64");
    }
    if (rawHeader.toLowerCase() !== LINGXING_MCP_HEADER.toLowerCase()) {
      return fail(400, "HEADER_MISMATCH", "领星 MCP 官方仅支持请求头 X-Mcp-Key，请使用该名称");
    }
    const headerName = LINGXING_MCP_HEADER;

    /* 3) 选择或新建候选凭证 */
    const loaded = await loadIntegrationDetail(env, key);
    if (!loaded) return fail(404, "NOT_FOUND", "对接模块不存在");

    let candidate: CredentialRow | null = null;
    let createdNew = false;

    const bodySecret = body.secret.trim();
    const bodyCredId = body.credential_id.trim();

    if (bodySecret) {
      if (bodySecret.length < 8 || bodySecret.length > 4096) {
        return fail(400, "INVALID_SECRET", "密钥长度需在 8-4096 字符之间");
      }
      const encrypted = await encryptSecret(bodySecret, env.CREDENTIAL_MASTER_KEY, CREDENTIAL_KEY_VERSION);
      const id = crypto.randomUUID();
      const label = (body.account_label.trim() || "领星账号").slice(0, 60);
      const note = body.account_note.trim().slice(0, 120);
      await db.insertCredential(env.DB, {
        id,
        integrationId: integration.id,
        label,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        keyVersion: encrypted.keyVersion,
        status: "pending",
        mask: makeMask(bodySecret),
        headerName,
        accountNote: note || null,
        baseUrl: targetUrl
      });
      await db.writeAudit(env.DB, {
        category: "config",
        action: "mcp_credential_create",
        target: key,
        detail: { credential_id: id, label, header_name: headerName, base_url: targetUrl }
      });
      candidate = await db.getCredential(env.DB, id);
      createdNew = true;
    } else if (bodyCredId) {
      const found = loaded.creds.find((c) => c.id === bodyCredId) ?? null;
      if (!found) return fail(404, "NOT_FOUND", "指定的凭证不存在");
      candidate = found;
    } else {
      candidate = loaded.active ?? loaded.creds[0] ?? null;
    }

    if (!candidate) return fail(400, "NO_SECRET", "请填写领星 MCP 密钥后再连接");

    /* 4) 共享限流（D1，跨实例） */
    const rl = await db.consumeRateLimit(env.DB, `mcp:min:${integration.id}`, MCP_MAX_PER_MINUTE, 60);
    if (!rl.allowed) {
      return fail(429, "RATE_LIMITED", "请求过于频繁，请稍后再试", { retry_after_seconds: 60 - (Math.floor(Date.now() / 1000) % 60) });
    }
    const burst = await db.consumeRateLimit(env.DB, `mcp:sec:${integration.id}`, 1, 1);
    if (!burst.allowed && createdNew) {
      // 同一秒内的并发保护：稍后重试一次
      await new Promise((r) => setTimeout(r, 1100));
    }

    /* 5) 解密候选凭证 */
    let secret = "";
    try {
      secret = await decryptText(env, candidate);
    } catch {
      await db.updateCredentialStatus(env.DB, candidate.id, "failed", false);
      return fail(409, "DECRYPT_FAILED", "凭证解密失败，请重新录入密钥");
    }

    /* 6) 真实 MCP 握手 */
    const prevStatus = integration.status;
    await db.setIntegrationStatus(env.DB, key, "checking", integration.last_error, null);
    const hs = await handshake(
      { url: targetUrl, headerName, headerValue: secret, timeoutMs: MCP_TIMEOUT_MS },
      { minIntervalMs: 1100 }
    );

    if (!hs.ok) {
      const err = hs.error;
      const failedResult = {
        ok: false,
        status: (err?.code === "AUTH_FAILED"
          ? "credential_invalid"
          : err?.code === "FORBIDDEN"
            ? "forbidden"
            : err?.code === "NOT_FOUND"
              ? "not_found"
              : err?.code === "RATE_LIMITED"
                ? "rate_limited"
                : err?.code === "NETWORK_ERROR"
                  ? "timeout"
                  : err?.code?.startsWith("PROTOCOL") || err?.code === "AUTH_PROBE_UNSUPPORTED"
                    ? "protocol_mismatch"
                    : "error") as "credential_invalid",
        httpStatus: err?.httpStatus ?? null,
        latencyMs: hs.latencyMs,
        code: err?.code || "MCP_FAILED",
        message: (err?.message || "连接失败") + (err?.hint ? "；" + err.hint : "")
      };
      await applyMcpFailure(env, integration, candidate, failedResult, prevStatus);
      const after = await loadIntegrationDetail(env, key);
      return fail(400, failedResult.code, failedResult.message, {
        hint: err?.hint || null,
        stages: hs.stages,
        credential_id: candidate.id,
        integration: after
          ? publicIntegration(after.integration, {
              credentialCount: after.creds.length,
              activeCredential: after.active
            })
          : null,
        mcp: after ? await buildMcpState(env, after.integration, after.creds, after.active) : null
      });
    }

    /* 7) 成功：写档案 + 原子切换 */
    const now = db.nowIso();
    await db.upsertMcpProfile(env.DB, {
      credential_id: candidate.id,
      integration_id: integration.id,
      base_url: targetUrl,
      header_name: headerName,
      protocol_version: hs.protocolVersion,
      server_name: hs.serverName,
      server_version: hs.serverVersion,
      tools_json: serializeTools(hs.tools, 50),
      tools_count: hs.tools.length,
      next_cursor: hs.nextCursor,
      business_tools_json: serializeTools(hs.businessTools, 300),
      business_tools_count: hs.businessToolCount,
      connected_at: now,
      updated_at: now
    });

    try {
      await db.activateCredential(env.DB, integration.id, candidate.id);
    } catch {
      return fail(500, "ACTIVATE_FAILED", "切换失败，原配置保持不变");
    }
    await db.updateCredentialStatus(env.DB, candidate.id, "active", true);
    await db.updateIntegration(env.DB, key, { base_url: targetUrl, enabled: 1 });

    const finalStatus = hs.tools.length === 0 ? "connected_no_tools" : "connected";
    await db.setIntegrationStatus(env.DB, key, finalStatus, null, now);
    await db.insertCheck(env.DB, integration.id, candidate.id, {
      ok: true,
      status: finalStatus,
      httpStatus: 200,
      latencyMs: hs.latencyMs,
      code: "MCP_OK",
      message: `协议 ${hs.protocolVersion} 握手成功；MCP 工具 ${hs.tools.length} 个${
        hs.businessToolCount !== null ? `，业务工具 ${hs.businessToolCount} 个` : ""
      }`
    });
    await db.writeAudit(env.DB, {
      category: "config",
      action: "mcp_connect_success",
      target: key,
      detail: {
        credential_id: candidate.id,
        protocol: hs.protocolVersion,
        server: hs.serverName,
        tools: hs.tools.length,
        business_tools: hs.businessToolCount,
        base_url: targetUrl
      }
    });

    const after = await loadIntegrationDetail(env, key);
    return ok({
      result: {
        ok: true,
        status: finalStatus,
        protocol_version: hs.protocolVersion,
        server_name: hs.serverName,
        server_version: hs.serverVersion,
        tools_count: hs.tools.length,
        business_tools_count: hs.businessToolCount,
        has_more: Boolean(hs.nextCursor),
        stages: hs.stages
      },
      mcp: after ? await buildMcpState(env, after.integration, after.creds, after.active) : null,
      integration: after
        ? publicIntegration(after.integration, { credentialCount: after.creds.length, activeCredential: after.active })
        : null
    });
  }

  /* ---------------- 运行日志 ---------------- */

  if (path === "/api/logs" && method === "GET") {
    const category = url.searchParams.get("category");
    const limitRaw = Number(url.searchParams.get("limit") || LOG_DEFAULT_LIMIT);
    const limit = Math.min(
      Math.max(Number.isFinite(limitRaw) ? limitRaw : LOG_DEFAULT_LIMIT, 1),
      LOG_MAX_LIMIT
    );
    const allowed = ["auth", "check", "config", "operation", "workflow"];
    if (category && !allowed.includes(category)) return fail(400, "BAD_CATEGORY", "日志分类非法");
    const rows = await db.listAudit(env.DB, category, limit);
    return ok({ logs: rows, categories: allowed });
  }

  /* ---------------- 系统设置 ---------------- */

  if (path === "/api/settings" && method === "GET") {
    const settings = await db.listSettings(env.DB);
    const sessions = await db.activeSessions(env.DB, 20);
    return ok({
      app: {
        name: "AI-1",
        version: env.APP_VERSION || APP_VERSION,
        env: env.APP_ENV || "production",
        subtitle: APP_SUBTITLE
      },
      settings: settings.filter((s) => s.key !== "admin_password_hash" && s.key !== "session_epoch"),
      sessions: sessions.map((s) => ({
        id: s.id,
        created_at: s.created_at,
        expires_at: s.expires_at,
        last_seen_at: s.last_seen_at,
        user_agent: s.user_agent,
        current: String(s.id) === gate.ctx.session.id
      })),
      security: {
        session_ttl_hours: SESSION_TTL_HOURS,
        session_max_lifetime_hours: SESSION_MAX_LIFETIME_HOURS,
        password_min_length: PASSWORD_MIN_LENGTH,
        pbkdf2_iterations: PBKDF2_ITERATIONS,
        credential_encryption: "AES-256-GCM"
      }
    });
  }

  if (path === "/api/settings/export" && method === "GET") {
    const integrations = await db.listIntegrations(env.DB);
    const exportData = {
      exported_at: db.nowIso(),
      app: { name: "AI-1", version: env.APP_VERSION || APP_VERSION },
      integrations: integrations.map((i) => ({
        key: i.key,
        name: i.name,
        description: i.description,
        base_url: i.base_url,
        auth_type: i.auth_type,
        adapter: i.adapter,
        enabled: i.enabled === 1,
        status: i.status
      })),
      note: "仅导出非敏感配置，不含任何凭证、密钥或日志"
    };
    await db.writeAudit(env.DB, { category: "operation", action: "settings_export" });
    return json({ success: true, data: exportData });
  }

  /* ---------------- 工作流 / 智能体（真实空状态） ---------------- */

  if (path === "/api/workflows" && method === "GET") {
    const { results: defs } = await env.DB.prepare(
      "SELECT key, name, description, trigger_type, enabled, updated_at FROM workflow_definitions ORDER BY key"
    ).all<Record<string, unknown>>();
    const runsRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM workflow_runs").first<{ n: number }>();
    return ok({
      workflows: defs ?? [],
      total_definitions: (defs ?? []).length,
      total_runs: Number(runsRow?.n ?? 0),
      engine_ready: false,
      message: (defs ?? []).length ? "" : "本阶段仅建立入口与数据结构，尚未开发具体业务流程"
    });
  }

  if (path === "/api/agents" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT key, name, role, duty, model, prompt_version, enabled FROM agents ORDER BY key"
    ).all<Record<string, unknown>>();
    return ok({
      agents: results ?? [],
      message: (results ?? []).length ? "" : "AI 模型与智能体模块已建立管理入口，具体能力待后续阶段建设"
    });
  }

  /* ---------------- 会话管理 ---------------- */

  if (path === "/api/sessions" && method === "GET") {
    const sessions = await db.activeSessions(env.DB, 30);
    return ok({
      sessions: sessions.map((s) => ({ ...s, current: String(s.id) === gate.ctx.session.id }))
    });
  }

  const sessDel = path.match(/^\/api\/sessions\/([0-9a-fA-F-]{36})$/);
  if (sessDel && method === "DELETE") {
    const id = sessDel[1];
    if (id === gate.ctx.session.id) return fail(409, "SELF_REVOKE", "不能在此撤销当前会话，请使用退出登录");
    await db.revokeSession(env.DB, id);
    await db.writeAudit(env.DB, {
      category: "operation",
      action: "session_revoke",
      detail: { session_id: id.slice(0, 8) }
    });
    return ok({ revoked: id.slice(0, 8) });
  }

  return fail(404, "NOT_FOUND", "接口不存在");
}

/** 修改管理员密码：校验当前密码 → 写入新校验值 → 递增会话世代 → 吊销全部会话 */
async function changePassword(request: Request, env: Env, sessionId: string): Promise<Response> {
  const body = await readJson<{ current_password?: string; new_password?: string }>(request);
  if (!body?.current_password || !body?.new_password) {
    return fail(400, "BAD_REQUEST", "请提供当前密码与新密码");
  }
  if (body.new_password.length < PASSWORD_MIN_LENGTH) {
    return fail(400, "WEAK_PASSWORD", `新密码长度不得少于 ${PASSWORD_MIN_LENGTH} 位`);
  }
  if (body.new_password === body.current_password) {
    return fail(400, "WEAK_PASSWORD", "新密码不能与当前密码相同");
  }
  if (!/[A-Za-z]/.test(body.new_password) || !/[0-9]/.test(body.new_password)) {
    return fail(400, "WEAK_PASSWORD", "新密码需同时包含字母与数字");
  }

  const stored = await db.getSetting(env.DB, "admin_password_hash");
  const effective = stored || env.ADMIN_PASSWORD || null;
  if (!effective) return fail(503, "NOT_INITIALIZED", "系统尚未初始化管理员密码");

  const matched = await verifyPassword(body.current_password, effective);
  if (!matched) {
    await db.writeAudit(env.DB, { category: "auth", action: "change_password_rejected" });
    return fail(401, "INVALID_CREDENTIALS", "当前密码不正确");
  }

  const newHash = await hashPassword(body.new_password, PBKDF2_ITERATIONS);
  const epochRaw = await db.getSetting(env.DB, "session_epoch");
  const epoch = Number.isFinite(Number(epochRaw)) ? Number(epochRaw) || 1 : 1;

  await db.setSetting(env.DB, "admin_password_hash", newHash);
  await db.setSetting(env.DB, "session_epoch", String(epoch + 1));
  await db.revokeAllSessions(env.DB);

  await db.writeAudit(env.DB, { category: "auth", action: "change_password_success" });

  return json(
    { success: true, message: "密码已更新，所有会话已失效，请重新登录", session: sessionId.slice(0, 8) },
    {
      status: 200,
      headers: { "set-cookie": "ai1_sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" }
    }
  );
}