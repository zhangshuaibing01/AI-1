/**
 * 管理员认证：口令校验、会话签发与校验、限流。
 */

import * as db from "./db";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  clientIp,
  fail,
  json,
  ok,
  parseCookies
} from "./http";
import { hmacHex, randomToken, sha256Hex, verifyPassword } from "./crypto";
import {
  SESSION_COOKIE,
  SESSION_MAX_LIFETIME_HOURS,
  SESSION_TTL_HOURS,
  AUTH_IP_WINDOW_MINUTES,
  AUTH_MAX_FAILURES_GLOBAL,
  AUTH_MAX_FAILURES_PER_IP,
  AUTH_GLOBAL_WINDOW_MINUTES
} from "./config";
import type { Env, SessionRow } from "./types";

function secretBytes(env: Env): Uint8Array {
  const raw = env.SESSION_SECRET;
  if (!raw) throw new Error("SESSION_SECRET 未配置");
  const bin = atob(raw);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function hashIp(env: Env, ip: string): Promise<string> {
  return (await hmacHex(secretBytes(env), `ip:${ip}`)).slice(0, 32);
}

export async function tokenHash(env: Env, token: string): Promise<string> {
  const peppered = await hmacHex(secretBytes(env), `sid:${token}`);
  return sha256Hex(peppered);
}

/** 当前生效的口令校验值：优先 D1（支持改密），回落到 Secret */
export async function currentPasswordHash(env: Env): Promise<string | null> {
  const stored = await db.getSetting(env.DB, "admin_password_hash");
  if (stored) return stored;
  return env.ADMIN_PASSWORD ?? null;
}

export async function currentEpoch(env: Env): Promise<number> {
  const raw = await db.getSetting(env.DB, "session_epoch");
  const n = Number(raw ?? "1");
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export interface SessionContext {
  session: SessionRow;
  token: string;
}

/** 读取并校验会话（不通过返回 null） */
export async function readSession(request: Request, env: Env): Promise<SessionContext | null> {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token || token.length < 20) return null;

  const hash = await tokenHash(env, token);
  const session = await db.findSessionByTokenHash(env.DB, hash);
  if (!session) return null;
  if (session.revoked_at) return null;

  const now = Date.now();
  if (new Date(session.expires_at).getTime() <= now) return null;

  const epoch = await currentEpoch(env);
  if (session.epoch !== epoch) {
    await db.revokeSession(env.DB, session.id);
    return null;
  }

  // 滑动续期，但不超过创建后最大生命周期
  const created = new Date(session.created_at).getTime();
  const maxExpiry = created + SESSION_MAX_LIFETIME_HOURS * 3600_000;
  const nextExpiry = Math.min(now + SESSION_TTL_HOURS * 3600_000, maxExpiry);
  if (nextExpiry - new Date(session.expires_at).getTime() > 60_000) {
    await db.touchSession(env.DB, session.id, new Date(nextExpiry).toISOString());
    session.expires_at = new Date(nextExpiry).toISOString();
  }

  return { session, token };
}

export interface AuthGate {
  ok: true;
  ctx: SessionContext;
  newCookie?: string;
}
export interface AuthFail {
  ok: false;
  response: Response;
}

/** 管理 API 守卫：会话 + CSRF */
export async function requireAuth(request: Request, env: Env, needCsrf: boolean): Promise<AuthGate | AuthFail> {
  const ctx = await readSession(request, env);
  if (!ctx) {
    return { ok: false, response: fail(401, "UNAUTHENTICATED", "未登录或会话已失效") };
  }
  if (needCsrf) {
    const header = request.headers.get("x-csrf-token") || "";
    if (!header || header !== ctx.session.csrf_token) {
      return { ok: false, response: fail(403, "CSRF_FAILED", "请求校验失败，请刷新页面后重试") };
    }
  }
  return { ok: true, ctx };
}

/** 登录限流检查 */
export async function checkRateLimit(
  request: Request,
  env: Env
): Promise<{ blocked: false } | { blocked: true; retryAfter: number }> {
  const ip = clientIp(request);
  const ipHash = await hashIp(env, ip);

  const ipSince = new Date(Date.now() - AUTH_IP_WINDOW_MINUTES * 60_000).toISOString();
  const ipFailures = await db.countFailures(env.DB, ipSince, ipHash);
  if (ipFailures >= AUTH_MAX_FAILURES_PER_IP) {
    const last = await db.latestFailureAt(env.DB, ipHash);
    const lastTs = last ? new Date(last).getTime() : Date.now();
    const unlockAt = lastTs + AUTH_IP_WINDOW_MINUTES * 60_000;
    return { blocked: true, retryAfter: Math.max(1, Math.ceil((unlockAt - Date.now()) / 1000)) };
  }

  const globalSince = new Date(Date.now() - AUTH_GLOBAL_WINDOW_MINUTES * 60_000).toISOString();
  const globalFailures = await db.countFailures(env.DB, globalSince, null);
  if (globalFailures >= AUTH_MAX_FAILURES_GLOBAL) {
    return { blocked: true, retryAfter: AUTH_GLOBAL_WINDOW_MINUTES * 60 };
  }
  return { blocked: false };
}

/** 登录处理 */
export async function handleLogin(request: Request, env: Env): Promise<Response> {
  const ip = clientIp(request);
  const ipHash = await hashIp(env, ip);

  const limit = await checkRateLimit(request, env);
  if (limit.blocked) {
    await db.writeAudit(
      env.DB,
      { category: "auth", action: "login_blocked", detail: { reason: "rate_limited" } },
      ipHash
    );
    return new Response(
      JSON.stringify({
        success: false,
        code: "RATE_LIMITED",
        message: "登录尝试过于频繁，请稍后再试",
        retry_after: limit.retryAfter
      }),
      {
        status: 429,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "retry-after": String(limit.retryAfter)
        }
      }
    );
  }

  let body: { password?: string } | null = null;
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    body = null;
  }
  const password = typeof body?.password === "string" ? body.password : "";
  if (!password || password.length > 512) {
    await db.insertAuthAttempt(env.DB, ipHash, false);
    return fail(400, "BAD_REQUEST", "请输入管理员密码");
  }

  const stored = await currentPasswordHash(env);
  if (!stored) {
    // 未完成安全初始化：保持拒绝访问
    await db.writeAudit(env.DB, { category: "auth", action: "login_denied_uninitialized" }, ipHash);
    return fail(503, "NOT_INITIALIZED", "系统尚未完成管理员密码初始化，暂不可登录");
  }

  const matched = await verifyPassword(password, stored);
  if (!matched) {
    await db.insertAuthAttempt(env.DB, ipHash, false);
    await db.writeAudit(env.DB, { category: "auth", action: "login_failed" }, ipHash);
    return fail(401, "INVALID_CREDENTIALS", "密码不正确");
  }

  await db.insertAuthAttempt(env.DB, ipHash, true);

  const epoch = await currentEpoch(env);
  const token = randomToken(32);
  const csrf = randomToken(24);
  const id = crypto.randomUUID();
  const expiresAt = db.addHours(db.nowIso(), SESSION_TTL_HOURS);

  await db.insertSession(env.DB, {
    id,
    tokenHash: await tokenHash(env, token),
    csrfToken: csrf,
    expiresAt,
    epoch,
    ipHash,
    userAgent: (request.headers.get("user-agent") || "").slice(0, 200)
  });

  await db.writeAudit(env.DB, { category: "auth", action: "login_success" }, ipHash);

  return json(
    { success: true, csrf_token: csrf, expires_at: expiresAt },
    {
      status: 200,
      headers: {
        "set-cookie": buildSessionCookie(token, SESSION_TTL_HOURS * 3600)
      }
    }
  );
}

export async function handleLogout(request: Request, env: Env): Promise<Response> {
  const ctx = await readSession(request, env);
  if (ctx) {
    await db.revokeSession(env.DB, ctx.session.id);
    await db.writeAudit(env.DB, { category: "auth", action: "logout" }, null);
  }
  return json(
    { success: true },
    { status: 200, headers: { "set-cookie": buildClearSessionCookie() } }
  );
}

export async function handleSessionInfo(request: Request, env: Env): Promise<Response> {
  const ctx = await readSession(request, env);
  if (!ctx) return fail(401, "UNAUTHENTICATED", "未登录或会话已失效");
  return ok({
    csrf_token: ctx.session.csrf_token,
    expires_at: ctx.session.expires_at,
    created_at: ctx.session.created_at,
    session_id: ctx.session.id.slice(0, 8)
  });
}