/**
 * 管理员密码安全初始化（一次性）
 *
 * 设计目标（V2.0 第 8.1 条）：
 *  - 系统不会自动生成密码，也不产生任何密码原文文件；
 *  - 初始化入口受 SETUP_TOKEN 保护，该 Token 只能由账号管理员在 Cloudflare Dashboard
 *    的 Workers 加密变量中设置，属于经过验证的管理员身份渠道；
 *  - 初始化仅允许执行一次，完成后入口永久关闭（除非管理员在云端重置）；
 *  - 服务端只保存 PBKDF2-HMAC-SHA256 派生值，从不保存密码原文。
 */

import * as db from "./db";
import { fail, isSameOrigin, json, ok, readJson } from "./http";
import { hashPassword, hmacHex } from "./crypto";
import {
  AUTH_IP_WINDOW_MINUTES,
  AUTH_MAX_FAILURES_PER_IP,
  PASSWORD_MIN_LENGTH,
  PBKDF2_ITERATIONS
} from "./config";
import { clientIp } from "./http";
import type { Env } from "./types";

function timingSafeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function initialized(env: Env): Promise<boolean> {
  const stored = await db.getSetting(env.DB, "admin_password_hash");
  if (stored) return true;
  return Boolean(env.ADMIN_PASSWORD);
}

/** 公开状态：只返回布尔值，不泄露任何配置内容 */
export async function handleSetupStatus(env: Env): Promise<Response> {
  const done = await initialized(env);
  const tokenConfigured = Boolean(env.SETUP_TOKEN);
  return ok({
    initialized: done,
    setup_available: !done && tokenConfigured,
    token_configured: tokenConfigured
  });
}

export async function handleSetupInit(request: Request, env: Env): Promise<Response> {
  if (!isSameOrigin(request, [request.headers.get("host") || "", "ai-1.sorilo-uk.com"])) {
    return fail(403, "ORIGIN_REJECTED", "来源校验失败");
  }

  if (await initialized(env)) {
    return fail(409, "ALREADY_INITIALIZED", "系统已完成管理员密码初始化，如需重置请按手册在云端重置");
  }
  if (!env.SETUP_TOKEN || env.SETUP_TOKEN.length < 16) {
    return fail(503, "SETUP_TOKEN_MISSING", "尚未在 Cloudflare 配置初始化令牌（SETUP_TOKEN），系统保持锁定");
  }

  const ip = clientIp(request);
  let ipHash = "unknown";
  if (env.SESSION_SECRET) {
    const bin = atob(env.SESSION_SECRET);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    ipHash = (await hmacHex(bytes, `ip:${ip}`)).slice(0, 32);
  }

  const since = new Date(Date.now() - AUTH_IP_WINDOW_MINUTES * 60_000).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM auth_attempts WHERE success = 0 AND action = 'setup' AND attempted_at >= ? AND ip_hash = ?"
  )
    .bind(since, ipHash)
    .all<{ n: number }>();
  if (Number(results?.[0]?.n ?? 0) >= AUTH_MAX_FAILURES_PER_IP) {
    return fail(429, "RATE_LIMITED", "尝试过于频繁，请稍后重试", { retry_after: AUTH_IP_WINDOW_MINUTES * 60 });
  }

  const body = await readJson<{ token?: string; password?: string }>(request);
  if (!body?.token || !body?.password) {
    return fail(400, "BAD_REQUEST", "请提供初始化令牌与新密码");
  }

  if (!timingSafeStringEqual(body.token, env.SETUP_TOKEN)) {
    await env.DB.prepare("INSERT INTO auth_attempts (ip_hash, action, success, attempted_at) VALUES (?, 'setup', 0, ?)")
      .bind(ipHash, db.nowIso())
      .run();
    await db.writeAudit(env.DB, { category: "auth", action: "setup_token_rejected" }, ipHash);
    return fail(401, "INVALID_SETUP_TOKEN", "初始化令牌不正确");
  }

  if (body.password.length < PASSWORD_MIN_LENGTH) {
    return fail(400, "WEAK_PASSWORD", `密码长度不得少于 ${PASSWORD_MIN_LENGTH} 位`);
  }
  if (!/[A-Za-z]/.test(body.password) || !/[0-9]/.test(body.password)) {
    return fail(400, "WEAK_PASSWORD", "密码需同时包含字母与数字");
  }

  const hash = await hashPassword(body.password, PBKDF2_ITERATIONS);

  // 二次确认：避免并发重复初始化
  if (await initialized(env)) {
    return fail(409, "ALREADY_INITIALIZED", "系统已完成初始化");
  }

  await db.setSetting(env.DB, "admin_password_hash", hash);
  await db.setSetting(env.DB, "initialized", "true");
  await db.setSetting(env.DB, "initialized_at", db.nowIso());
  await db.setSetting(env.DB, "session_epoch", "1");
  await env.DB.prepare("INSERT INTO auth_attempts (ip_hash, action, success, attempted_at) VALUES (?, 'setup', 1, ?)")
    .bind(ipHash, db.nowIso())
    .run();
  await db.writeAudit(env.DB, { category: "auth", action: "admin_password_initialized" }, ipHash);

  return json({ success: true, message: "管理员密码已安全初始化，请前往登录页登录" });
}