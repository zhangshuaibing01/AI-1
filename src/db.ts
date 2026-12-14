/**
 * D1 数据访问层
 */

import type {
  AuditEntry,
  CheckResult,
  CredentialRow,
  IntegrationRow,
  SessionRow
} from "./types";

export function nowIso(): string {
  return new Date().toISOString();
}

export function addHours(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() + hours * 3600_000).toISOString();
}

/* ------------------------- integrations ------------------------- */

export async function listIntegrations(db: D1Database): Promise<IntegrationRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM integrations ORDER BY sort_order ASC, key ASC")
    .all<IntegrationRow>();
  return results ?? [];
}

export async function getIntegration(db: D1Database, key: string): Promise<IntegrationRow | null> {
  return await db.prepare("SELECT * FROM integrations WHERE key = ?").bind(key).first<IntegrationRow>();
}

export async function updateIntegration(
  db: D1Database,
  key: string,
  fields: Partial<Pick<IntegrationRow, "name" | "description" | "base_url" | "auth_type" | "enabled">>
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (fields.name !== undefined) { sets.push("name = ?"); values.push(fields.name); }
  if (fields.description !== undefined) { sets.push("description = ?"); values.push(fields.description); }
  if (fields.base_url !== undefined) { sets.push("base_url = ?"); values.push(fields.base_url); }
  if (fields.auth_type !== undefined) { sets.push("auth_type = ?"); values.push(fields.auth_type); }
  if (fields.enabled !== undefined) { sets.push("enabled = ?"); values.push(fields.enabled); }
  if (!sets.length) return;
  sets.push("updated_at = ?");
  values.push(nowIso(), key);
  await db.prepare(`UPDATE integrations SET ${sets.join(", ")} WHERE key = ?`).bind(...values).run();
}

export async function setIntegrationStatus(
  db: D1Database,
  key: string,
  status: string,
  lastError: string | null = null,
  checkedAt: string | null = null
): Promise<void> {
  await db
    .prepare(
      "UPDATE integrations SET status = ?, last_error = ?, last_checked_at = COALESCE(?, last_checked_at), updated_at = ? WHERE key = ?"
    )
    .bind(status, lastError, checkedAt, nowIso(), key)
    .run();
}

/* ------------------------- credentials ------------------------- */

export async function listCredentials(db: D1Database, integrationId: string): Promise<CredentialRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM integration_credentials WHERE integration_id = ? ORDER BY created_at DESC")
    .bind(integrationId)
    .all<CredentialRow>();
  return results ?? [];
}

export async function getCredential(db: D1Database, id: string): Promise<CredentialRow | null> {
  return await db
    .prepare("SELECT * FROM integration_credentials WHERE id = ?")
    .bind(id)
    .first<CredentialRow>();
}

export async function getActiveCredential(
  db: D1Database,
  integrationId: string
): Promise<CredentialRow | null> {
  return await db
    .prepare("SELECT * FROM integration_credentials WHERE integration_id = ? AND status = 'active'")
    .bind(integrationId)
    .first<CredentialRow>();
}

export async function insertCredential(
  db: D1Database,
  row: {
    id: string;
    integrationId: string;
    label: string;
    ciphertext: string;
    nonce: string;
    keyVersion: string;
    status: string;
    mask: string;
  }
): Promise<void> {
  const ts = nowIso();
  await db
    .prepare(
      `INSERT INTO integration_credentials
       (id, integration_id, label, ciphertext, nonce, key_version, status, mask, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.id,
      row.integrationId,
      row.label,
      row.ciphertext,
      row.nonce,
      row.keyVersion,
      row.status,
      row.mask,
      ts
    )
    .run();
}

export async function updateCredentialStatus(
  db: D1Database,
  id: string,
  status: string,
  verified: boolean
): Promise<void> {
  const ts = nowIso();
  if (verified) {
    await db
      .prepare("UPDATE integration_credentials SET status = ?, last_verified_at = ? WHERE id = ?")
      .bind(status, ts, id)
      .run();
  } else {
    await db.prepare("UPDATE integration_credentials SET status = ? WHERE id = ?").bind(status, id).run();
  }
}

/**
 * 原子切换：把目标凭证置为 active，其余 active 凭证置为 retired。
 * 失败时抛错，由调用方保留原配置。
 */
export async function activateCredential(
  db: D1Database,
  integrationId: string,
  credentialId: string
): Promise<void> {
  const ts = nowIso();
  await db.batch([
    db
      .prepare(
        "UPDATE integration_credentials SET status = 'retired', retired_at = ? WHERE integration_id = ? AND status = 'active' AND id <> ?"
      )
      .bind(ts, integrationId, credentialId),
    db
      .prepare("UPDATE integration_credentials SET status = 'active', activated_at = ? WHERE id = ?")
      .bind(ts, credentialId)
  ]);
}

export async function deleteCredential(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM integration_credentials WHERE id = ? AND status <> 'active'").bind(id).run();
}

/* ------------------------- checks ------------------------- */

export async function insertCheck(
  db: D1Database,
  integrationId: string,
  credentialId: string | null,
  result: CheckResult
): Promise<string> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO integration_checks
       (id, integration_id, credential_id, status, http_status, latency_ms, error_code, error_message, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      integrationId,
      credentialId,
      result.status,
      result.httpStatus,
      result.latencyMs,
      result.code,
      result.message,
      nowIso()
    )
    .run();
  return id;
}

export async function recentChecks(
  db: D1Database,
  limit = 10
): Promise<Array<Record<string, unknown>>> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.status, c.http_status, c.latency_ms, c.error_code, c.error_message, c.checked_at,
              i.key AS integration_key, i.name AS integration_name
       FROM integration_checks c
       JOIN integrations i ON i.id = c.integration_id
       ORDER BY c.checked_at DESC
       LIMIT ?`
    )
    .bind(limit)
    .all();
  return results ?? [];
}

