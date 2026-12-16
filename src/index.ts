/**
 * AI-1 Worker 入口
 * 路由策略：
 *   /api/*            → 管理 API
 *   /login            → 登录页（公开）
 *   /static/*         → 静态资源（公开）
 *   其他页面           → 校验会话，未登录跳转 /login
 */

import { handleApi } from "./api";
import { handleModelsApi } from "./models-api";
import { handleMcpRequest } from "./gateway";
import { runDailySync } from "./operations-sync";
import { runDueTasks } from "./intelligence";
import { readSession } from "./auth";
import { redirect, SECURITY_HEADERS } from "./http";
import type { Env } from "./types";

const PUBLIC_ASSET_PREFIXES = [
  "/workspace.js", "/styles.css", "/app.js", "/login.js", "/setup.js", "/favicon.svg", "/ai.js",
  "/products.js", "/product.js", "/calendar.js", "/intel.js", "/model-config.js",
  "/page-shell.css", "/page-shell.js", "/product-catalog.js", "/page-workspaces.js",
  "/product-context.js", "/data-status.js", "/overview-workbench.js", "/integrations-sections.js"
];
const PUBLIC_PAGES = ["/login", "/login.html", "/setup", "/setup.html"];

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  if (/text\/html|javascript|text\/css/.test(headers.get("content-type") || "")) headers.set("cache-control","no-store");
  return new Response(response.body, { status: response.status, headers });
}

async function serveAsset(request: Request, env: Env, pathname: string): Promise<Response> {
  let target = pathname;
  if (pathname === "/login") target = "/login.html";
  if (pathname === "/setup") target = "/setup.html";
  if (pathname === "/ai") target = "/ai.html";
  if (pathname === "/products") target = "/products.html";
  if (pathname === "/product") target = "/product.html";
  if (pathname === "/calendar") target = "/calendar.html";
  if (pathname === "/intel") target = "/intel.html";
  if (pathname === "/model-config") target = "/model-config.html";
  const assetUrl = new URL(request.url);
  assetUrl.pathname = target;
  const assetRequest = new Request(assetUrl.toString(), request);
  return await env.ASSETS.fetch(assetRequest);
}

export default {
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === "15 1 * * *") ctx.waitUntil(runDailySync(env));
    ctx.waitUntil(runDueTasks(env));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      // P08-005-A：内置模型网关（模型配置 / 连接测试 / 对话 / 用量预算 / 归属检查）
      if (pathname === "/api/models" || pathname.startsWith("/api/models/")) {
        return withSecurityHeaders(await handleModelsApi(request, env, url));
      }

      if (pathname.startsWith("/api/")) {
        return withSecurityHeaders(await handleApi(request, env, url));
      }

      // 对外 MCP 网关：使用独立的 AI 连接令牌鉴权，不走管理员会话
      if (pathname === "/mcp" || pathname === "/mcp/") {
        return withSecurityHeaders(await handleMcpRequest(request, env));
      }

      const legacy = pathname.match(/^\/studio\/(\d+)\.html$/);
      if (legacy) {
        const targets = ["/", "/#/overview", "/products", "/calendar", "/products?view=competitors",
          "/products?view=ads", "/products?view=profit", "/products?view=inventory", "/products?view=logs",
          "/intel#tasks", "/intel#knowledge", "/intel#assistant", "/#/integrations"];
        return redirect(targets[Number(legacy[1])] || "/");
      }
      if (pathname === "/studio" || pathname === "/studio/") return redirect("/");
      if (pathname.startsWith("/studio/")) return new Response(null,{status:410});
      if (/^\/(index|products|product|calendar|intel|ai)\.html$/.test(pathname)) {
        return redirect((pathname === "/index.html" ? "/" : pathname.slice(0,-5)) + url.search);
      }
      const isPublicAsset = PUBLIC_ASSET_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "?"));
      const isPublicPage = PUBLIC_PAGES.includes(pathname);

      if (isPublicAsset || isPublicPage) {
        return withSecurityHeaders(await serveAsset(request, env, pathname));
      }

      // 受保护页面：必须已登录
      const session = await readSession(request, env);
      if (!session) {
        if (pathname === "/" || pathname === "/index.html") {
          return redirect("/login");
        }
        return redirect("/login");
      }

      if (pathname === "/" || pathname === "/index.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/index.html"));
      }

      // AI 智能账号管理中心（独立页面，同样需要管理员会话）
      if (pathname === "/ai" || pathname === "/ai.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/ai.html"));
      }

      // 产品运营管理中心（独立页面，需要管理员会话）
      if (pathname === "/products" || pathname === "/products.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/products.html"));
      }
      if (pathname === "/product" || pathname === "/product.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/product.html"));
      }
      if (pathname === "/calendar" || pathname === "/calendar.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/calendar.html"));
      }
      if (pathname === "/intel" || pathname === "/intel.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/intel.html"));
      }
      if (pathname === "/model-config" || pathname === "/model-config.html") {
        return withSecurityHeaders(await serveAsset(request, env, "/model-config.html"));
      }

      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status === 404 && !pathname.includes(".")) {
        // 前端 hash 路由：回落到主页面
        return withSecurityHeaders(await serveAsset(request, env, "/index.html"));
      }
      return withSecurityHeaders(assetResponse);
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown";
      return new Response(
        JSON.stringify({ success: false, code: "INTERNAL_ERROR", message: "服务内部错误", detail: message.slice(0, 120) }),
        {
          status: 500,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
        }
      );
    }
  }
};
