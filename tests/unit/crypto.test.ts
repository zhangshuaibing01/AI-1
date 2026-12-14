import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  toBase64,
  verifyPassword
} from "../../src/crypto";

describe("口令派生与校验", () => {
  it("正确密码可通过校验", async () => {
    const stored = await hashPassword("Str0ng-Passw0rd-for-test", 2000);
    expect(await verifyPassword("Str0ng-Passw0rd-for-test", stored)).toBe(true);
  });

  it("错误密码无法通过校验", async () => {
    const stored = await hashPassword("Str0ng-Passw0rd-for-test", 2000);
    expect(await verifyPassword("Wrong-Password-123", stored)).toBe(false);
  });

  it("相同密码不同盐产生不同校验值", async () => {
    const a = await hashPassword("same-password-1234", 2000);
    const b = await hashPassword("same-password-1234", 2000);
    expect(a).not.toBe(b);
  });

  it("格式非法的校验值一律不通过", async () => {
    expect(await verifyPassword("x", "")).toBe(false);
    expect(await verifyPassword("x", "plain-text")).toBe(false);
    expect(await verifyPassword("x", "pbkdf2$abc$c2FsdA==$aGFzaA==")).toBe(false);
  });

  it("校验值格式符合约定", async () => {
    const stored = await hashPassword("format-check-1234", 2000);
    const parts = stored.split("$");
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe("pbkdf2");
    expect(Number(parts[1])).toBe(2000);
  });
});

describe("凭证加解密", () => {
  const key = toBase64(crypto.getRandomValues(new Uint8Array(32)));

  it("AES-256-GCM 加密后可正确解密", async () => {
    const payload = await encryptSecret("ghp_example_token_value", key, "v1");
    expect(payload.ciphertext).not.toContain("ghp_");
    const plain = await decryptSecret(payload, key);
    expect(plain).toBe("ghp_example_token_value");
  });

  it("相同明文两次加密的 nonce 不同", async () => {
    const a = await encryptSecret("same-secret-value", key, "v1");
    const b = await encryptSecret("same-secret-value", key, "v1");
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("篡改密文后解密失败", async () => {
    const payload = await encryptSecret("tamper-check-value", key, "v1");
    const raw = atob(payload.ciphertext).split("");
    raw[0] = String.fromCharCode(raw[0].charCodeAt(0) ^ 1);
    await expect(
      decryptSecret({ ...payload, ciphertext: btoa(raw.join("")) }, key)
    ).rejects.toBeTruthy();
  });

  it("错误主密钥无法解密", async () => {
    const payload = await encryptSecret("another-secret-value", key, "v1");
    const other = toBase64(crypto.getRandomValues(new Uint8Array(32)));
    await expect(decryptSecret(payload, other)).rejects.toBeTruthy();
  });

  it("主密钥长度非 32 字节时拒绝加密", async () => {
    const bad = toBase64(crypto.getRandomValues(new Uint8Array(16)));
    await expect(encryptSecret("x", bad, "v1")).rejects.toBeTruthy();
  });
});