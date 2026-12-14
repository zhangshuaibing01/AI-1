/**
 * AI 账号、网关令牌、工具注册与调用审计的数据访问层。
 * 权限模型只有 can_read / can_write 两个业务开关。
 */

import { randomToken, sha256Hex, hmacHex, fromBase64 } from "./crypto";
import type { Env } from "./types";

export type AiPlatform = "doubao" | "deepseek" | "chatgpt" | "claude" | "gemini" | "other";
export type ToolKind = "read" | "write" | "mixed" | "unknown";

export interface AiAccountRow {
  id: string;
  platform: string;
  label: string;
  note: string | null;
  auth_mode: string;
  status: string;
  can_read: number;
  can_write: number;
  authorized_at: string | null;
  last_used_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiTokenRow {
  id: string;
  account_id: string;
  token_hash: string;
  prefix: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
}

export interface ToolRegistryRow {
  id: string;
  integration_key: string;
  upstream_name: string;
  exposed_name: string;
  description: string | null;
  input_schema: string | null;
  kind: string;
  source: string;
  available: number;
  behavior_verified: number;
  first_seen_at: string;
  last_seen_at: string;
}

export interface CallLogRow {
  id: string;
  account_id: string | null;
  token_id: string | null;
  platform: string | null;
  integration_key: string | null;
  tool_name: string | null;
  kind: string | null;
  status: string;
  params_digest: string | null;
  result_digest: string | null;
  latency_ms: number | null;
  error_code: string | null;
  ip_hash: string | null;
  created_at: string;
}

const now = () => new Date().toISOString();
const uid = (prefix: string) => `${prefix}-${randomToken(12).replace(/[^a-z0-9]/gi, "").toLowerCase()}`;

/* ------------------------------ 账号 ------------------------------ */

export async function listAiAccounts(db: D1Database): Promise<AiAccountRow[]> {
  const { results } = await db.prepare("SELECT * FROM ai_accounts ORDER BY created_at DESC").all<AiAccountRow>();
  return results ?? [];
}

export async function getAiAccount(db: D1Database, id: string): Promise<AiAccountRow | null> {
  return await db.prepare("SELECT * FROM ai_accounts WHERE id = ?").bind(id).first<AiAccountRow>();
}

export async function createAiAccount(
  db: D1Database,
  input: { platform: string; label: string; note?: string; authMode?: string }
): Promise<AiAccountRow> {
  const id = uid("ai");
  const ts = now();
  await db
    .prepare(
      `INSERT INTO ai_accounts (id, platform, label, note, auth_mode, status, can_read, can_write, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending_authorization', 0, 0, ?, ?)`
    )
    .bind(id, input.platform, input.label, input.note ?? null, input.authMode ?? "token", ts, ts)
    .run();
  return (await getAiAccount(db, id))!;
}

export async function updateAiAccount(
  db: D1Database,
  id: string,
  fields: Partial<Pick<AiAccountRow, "label" | "note" | "status" | "can_read" | "can_write" | "last_used_at" | "last_error" | "authorized_at">>
): Promise<void> {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(", ");
  const values = keys.map((k) => fields[k] as string | number | null);
  await db.prepare(`UPDATE ai_accounts SET ${sets}, updated_at = ? WHERE id = ?`).bind(...values, now(), id).run();
}

/* ------------------------------ 令牌 ------------------------------ */

function secretBytes(env: Env): Uint8Array {
  return fromBase64(env.SESSION_SECRET || "");
}

export async function hashAiToken(env: Env, token: string): Promise<string> {
  return await sha256Hex(await hmacHex(secretBytes(env), `ai-token:${token}`));
}

export async function issueAiToken(
  db: D1Database,
  env: Env,
  accountId: string,
  days = 90
): Promise<{ token: string; row: AiTokenRow }> {
  const token = `ai1_${randomToken(24)}`;
  const id = uid("tok");
  const ts = now();
  const expires = new Date(Date.now() + days * 86400_000).toISOString();
  await db
    .prepare(
      `INSERT INTO ai_tokens (id, account_id, token_hash, prefix, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(id, accountId, await hashAiToken(env, token), token.slice(0, 12), ts, expires)
    .run();
  const row = (await db.prepare("SELECT * FROM ai_tokens WHERE id = ?").bind(id).first<AiTokenRow>())!;
  return { token, row };
}

export async function listAiTokens(db: D1Database, accountId: string): Promise<AiTokenRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM ai_tokens WHERE account_id = ? ORDER BY created_at DESC")
    .bind(accountId)
    .all<AiTokenRow>();
  return results ?? [];
}

export async function findAiToken(db: D1Database, env: Env, token: string): Promise<AiTokenRow | null> {
  const hash = await hashAiToken(env, token);
  return await db.prepare("SELECT * FROM ai_tokens WHERE token_hash = ?").bind(hash).first<AiTokenRow>();
}

export async function revokeAiTokens(db: D1Database, accountId: string): Promise<void> {
  await db
    .prepare("UPDATE ai_tokens SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL")
    .bind(now(), accountId)
    .run();
}

export async function touchAiToken(db: D1Database, tokenId: string): Promise<void> {
  await db.prepare("UPDATE ai_tokens SET last_used_at = ? WHERE id = ?").bind(now(), tokenId).run();
}

/* --------------------------- 工具注册表 --------------------------- */

export async function listToolRegistry(db: D1Database, integrationKey?: string): Promise<ToolRegistryRow[]> {
  if (integrationKey) {
    const { results } = await db
      .prepare("SELECT * FROM mcp_tool_registry WHERE integration_key = ? ORDER BY exposed_name")
      .bind(integrationKey)
      .all<ToolRegistryRow>();
    return results ?? [];
  }
  const { results } = await db.prepare("SELECT * FROM mcp_tool_registry ORDER BY integration_key, exposed_name").all<ToolRegistryRow>();
  return results ?? [];
}

export async function getToolByExposedName(db: D1Database, name: string): Promise<ToolRegistryRow | null> {
  return await db.prepare("SELECT * FROM mcp_tool_registry WHERE exposed_name = ?").bind(name).first<ToolRegistryRow>();
}

export async function upsertTool(
  db: D1Database,
  tool: {
    integrationKey: string;
    upstreamName: string;
    exposedName: string;
    description?: string | null;
    inputSchema?: string | null;
    kind: ToolKind;
    source: string;
    behaviorVerified?: boolean;
  }
): Promise<void> {
  const ts = now();
  await db
    .prepare(
      `INSERT INTO mcp_tool_registry
        (id, integration_key, upstream_name, exposed_name, description, input_schema, kind, source, available, behavior_verified, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(integration_key, upstream_name) DO UPDATE SET
         description = excluded.description,
         input_schema = COALESCE(excluded.input_schema, mcp_tool_registry.input_schema),
         kind = excluded.kind,
         available = 1,
         behavior_verified = excluded.behavior_verified,
         last_seen_at = excluded.last_seen_at`
    )
    .bind(
      `reg-${tool.integrationKey}-${tool.upstreamName}`.slice(0, 80),
      tool.integrationKey,
      tool.upstreamName,
      tool.exposedName,
      tool.description ?? null,
      tool.inputSchema ?? null,
      tool.kind,
      tool.source,
      tool.behaviorVerified ? 1 : 0,
      ts,
      ts
    )
    .run();
}

/* ------------------------------ 审计 ------------------------------ */

export async function insertCallLog(
  db: D1Database,
  row: Omit<CallLogRow, "id" | "created_at">
): Promise<string> {
  const id = uid("call");
  await db
    .prepare(
      `INSERT INTO mcp_call_logs
        (id, account_id, token_id, platform, integration_key, tool_name, kind, status, params_digest, result_digest, latency_ms, error_code, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      row.account_id,
      row.token_id,
      row.platform,
      row.integration_key,
      row.tool_name,
      row.kind,
      row.status,
      row.params_digest,
      row.result_digest,
      row.latency_ms,
      row.error_code,
      row.ip_hash,
      now()
    )
    .run();
  return id;
}

export async function listCallLogs(db: D1Database, limit = 50, accountId?: string): Promise<CallLogRow[]> {
  const size = Math.min(Math.max(limit, 1), 200);
  if (accountId) {
    const { results } = await db
      .prepare("SELECT * FROM mcp_call_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(accountId, size)
      .all<CallLogRow>();
    return results ?? [];
  }
  const { results } = await db.prepare("SELECT * FROM mcp_call_logs ORDER BY created_at DESC LIMIT ?").bind(size).all<CallLogRow>();
  return results ?? [];
}

/* ------------------------------ 限流 ------------------------------ */

export async function consumeRateLimit(
  db: D1Database,
  scope: string,
  limit: number,
  windowSeconds: number
): Promise<{ allowed: boolean; count: number }> {
  const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
  try {
    const row = await db
      .prepare(
        `INSERT INTO request_limits (scope, window_start, count, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(scope) DO UPDATE SET
           count = CASE WHEN request_limits.window_start = excluded.window_start THEN request_limits.count + 1 ELSE 1 END,
           window_start = excluded.window_start,
           updated_at = excluded.updated_at
         RETURNING count`
      )
      .bind(scope, windowStart, now())
      .first<{ count: number }>();
    return { allowed: Number(row?.count ?? 1) <= limit, count: Number(row?.count ?? 1) };
  } catch {
    return { allowed: true, count: 0 };
  }
}

/* ------------------------- 业务工具目录（惰性分类缓存） ------------------------- */

export interface ToolCatalogRow {
  id: string;
  integration_key: string;
  tool_id: string;
  display_name: string | null;
  description: string | null;
  tool_type: string;
  last_seen_at: string;
}

export async function getCatalogTool(
  db: D1Database,
  integrationKey: string,
  toolId: string
): Promise<ToolCatalogRow | null> {
  return await db
    .prepare("SELECT * FROM mcp_tool_catalog WHERE integration_key = ? AND tool_id = ?")
    .bind(integrationKey, toolId)
    .first<ToolCatalogRow>();
}

export async function upsertCatalogTool(
  db: D1Database,
  input: {
    integrationKey: string;
    toolId: string;
    displayName?: string | null;
    description?: string | null;
    toolType: "read" | "write";
  }
): Promise<void> {
  const ts = now();
  await db
    .prepare(
      `INSERT INTO mcp_tool_catalog (id, integration_key, tool_id, display_name, description, tool_type, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (integration_key, tool_id) DO UPDATE SET
         display_name = excluded.display_name,
         description = excluded.description,
         tool_type = excluded.tool_type,
         last_seen_at = excluded.last_seen_at`
    )
    .bind(
      uid("cat"),
      input.integrationKey,
      input.toolId,
      input.displayName ?? null,
      input.description ?? null,
      input.toolType,
      ts
    )
    .run();
}
