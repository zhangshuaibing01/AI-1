/**
 * URL 安全校验（SSRF 防护）
 * 规则：
 *  - 仅允许 https
 *  - 禁止 IP 字面量、localhost、内网域名后缀
 *  - 禁止用户名口令形式
 *  - 必须命中允许域名白名单（精确或子域）
 */

const FORBIDDEN_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home.arpa",
  "127.0.0.1",
  "0.0.0.0",
  "::1"
];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^\[[0-9a-fA-F:]+\]$/;

export interface UrlCheckResult {
  ok: boolean;
  reason?: string;
}

export function isHostAllowed(host: string, allowlist: string[]): boolean {
  const h = host.toLowerCase();
  return allowlist.some((allowed) => {
    const a = allowed.toLowerCase();
    return h === a || h.endsWith("." + a);
  });
}

export function validateServiceUrl(rawUrl: string, allowlist: string[]): UrlCheckResult {
  if (!rawUrl || typeof rawUrl !== "string") return { ok: false, reason: "地址为空" };
  const trimmed = rawUrl.trim();
  if (trimmed.length > 500) return { ok: false, reason: "地址过长" };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: "地址格式非法" };
  }

  if (url.protocol !== "https:") return { ok: false, reason: "仅允许 https 协议" };
  if (url.username || url.password) return { ok: false, reason: "地址不得包含用户名或口令" };

  const host = url.hostname.toLowerCase();
  if (!host) return { ok: false, reason: "缺少主机名" };
  if (IPV4.test(host) || IPV6.test(url.hostname)) return { ok: false, reason: "禁止直接使用 IP 地址" };
  if (host === "localhost" || FORBIDDEN_SUFFIXES.some((s) => host === s || host.endsWith(s))) {
    return { ok: false, reason: "禁止访问本地或内网地址" };
  }
  if (!host.includes(".")) return { ok: false, reason: "主机名不完整" };

  if (!isHostAllowed(host, allowlist)) {
    return { ok: false, reason: `域名不在允许列表内：${host}` };
  }
  return { ok: true };
}

/** 去除 URL 中的 query 与 fragment，避免把参数写进日志 */
export function sanitizeUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return "";
  }
}

/**
 * 日志脱敏：移除常见凭证形态与敏感键值
 */
export function redact(text: string, maxLen = 300): string {
  if (!text) return "";
  let out = text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1***")
    .replace(/(Basic\s+)[A-Za-z0-9+/=]+/gi, "$1***")
    .replace(/(access_token|refresh_token|api_key|apikey|token|secret|password)=([^&\s]+)/gi, "$1=***")
    .replace(/("(?:token|secret|password|api_key|apikey)"\s*:\s*")[^"]*(")/gi, "$1***$2")
    .replace(/(gh[pousr]_[A-Za-z0-9]{16,})/g, "***")
    .replace(/(sk-[A-Za-z0-9]{16,})/g, "***");
  if (out.length > maxLen) out = out.slice(0, maxLen) + "…";
  return out;
}