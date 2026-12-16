import { describe, expect, it } from "vitest";
import worker from "../../src/index";
import { publicModelConfig, validateApiKeyShape } from "../../src/models-api";
import { ModelGatewayError } from "../../src/model-adapters";

describe("models api authentication gate", () => {
  it("rejects unauthenticated access to model configs, chat and usage", async () => {
    for (const [method, path] of [
      ["GET", "/api/models/configs"],
      ["POST", "/api/models/configs"],
      ["POST", "/api/models/chat"],
      ["GET", "/api/models/usage"],
      ["GET", "/api/models/identity/audit"]
    ]) {
      const req = new Request(`https://ai-1.sorilo-uk.com${path}`, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
      const res = await worker.fetch(req, {} as never);
      expect(res.status).toBe(401);
      const body = (await res.json()) as { success: boolean; code: string };
      expect(body.success).toBe(false);
      expect(body.code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("model config public projection masks secrets", () => {
  const row = {
    id: "mdl_1",
    name: "cfg",
    provider: "openai",
    protocol: "openai-chat",
    base_url: "https://api.openai.com/v1",
    model: "gpt-test",
    api_key_ciphertext: "CIPHERTEXT_SHOULD_NEVER_LEAK",
    api_key_nonce: "NONCE_SHOULD_NEVER_LEAK",
    api_key_mask: "sk-t••••7890",
    key_version: "v1",
    pending_key_ciphertext: null,
    pending_key_nonce: null,
    pending_key_mask: null,
    pending_key_version: null,
    pending_key_created_at: null,
    is_default: 0,
    enabled: 0,
    status: "pending_verify",
    last_error_code: null,
    last_error_message: null,
    last_verified_at: null,
    timeout_ms: 20000,
    max_output_tokens: 1024,
    daily_budget: 1,
    monthly_budget: 10,
    max_requests_per_day: 50,
    max_concurrency: 2,
    currency: "USD",
    price_input_per_mtok: 1,
    price_output_per_mtok: 2,
    price_source: "official",
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:00Z"
  };
  it("never includes ciphertext, nonce or plaintext key", () => {
    const out = publicModelConfig(row);
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("CIPHERTEXT_SHOULD_NEVER_LEAK");
    expect(serialized).not.toContain("NONCE_SHOULD_NEVER_LEAK");
    expect(serialized).not.toContain("api_key_ciphertext");
    expect(out.has_key).toBe(true);
    expect(out.api_key_mask).toBe("sk-t••••7890");
  });
});

describe("api key shape validation", () => {
  it("accepts visible ascii keys and rejects whitespace/control/short values", () => {
    expect(validateApiKeyShape("  sk-abcdef123456  ")).toBe("sk-abcdef123456");
    for (const bad of ["", "short", "has space key", "line\nbreakkey", "x".repeat(513)]) {
      try {
        validateApiKeyShape(bad);
        throw new Error("should throw");
      } catch (err) {
        expect(err).toBeInstanceOf(ModelGatewayError);
        expect((err as ModelGatewayError).code).toBe("MODEL_CONFIG_INVALID");
      }
    }
  });
});
