/**
 * HTTP 基础工具：JSON 响应、Cookie、来源校验
 */

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function ok(data: Record<string, unknown> = {}): Response {
  return json({ success: true, ...data }, { status: 200 });
}

export function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ success: false, code, message, ...extra }, { status });
}

export function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin"
    }
  });
}

export function redirect(location: string, extraHeaders: HeadersInit = {}): Response {
  const headers = new Headers(extraHeaders);
  headers.set("location", location);
  headers.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers });
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("cookie") || "";
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  return [
    `ai1_sid=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ].join("; ");
}

export function buildClearSessionCookie(): string {
  return "ai1_sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}

/**
 * 同源校验：写操作必须来自本站域名。
 * 采用 Origin 优先、Referer 兜底；两者都缺失时拒绝（浏览器正常请求一定带其中之一）。
 */
export function isSameOrigin(request: Request, allowedHosts: string[]): boolean {
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const hostHeader = request.headers.get("host") || "";

  const check = (value: string): boolean => {
    try {
      const u = new URL(value);
      const h = u.host.toLowerCase();
      if (allowedHosts.some((a) => h === a.toLowerCase())) return true;
      // 允许与当前请求 Host 完全一致
      return h === hostHeader.toLowerCase();
    } catch {
      return false;
    }
  };

  if (origin && origin !== "null") return check(origin);
  if (referer) return check(referer);
  return false;
}

export async function readJson<T>(request: Request): Promise<T | null> {
  try {
    const text = await request.text();
    if (!text) return null;
    if (text.length > 64 * 1024) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "same-origin",
  "permissions-policy": "geolocation=(), microphone=(), camera=()",
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};