/* ------------------------- sessions ------------------------- */

export async function insertSession(
  db: D1Database,
  row: {
    id: string;
    tokenHash: string;
    csrfToken: string;
    expiresAt: string;
    epoch: number;
    ipHash: string;
    userAgent: string;
  }
): Promise<void> {
  const ts = nowIso();
  await db
    .prepare(
      `INSERT INTO sessions
       (id, token_hash, csrf_token, created_at, expires_at, last_seen_at, epoch, ip_hash, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(row.id, row.tokenHash, row.csrfToken, ts, row.expiresAt, ts, row.epoch, row.ipHash, row.userAgent)
    .run();
}

export async function findSessionByTokenHash(
  db: D1Database,
  tokenHash: string
): Promise<SessionRow | null> {
  return await db
    .prepare("SELECT * FROM sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .first<SessionRow>();
}

export async function touchSession(db: D1Database, id: string, expiresAt: string): Promise<void> {
  await db
    .prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
    .bind(nowIso(), expiresAt, id)
    .run();
}

export async function revokeSession(db: D1Database, id: string): Promise<void> {
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").bind(nowIso(), id).run();
}

export async function revokeAllSessions(db: D1Database): Promise<void> {
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL").bind(nowIso()).run();
}

export async function activeSessions(db: D1Database, limit = 20): Promise<Array<Record<string, unknown>>> {
  const { results } = await db
    .prepare(
      `SELECT id, created_at, expires_at, last_seen_at, ip_hash, user_agent
       FROM sessions
       WHERE revoked_at IS NULL AND expires_at > ?
       ORDER BY last_seen_at DESC LIMIT ?`
    )
    .bind(nowIso(), limit)
    .all();
  return results ?? [];
}

/* ------------------------- settings ------------------------- */

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT value FROM system_settings WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .bind(key, value, nowIso())
    .run();
}

export async function listSettings(db: D1Database): Promise<Array<{ key: string; value: string }>> {
  const { results } = await db
    .prepare("SELECT key, value FROM system_settings ORDER BY key")
    .all<{ key: string; value: string }>();
  return results ?? [];
}

/* ------------------------- audit ------------------------- */

export async function writeAudit(
  db: D1Database,
  entry: AuditEntry,
  ipHash: string | null = null
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (category, action, target, detail, actor, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      entry.category,
      entry.action,
      entry.target ?? null,
      entry.detail ? JSON.stringify(entry.detail) : null,
      entry.actor ?? "admin",
      ipHash,
      nowIso()
    )
    .run();
}

export async function listAudit(
  db: D1Database,
  category: string | null,
  limit: number
): Promise<Array<Record<string, unknown>>> {
  const sql = category
    ? "SELECT id, category, action, target, detail, actor, created_at FROM audit_logs WHERE category = ? ORDER BY id DESC LIMIT ?"
    : "SELECT id, category, action, target, detail, actor, created_at FROM audit_logs ORDER BY id DESC LIMIT ?";
  const stmt = db.prepare(sql);
  const { results } = category
    ? await stmt.bind(category, limit).all()
    : await stmt.bind(limit).all();
  return results ?? [];
}

/* ------------------------- auth attempts ------------------------- */

export async function insertAuthAttempt(
  db: D1Database,
  ipHash: string,
  success: boolean
): Promise<void> {
  await db
    .prepare("INSERT INTO auth_attempts (ip_hash, success, attempted_at) VALUES (?, ?, ?)")
    .bind(ipHash, success ? 1 : 0, nowIso())
    .run();
}

export async function countFailures(
  db: D1Database,
  sinceIso: string,
  ipHash: string | null
): Promise<number> {
  const row = ipHash
    ? await db
        .prepare("SELECT COUNT(*) AS n FROM auth_attempts WHERE success = 0 AND attempted_at >= ? AND ip_hash = ?")
        .bind(sinceIso, ipHash)
        .first<{ n: number }>()
    : await db
        .prepare("SELECT COUNT(*) AS n FROM auth_attempts WHERE success = 0 AND attempted_at >= ?")
        .bind(sinceIso)
        .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function latestFailureAt(db: D1Database, ipHash: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT attempted_at FROM auth_attempts WHERE success = 0 AND ip_hash = ? ORDER BY id DESC LIMIT 1")
    .bind(ipHash)
    .first<{ attempted_at: string }>();
  return row?.attempted_at ?? null;
}

/* ------------------------- stats ------------------------- */

export async function countIntegrationsByStatus(db: D1Database): Promise<Record<string, number>> {
  const { results } = await db
    .prepare("SELECT status, COUNT(*) AS n FROM integrations GROUP BY status")
    .all<{ status: string; n: number }>();
  const out: Record<string, number> = {};
  for (const r of results ?? []) out[r.status] = Number(r.n);
  return out;
}