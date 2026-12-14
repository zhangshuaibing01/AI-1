/**
 * 密码学工具：全部基于 WebCrypto，不依赖 Node 专有 API，便于在 Worker 与测试环境复用。
 * 约定：
 *  - 口令派生：PBKDF2-SHA256 + 随机盐
 *  - 凭证加密：AES-256-GCM + 每条记录独立随机 nonce
 *  - 令牌：随机字节，落库前做 HMAC-SHA256 摘要（SESSION_SECRET 作为 pepper）
 */

const enc = new TextEncoder();

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function randomToken(n = 32): string {
  return toBase64(randomBytes(n)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(input));
  return toHex(new Uint8Array(digest));
}

/** HMAC-SHA256 -> hex */
export async function hmacHex(secret: Uint8Array, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(new Uint8Array(sig));
}

/** PBKDF2-SHA256 派生 32 字节 */
export async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits"
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

/** 生成口令校验串：pbkdf2$iters$salt_b64$hash_b64 */
export async function hashPassword(
  password: string,
  iterations: number,
  salt: Uint8Array = randomBytes(16)
): Promise<string> {
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2$${iterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 校验口令；返回是否匹配。解析失败一律不匹配。 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.trim().split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 2_000_000) return false;
    const salt = fromBase64(parts[2]);
    const expected = fromBase64(parts[3]);
    const actual = await pbkdf2(password, salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function importAesKey(masterKeyB64: string): Promise<CryptoKey> {
  const raw = fromBase64(masterKeyB64);
  if (raw.length !== 32) throw new Error("CREDENTIAL_MASTER_KEY 必须为 32 字节");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export interface EncryptedPayload {
  ciphertext: string;
  nonce: string;
  keyVersion: string;
}

/** AES-256-GCM 加密，每次使用独立 nonce */
export async function encryptSecret(
  plaintext: string,
  masterKeyB64: string,
  keyVersion: string
): Promise<EncryptedPayload> {
  const key = await importAesKey(masterKeyB64);
  const nonce = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, enc.encode(plaintext));
  return {
    ciphertext: toBase64(new Uint8Array(ct)),
    nonce: toBase64(nonce),
    keyVersion
  };
}

/** AES-256-GCM 解密 */
export async function decryptSecret(
  payload: EncryptedPayload,
  masterKeyB64: string
): Promise<string> {
  const key = await importAesKey(masterKeyB64);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(payload.nonce) },
    key,
    fromBase64(payload.ciphertext)
  );
  return new TextDecoder().decode(plain);
}