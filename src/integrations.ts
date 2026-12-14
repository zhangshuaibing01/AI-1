/**
 * 软件对接适配器
 *
 * 设计原则：
 *  - 只有完成真实业务级校验，状态才可能是「已连接」；HTTP 200 不算成功。
 *  - MCP 适配器必须完成 initialize → initialized → tools/list → 鉴权探针四步。
 *  - 所有外部请求禁止自动跟随重定向，防止凭证被带到第三方地址。
 */

import { DEFAULT_ALLOWED_HOSTS, LINGXING_MCP_HEADER, LINGXING_MCP_URL } from "./config";
import { handshake } from "./mcp";
import { redact, sanitizeUrl, validateServiceUrl } from "./security";
import type { CheckResult } from "./types";

export type AdapterId = "github" | "cloudflare" | "generic" | "mcp" | "unsupported";

export interface AdapterContext {
  baseUrl: string | null;
  secret: string;
  /** 自定义认证请求头名称（MCP 必填） */
  headerName?: string | null;
  timeoutMs?: number;
}

export interface AdapterMeta {
  id: AdapterId;
  /** 是否为业务级验证 */
  businessLevel: boolean;
  label: string;
  /** 适配器说明，用于界面提示 */
  note: string;
}

export const ADAPTERS: Record<AdapterId, AdapterMeta> = {
  mcp: {
    id: "mcp",
    businessLevel: true,
    label: "MCP · Streamable HTTP",
    note: "执行 MCP 协议握手、工具发现与鉴权探针；三步全部通过才判定为已连接。"
  },
  github: {
    id: "github",
    businessLevel: true,
    label: "GitHub API",
    note: "调用 GET /user 校验 Token 身份，属于真实接口验证。"
  },
  cloudflare: {
    id: "cloudflare",
    businessLevel: true,
    label: "Cloudflare API",
    note: "调用 GET /user/tokens/verify 校验 API Token 有效性，属于真实接口验证。"
  },
  generic: {
    id: "generic",
    businessLevel: false,
    label: "通用连通性检测",
    note: "仅检测目标地址是否可建立 HTTPS 连接，不代表业务接口可用，结果不视为已连接。"
  },
  unsupported: {
    id: "unsupported",
    businessLevel: false,
    label: "待完善",
    note: "尚未取得该软件的接口规范，仅登记配置，不提供检测。"
  }
};

const UA = "AI-1-Console/0.1 (+https://ai-1.sorilo-uk.com)";

async function safeFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ status: number; text: string; latencyMs: number } | null> {
  const started = Date.now();
  try {
    const resp = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await resp.text();
    return { status: resp.status, text: text.slice(0, 2000), latencyMs: Date.now() - started };
  } catch {
    return null;
  }
}

function parseGithubLogin(text: string): string | null {
  try {
    const j = JSON.parse(text) as { login?: string };
    return typeof j.login === "string" ? j.login : null;
  } catch {
    return null;
  }
}

function parseCfVerify(text: string): boolean {
  try {
    const j = JSON.parse(text) as { success?: boolean };
    return j.success === true;
  } catch {
    return false;
  }
}

/** 把 MCP 错误码映射为界面状态 */
function mcpErrorStatus(code: string): CheckResult["status"] {
  switch (code) {
    case "AUTH_FAILED":
      return "credential_invalid";
    case "FORBIDDEN":
      return "forbidden";
    case "NOT_FOUND":
      return "not_found";
    case "RATE_LIMITED":
      return "rate_limited";
    case "NETWORK_ERROR":
      return "timeout";
    case "PROTOCOL_MISMATCH":
    case "PROTOCOL_ERROR":
    case "AUTH_PROBE_UNSUPPORTED":
    case "METHOD_NOT_ALLOWED":
    case "UNSUPPORTED_MEDIA":
      return "protocol_mismatch";
    default:
      return "error";
  }
}

/**
 * 执行连接检测
 */
