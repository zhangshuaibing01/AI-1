/**
 * 软件对接适配器
 *
 * 设计原则：
 *  - 只有拿到真实接口规范并完成业务级校验，状态才可能是「已连接」。
 *  - 没有接口规范的模块一律 unsupported，界面显示「待完善」，不得用通用 HTTP 200 冒充对接成功。
 *  - 所有外部请求禁止自动跟随重定向，防止凭证被带到第三方地址。
 */

import { DEFAULT_ALLOWED_HOSTS } from "./config";
import { redact, sanitizeUrl, validateServiceUrl } from "./security";
import type { CheckResult } from "./types";

export type AdapterId = "github" | "cloudflare" | "generic" | "unsupported";

export interface AdapterContext {
  baseUrl: string | null;
  secret: string;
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

/**
 * 执行连接检测
 * @param adapter 适配器 ID
 * @param ctx 参数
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
    // 只要能建立连接即视为可达，但不升级为「已连接」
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
      return { ok: false, status: "credential_invalid", httpStatus: 403, latencyMs: res.latencyMs, code: "TOKEN_FORBIDDEN", message: "Token 权限不足或被限流" };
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
  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: "credential_invalid", httpStatus: res.status, latencyMs: res.latencyMs, code: "TOKEN_INVALID", message: "API Token 无效或权限不足" };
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
    return input.adapter === "generic" ? "pending_verify" : "connected";
  }
  if (input.lastCheckOk === false) {
    if (input.lastCheckStatus === "credential_invalid") return "credential_invalid";
    return "error";
  }
  return "pending_verify";
}