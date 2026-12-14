import { describe, expect, it, vi, afterEach } from "vitest";
import {
  detectAuthFailure,
  extractBusinessTools,
  extractRpcMessage,
  extractToolText,
  handshake,
  mapHttpError,
  parseSsePayloads
} from "../../src/mcp";

afterEach(() => {
  vi.unstubAllGlobals();
});

const okInit = {
  jsonrpc: "2.0",
  id: 1,
  result: {
    protocolVersion: "2025-06-18",
    capabilities: { tools: {} },
    serverInfo: { name: "lingxing-mcp", version: "1.0.0" }
  }
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers }
  });
}

function sseResponse(body: unknown) {
  const text = `event: message\ndata: ${JSON.stringify(body)}\n\n`;
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("SSE 解析", () => {
  it("解析 data 行", () => {
    const payloads = parseSsePayloads('event: message\ndata: {"a":1}\n\ndata: {"b":2}\n\n');
    expect(payloads).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it("忽略注释与心跳", () => {
    expect(parseSsePayloads(": ping\n\ndata: {\"x\":1}\n\n")).toEqual([{ x: 1 }]);
  });

  it("支持 CRLF", () => {
    expect(parseSsePayloads('data: {"a":1}\r\n\r\n')).toEqual([{ a: 1 }]);
  });
});

describe("JSON-RPC 消息提取", () => {
  it("从 JSON 响应中取消息", () => {
    const raw = {
      status: 200,
      contentType: "application/json",
      text: JSON.stringify(okInit),
      headers: new Headers(),
      latencyMs: 1,
      tooLarge: false
    };
    expect(extractRpcMessage(raw, 1)?.result).toBeTruthy();
  });

  it("从 SSE 响应中取消息", () => {
    const raw = {
      status: 200,
      contentType: "text/event-stream",
      text: `data: ${JSON.stringify(okInit)}\n\n`,
      headers: new Headers(),
      latencyMs: 1,
      tooLarge: false
    };
    expect(extractRpcMessage(raw, 1)?.result).toBeTruthy();
  });

  it("非法 JSON 返回 null", () => {
    const raw = { status: 200, contentType: "text/html", text: "<html>", headers: new Headers(), latencyMs: 1, tooLarge: false };
    expect(extractRpcMessage(raw, 1)).toBeNull();
  });
});

describe("领星鉴权失败识别", () => {
  it("识别 code=102", () => {
    const r = detectAuthFailure(JSON.stringify({ code: 102, msg: "MCP Key无效或已失效", success: false }));
    expect(r.failed).toBe(true);
    expect(r.message).toContain("MCP Key");
  });

  it("success=false 视为失败", () => {
    expect(detectAuthFailure(JSON.stringify({ success: false, msg: "no permission" })).failed).toBe(true);
  });

  it("正常业务数据不误判", () => {
    expect(detectAuthFailure(JSON.stringify({ code: 0, success: true, data: [] })).failed).toBe(false);
  });

  it("纯文本兜底", () => {
    expect(detectAuthFailure("MCP Key 无效").failed).toBe(true);
  });

  it("空文本不误判", () => {
    expect(detectAuthFailure(null).failed).toBe(false);
  });
});

describe("工具结果解析", () => {
  it("拼接 content 文本", () => {
    expect(
      extractToolText({ content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] })
    ).toBe("a\nb");
  });

  it("非标准结构返回 null", () => {
    expect(extractToolText({ content: "x" })).toBeNull();
  });

  it("从 help 结果提取业务工具", () => {
    const text = JSON.stringify({
      code: 0,
      success: true,
      data: { list: [{ name: "get_my_sids", description: "店铺列表" }, { name: "ad_campaign_report" }] }
    });
    const tools = extractBusinessTools(text);
    expect(tools?.length).toBe(2);
    expect(tools?.[0].name).toBe("get_my_sids");
  });

  it("直接数组也能提取", () => {
    const tools = extractBusinessTools(JSON.stringify([{ name: "a" }, { name: "b" }]));
    expect(tools?.length).toBe(2);
  });

  it("无法解析时返回 null", () => {
    expect(extractBusinessTools("not-json")).toBeNull();
  });
});

describe("HTTP 错误诊断", () => {
  it("401 提示检查密钥", () => {
    const e = mapHttpError(401, "");
    expect(e.code).toBe("AUTH_FAILED");
    expect(e.hint).toContain("密钥");
  });
  it("403 提示权限", () => {
    expect(mapHttpError(403, "").code).toBe("FORBIDDEN");
  });
  it("404 提示地址", () => {
    expect(mapHttpError(404, "").hint).toContain("地址");
  });
  it("429 提示频率", () => {
    expect(mapHttpError(429, "").code).toBe("RATE_LIMITED");
  });
  it("5xx 提示稍后重试", () => {
    expect(mapHttpError(503, "").code).toBe("SERVER_ERROR");
  });
});

describe("MCP 握手", () => {
  const target = { url: "https://openmcp.lingxing.com/mcp-servers/lingxing-mcp", headerName: "X-Mcp-Key", headerValue: "test-key" };

  it("四步全部通过才成功", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string };
      calls.push(body.method);
      if (body.method === "initialize") return jsonResponse(okInit);
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/list") {
        return jsonResponse({
          jsonrpc: "2.0",
          id: 2,
          result: { tools: [{ name: "help" }, { name: "action" }], nextCursor: "c1" }
        });
      }
      return jsonResponse({
        jsonrpc: "2.0",
        id: 3,
        result: { content: [{ type: "text", text: JSON.stringify({ code: 0, success: true, data: [{ name: "get_my_sids" }] }) }] }
      });
    });

    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(true);
    expect(r.protocolVersion).toBe("2025-06-18");
    expect(r.tools.length).toBe(2);
    expect(r.nextCursor).toBe("c1");
    expect(r.businessToolCount).toBe(1);
    expect(calls).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/call"]);
  });

  it("密钥无效时握手失败并保留协议信息", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string };
      if (body.method === "initialize") return jsonResponse(okInit);
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/list") return jsonResponse({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "help" }] } });
      return jsonResponse({
        jsonrpc: "2.0",
        id: 3,
        result: { content: [{ type: "text", text: JSON.stringify({ code: 102, success: false, msg: "MCP Key无效" }) }] }
      });
    });

    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("AUTH_FAILED");
    expect(r.protocolVersion).toBe("2025-06-18");
    expect(r.tools.length).toBe(1);
  });

  it("HTTP 401 直接判定认证失败", async () => {
    vi.stubGlobal("fetch", async () => new Response("unauthorized", { status: 401 }));
    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("AUTH_FAILED");
    expect(r.stages[0].httpStatus).toBe(401);
  });

  it("非 JSON-RPC 响应判定协议不兼容", async () => {
    vi.stubGlobal("fetch", async () => new Response("<html>gateway</html>", { status: 200, headers: { "content-type": "text/html" } }));
    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("PROTOCOL_MISMATCH");
  });

  it("缺少 help 工具时不冒充成功", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string };
      if (body.method === "initialize") return jsonResponse(okInit);
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      return jsonResponse({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "other" }] } });
    });
    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("AUTH_PROBE_UNSUPPORTED");
  });

  it("支持 SSE 形式的响应", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string };
      if (body.method === "initialize") return sseResponse(okInit);
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/list") return sseResponse({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "help" }] } });
      return sseResponse({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "{\"success\":true}" }] } });
    });
    const r = await handshake(target, { minIntervalMs: 0 });
    expect(r.ok).toBe(true);
  });

  it("请求头名称与密钥按配置发送", async () => {
    let capturedKey: string | null = null;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      capturedKey = new Headers(init.headers as HeadersInit).get("x-mcp-key");
      const body = JSON.parse(String(init.body)) as { method: string };
      if (body.method === "initialize") return jsonResponse(okInit);
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/list") return jsonResponse({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "help" }] } });
      return jsonResponse({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: "{\"success\":true}" }] } });
    });
    await handshake(target, { minIntervalMs: 0 });
    expect(capturedKey).toBe("test-key");
  });
});