export async function runCheck(adapter: AdapterId, ctx: AdapterContext): Promise<CheckResult> {
  const timeoutMs = ctx.timeoutMs ?? 8000;

  if (adapter === "unsupported") {
    return {
      ok: false,
      status: "unsupported",
      httpStatus: null,
      latencyMs: 0,
      code: "ADAPTER_UNSUPPORTED",
      message: "未取得接口规范，暂不提供检测"
    };
  }

  if (adapter === "mcp") {
    if (!ctx.secret) {
      return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NO_SECRET", message: "未录入 MCP 密钥" };
    }
    const targetUrl = (ctx.baseUrl || LINGXING_MCP_URL).trim();
    const verdict = validateServiceUrl(targetUrl, DEFAULT_ALLOWED_HOSTS);
    if (!verdict.ok) {
      return {
        ok: false,
        status: "not_found",
        httpStatus: null,
        latencyMs: 0,
        code: "URL_REJECTED",
        message: verdict.reason ?? "服务地址不被允许"
      };
    }
    const headerName = (ctx.headerName || LINGXING_MCP_HEADER).trim();
    const res = await handshake({
      url: targetUrl,
      headerName,
      headerValue: ctx.secret,
      timeoutMs: 9000
    });
    if (!res.ok) {
      const err = res.error;
      const status = mcpErrorStatus(err?.code ?? "UNKNOWN");
      return {
        ok: false,
        status,
        httpStatus: err?.httpStatus ?? null,
        latencyMs: res.latencyMs,
        code: err?.code ?? "MCP_FAILED",
        message: redact(err?.message ?? "MCP 连接失败", 240)
      };
    }
    const toolCount = res.tools.length;
    const business = res.businessToolCount;
    return {
      ok: true,
      status: toolCount === 0 ? "connected_no_tools" : "connected",
      httpStatus: 200,
      latencyMs: res.latencyMs,
      code: "MCP_OK",
      message: business !== null
        ? `协议 ${res.protocolVersion} 握手成功；MCP 工具 ${toolCount} 个，业务工具 ${business} 个`
        : `协议 ${res.protocolVersion} 握手成功；MCP 工具 ${toolCount} 个`
    };
  }

  if (adapter === "generic") {
    if (!ctx.baseUrl) {
      return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NO_URL", message: "未配置服务地址" };
    }
    const verdict = validateServiceUrl(ctx.baseUrl, DEFAULT_ALLOWED_HOSTS);
    if (!verdict.ok) {
      return {
        ok: false,
        status: "error",
        httpStatus: null,
        latencyMs: 0,
        code: "URL_REJECTED",
        message: verdict.reason ?? "地址不被允许"
      };
    }
    const res = await safeFetch(ctx.baseUrl, { method: "GET", headers: { "user-agent": UA } }, timeoutMs);
    if (!res) {
      return {
        ok: false,
        status: "error",
        httpStatus: null,
        latencyMs: 0,
        code: "NETWORK_ERROR",
        message: `无法连接 ${sanitizeUrl(ctx.baseUrl)}`
      };
    }
    return {
      ok: true,
      status: "pending_verify",
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      code: "REACHABLE",
      message: `目标可达（HTTP ${res.status}），仅连通性检测，非业务验证`
    };
  }

  if (adapter === "github") {
    if (!ctx.secret) {
      return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NO_SECRET", message: "未录入 Token" };
    }
    const res = await safeFetch(
      "https://api.github.com/user",
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${ctx.secret}`,
          accept: "application/vnd.github+json",
          "user-agent": UA,
          "x-github-api-version": "2022-11-28"
        }
      },
      timeoutMs
    );
    if (!res) {
      return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NETWORK_ERROR", message: "无法连接 api.github.com" };
    }
    if (res.status === 401) {
      return { ok: false, status: "credential_invalid", httpStatus: 401, latencyMs: res.latencyMs, code: "TOKEN_INVALID", message: "Token 无效或已过期" };
    }
    if (res.status === 403) {
      return { ok: false, status: "forbidden", httpStatus: 403, latencyMs: res.latencyMs, code: "TOKEN_FORBIDDEN", message: "Token 权限不足或被限流" };
    }
    if (res.status !== 200) {
      return { ok: false, status: "error", httpStatus: res.status, latencyMs: res.latencyMs, code: "HTTP_ERROR", message: redact(`GitHub 返回 HTTP ${res.status}`) };
    }
    const login = parseGithubLogin(res.text);
    return {
      ok: true,
      status: "connected",
      httpStatus: 200,
      latencyMs: res.latencyMs,
      code: "OK",
      message: login ? `已通过 GitHub 身份校验：${login}` : "已通过 GitHub 身份校验"
    };
  }

  // cloudflare
  if (!ctx.secret) {
    return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NO_SECRET", message: "未录入 API Token" };
  }
  const res = await safeFetch(
    "https://api.cloudflare.com/client/v4/user/tokens/verify",
    { method: "GET", headers: { authorization: `Bearer ${ctx.secret}`, "user-agent": UA } },
    timeoutMs
  );
  if (!res) {
    return { ok: false, status: "error", httpStatus: null, latencyMs: 0, code: "NETWORK_ERROR", message: "无法连接 api.cloudflare.com" };
  }
  if (res.status === 401) {
    return { ok: false, status: "credential_invalid", httpStatus: 401, latencyMs: res.latencyMs, code: "TOKEN_INVALID", message: "API Token 无效" };
  }
  if (res.status === 403) {
    return { ok: false, status: "forbidden", httpStatus: 403, latencyMs: res.latencyMs, code: "TOKEN_FORBIDDEN", message: "API Token 权限不足" };
  }
  if (res.status !== 200 || !parseCfVerify(res.text)) {
    return { ok: false, status: "error", httpStatus: res.status, latencyMs: res.latencyMs, code: "VERIFY_FAILED", message: redact(`Cloudflare 校验失败（HTTP ${res.status}）`) };
  }
  return { ok: true, status: "connected", httpStatus: 200, latencyMs: res.latencyMs, code: "OK", message: "API Token 校验通过" };
}

/**
 * 计算界面上应展示的状态
 */
export function computeStatus(input: {
  enabled: boolean;
  adapter: AdapterId;
  hasActiveCredential: boolean;
  lastCheckOk: boolean | null;
  lastCheckStatus: string | null;
}): string {
  if (!input.enabled) return "disabled";
  if (input.adapter === "unsupported") return "unadapted";
  if (!input.hasActiveCredential) return "unconfigured";
  if (input.lastCheckOk === true) {
    if (input.adapter === "generic") return "pending_verify";
    if (input.lastCheckStatus === "connected_no_tools") return "connected_no_tools";
    return "connected";
  }
  if (input.lastCheckOk === false) {
    const known = [
      "credential_invalid",
      "forbidden",
      "not_found",
      "protocol_mismatch",
      "rate_limited",
      "timeout",
      "error"
    ];
    if (input.lastCheckStatus && known.includes(input.lastCheckStatus)) return input.lastCheckStatus;
    return "error";
  }
  return "pending_verify";
}