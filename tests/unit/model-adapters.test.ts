import { describe, expect, it } from "vitest";
import {
  ModelGatewayError,
  buildChatRequest,
  mapUpstreamStatus,
  parseChatResponse,
  validateMessages,
  validateModelBaseUrl,
  validateModelConfigInput
} from "../../src/model-adapters";

const base = {
  name: "测试配置",
  provider: "openai",
  protocol: "openai-chat",
  base_url: "https://api.openai.com/v1",
  model: "gpt-test",
  api_key: "sk-test-1234567890"
};

describe("model base url whitelist", () => {
  it("accepts official https host and path prefix", () => {
    expect(validateModelBaseUrl("openai", "https://api.openai.com/v1")).toBe("https://api.openai.com/v1");
    expect(validateModelBaseUrl("anthropic", "https://api.anthropic.com/v1/")).toBe("https://api.anthropic.com/v1");
    expect(validateModelBaseUrl("volcengine-ark", "https://ark.cn-beijing.volces.com/api/v3")).toBe("https://ark.cn-beijing.volces.com/api/v3");
  });
  it("rejects non-https, other hosts, suffix tricks, credentials and query", () => {
    for (const url of [
      "http://api.openai.com/v1",
      "https://evil.example.com/v1",
      "https://api.openai.com.evil.example.com/v1",
      "https://api.openai.com@evil.example.com/v1",
      "https://user:pass@api.openai.com/v1",
      "https://api.openai.com/v1?key=abc",
      "https://api.openai.com/v1/../v1",
      "https://api.openai.com:8443/v1",
      "https://api.openai.com/v2"
    ]) {
      expect(() => validateModelBaseUrl("openai", url)).toThrowError(ModelGatewayError);
    }
  });
  it("rejects unregistered providers and mismatched protocols", () => {
    expect(() => validateModelBaseUrl("unknown-llm", "https://api.openai.com/v1")).toThrowError(/未注册/);
    expect(() => validateModelConfigInput({ ...base, protocol: "anthropic-messages" })).toThrowError(/不支持协议/);
  });
});

describe("model config validation", () => {
  it("normalizes valid config and requires key shape", () => {
    const out = validateModelConfigInput({ ...base, timeout_ms: 5000, daily_budget: 0.5 }, { requireKey: true });
    expect(out.base_url).toBe("https://api.openai.com/v1");
    expect(out.timeout_ms).toBe(5000);
    expect(out.daily_budget).toBe(0.5);
    expect(out.max_concurrency).toBe(2);
    expect(() => validateModelConfigInput({ ...base, api_key: "has space in key" }, { requireKey: true })).toThrowError(ModelGatewayError);
    expect(() => validateModelConfigInput({ ...base, api_key: "" }, { requireKey: true })).toThrowError(/必须提供 API Key/);
  });
  it("rejects out-of-range budget and token limits", () => {
    expect(() => validateModelConfigInput({ ...base, max_output_tokens: 1 })).toThrowError(/max_output_tokens/);
    expect(() => validateModelConfigInput({ ...base, daily_budget: -1 })).toThrowError(/daily_budget/);
    expect(() => validateModelConfigInput({ ...base, max_concurrency: 99 })).toThrowError(/max_concurrency/);
    expect(() => validateModelConfigInput({ ...base, price_source: "guessed" })).toThrowError(/price_source/);
  });
});

describe("chat request building never leaks the key into the URL", () => {
  const cfg = { protocol: "openai-chat" as const, base_url: "https://api.openai.com/v1", model: "gpt-test", max_output_tokens: 64 };
  it("openai-chat uses Authorization header only", () => {
    const req = buildChatRequest(cfg, "sk-secret-123456", [{ role: "user", content: "hi" }]);
    expect(req.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(req.url).not.toContain("sk-secret");
    expect(req.headers.authorization).toBe("Bearer sk-secret-123456");
    expect(JSON.parse(req.body).max_tokens).toBe(64);
  });
  it("anthropic-messages uses x-api-key and system field", () => {
    const req = buildChatRequest(
      { ...cfg, protocol: "anthropic-messages", base_url: "https://api.anthropic.com/v1", model: "claude-test" },
      "sk-ant-secret-123456",
      [{ role: "system", content: "sys" }, { role: "user", content: "hi" }]
    );
    expect(req.url).toBe("https://api.anthropic.com/v1/messages");
    expect(req.headers["x-api-key"]).toBe("sk-ant-secret-123456");
    expect(req.headers.authorization).toBeUndefined();
    const body = JSON.parse(req.body);
    expect(body.system).toBe("sys");
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
  });
  it("gemini-generate uses x-goog-api-key header, not ?key=", () => {
    const req = buildChatRequest(
      { ...cfg, protocol: "gemini-generate", base_url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-test" },
      "AIza-secret-123456",
      [{ role: "user", content: "hi" }]
    );
    expect(req.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(req.url).not.toContain("AIza");
    expect(req.url).not.toContain("key=");
    expect(req.headers["x-goog-api-key"]).toBe("AIza-secret-123456");
  });
});

describe("response parsing and upstream error mapping", () => {
  it("parses each protocol and extracts usage", () => {
    expect(
      parseChatResponse("openai-chat", {
        id: "r1",
        model: "gpt-test",
        choices: [{ message: { content: "你好" } }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }
      })
    ).toMatchObject({ content: "你好", prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
    expect(
      parseChatResponse("anthropic-messages", {
        id: "m1",
        model: "claude-test",
        content: [{ type: "text", text: "hello" }],
        usage: { input_tokens: 4, output_tokens: 1 }
      })
    ).toMatchObject({ content: "hello", prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 });
    expect(
      parseChatResponse("gemini-generate", {
        responseId: "g1",
        modelVersion: "gemini-test",
        candidates: [{ content: { parts: [{ text: "hi" }] } }],
        usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 2, totalTokenCount: 4 }
      })
    ).toMatchObject({ content: "hi", total_tokens: 4 });
  });
  it("rejects malformed responses as INVALID_MODEL_RESPONSE", () => {
    for (const payload of [null, {}, { choices: [] }, { choices: [{ message: { content: "" } }] }]) {
      try {
        parseChatResponse("openai-chat", payload);
        throw new Error("should throw");
      } catch (err) {
        expect(err).toBeInstanceOf(ModelGatewayError);
        expect((err as ModelGatewayError).code).toBe("INVALID_MODEL_RESPONSE");
      }
    }
  });
  it("maps upstream status codes without echoing bodies", () => {
    expect(mapUpstreamStatus(401).code).toBe("MODEL_AUTH_FAILED");
    expect(mapUpstreamStatus(429).code).toBe("MODEL_RATE_LIMITED");
    expect(mapUpstreamStatus(404).code).toBe("MODEL_NOT_FOUND");
    expect(mapUpstreamStatus(503).code).toBe("MODEL_UNAVAILABLE");
    expect(mapUpstreamStatus(400).code).toBe("MODEL_REQUEST_INVALID");
  });
  it("validates message array", () => {
    expect(validateMessages([{ role: "user", content: "hi" }])).toHaveLength(1);
    expect(() => validateMessages([])).toThrowError(ModelGatewayError);
    expect(() => validateMessages([{ role: "tool", content: "x" }])).toThrowError(/角色/);
    expect(() => validateMessages([{ role: "user", content: "   " }])).toThrowError(/不能为空/);
  });
});
