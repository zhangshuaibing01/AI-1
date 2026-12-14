import { describe, expect, it } from "vitest";
import { isHostAllowed, redact, sanitizeUrl, validateServiceUrl } from "../../src/security";

const ALLOW = ["api.github.com", "api.cloudflare.com"];

describe("服务地址校验（SSRF 防护）", () => {
  it("允许白名单内的 HTTPS 地址", () => {
    expect(validateServiceUrl("https://api.github.com/user", ALLOW).ok).toBe(true);
    expect(validateServiceUrl("https://api.cloudflare.com/client/v4", ALLOW).ok).toBe(true);
  });

  it("拒绝 http 协议", () => {
    const r = validateServiceUrl("http://api.github.com/user", ALLOW);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("https");
  });

  it("拒绝 IP 字面量", () => {
    expect(validateServiceUrl("https://127.0.0.1/x", ALLOW).ok).toBe(false);
    expect(validateServiceUrl("https://10.0.0.5/x", ALLOW).ok).toBe(false);
    expect(validateServiceUrl("https://[::1]/x", ALLOW).ok).toBe(false);
  });

  it("拒绝 localhost 与内网域名", () => {
    expect(validateServiceUrl("https://localhost/x", ALLOW).ok).toBe(false);
    expect(validateServiceUrl("https://db.internal/x", ALLOW).ok).toBe(false);
    expect(validateServiceUrl("https://router.local/x", ALLOW).ok).toBe(false);
  });

  it("拒绝带用户名口令的地址", () => {
    expect(validateServiceUrl("https://user:pass@api.github.com/x", ALLOW).ok).toBe(false);
  });

  it("拒绝白名单之外的域名", () => {
    const r = validateServiceUrl("https://evil.example.com/x", ALLOW);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("允许列表");
  });

  it("拒绝畸形地址与空值", () => {
    expect(validateServiceUrl("not-a-url", ALLOW).ok).toBe(false);
    expect(validateServiceUrl("", ALLOW).ok).toBe(false);
  });

  it("子域名匹配规则正确", () => {
    expect(isHostAllowed("sub.api.github.com", ["api.github.com"])).toBe(true);
    expect(isHostAllowed("notapi.github.com", ["api.github.com"])).toBe(false);
  });
});

describe("日志脱敏", () => {
  it("抹除 Bearer Token", () => {
    expect(redact("Authorization: Bearer abc123def456")).not.toContain("abc123def456");
  });

  it("抹除查询参数中的密钥", () => {
    const out = redact("https://x.com/a?api_key=SECRETVALUE&ok=1");
    expect(out).not.toContain("SECRETVALUE");
  });

  it("抹除 GitHub 与 sk 前缀密钥", () => {
    expect(redact("token ghp_ABCDEFGHIJKLMNOPQRSTUV")).not.toContain("ABCDEFGHIJKLMNOPQRSTUV");
    expect(redact("key sk-ABCDEFGHIJKLMNOPQRSTUV")).not.toContain("ABCDEFGHIJKLMNOPQRSTUV");
  });

  it("超长文本被截断", () => {
    const out = redact("a".repeat(500), 50);
    expect(out.length).toBeLessThanOrEqual(51);
  });
});

describe("URL 清洗", () => {
  it("移除 query 与 fragment", () => {
    expect(sanitizeUrl("https://api.github.com/user?token=abc#x")).toBe("https://api.github.com/user");
  });

  it("非法地址返回空串", () => {
    expect(sanitizeUrl("not a url")).toBe("");
  });
});