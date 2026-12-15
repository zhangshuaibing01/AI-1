/**
 * AI-1 全局类型定义
 */

export interface Env {
  /** D1 数据库绑定 */
  DB: D1Database;
  /** 静态资源绑定 */
  ASSETS: Fetcher;
  /** 管理员密码 PBKDF2 校验值（Secret），格式 pbkdf2$iters$salt_b64$hash_b64 */
  ADMIN_PASSWORD?: string;
  /** 第三方凭证加密主密钥，base64(32 bytes)（Secret） */
  CREDENTIAL_MASTER_KEY?: string;
  /** 会话/限流密钥，base64(32 bytes)（Secret） */
  SESSION_SECRET?: string;
  /** 豆包只读 MCP 服务令牌（Secret；仅允许 AI-1 业务读取工具） */
  MCP_READ_TOKEN?: string;
  /** 豆包读写 MCP 服务令牌（Secret；含读取与 AI-1 业务写入工具） */
  MCP_WRITE_TOKEN?: string;
  /** 一次性管理员密码初始化令牌（Secret，由管理员在 Cloudflare Dashboard 设置） */
  SETUP_TOKEN?: string;
  /** 展示用版本号 */
  APP_VERSION?: string;
  /** 运行环境标识 */
  APP_ENV?: string;
}

export type IntegrationStatus =
  | "unconfigured"
  | "pending_verify"
  | "unadapted"
  | "checking"
  | "connected"
  | "connected_no_tools"
  | "credential_invalid"
  | "forbidden"
  | "not_found"
  | "protocol_mismatch"
  | "rate_limited"
  | "timeout"
  | "error"
  | "disabled";

export type CredentialStatus = "pending" | "verified" | "failed" | "active" | "retired";

export interface IntegrationRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string;
  base_url: string | null;
  auth_type: string;
  adapter: string;
  enabled: number;
  status: IntegrationStatus;
  last_checked_at: string | null;
  last_error: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface CredentialRow {
  id: string;
  integration_id: string;
  label: string;
  ciphertext: string;
  nonce: string;
  key_version: string;
  status: CredentialStatus;
  mask: string | null;
  header_name?: string | null;
  account_note?: string | null;
  base_url?: string | null;
  created_at: string;
  activated_at: string | null;
  retired_at: string | null;
  last_verified_at: string | null;
}

export interface SessionRow {
  id: string;
  token_hash: string;
  csrf_token: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  epoch: number;
  ip_hash: string | null;
  user_agent: string | null;
}

export interface CheckResult {
  ok: boolean;
  status:
    | "connected"
    | "connected_no_tools"
    | "error"
    | "credential_invalid"
    | "forbidden"
    | "not_found"
    | "protocol_mismatch"
    | "rate_limited"
    | "timeout"
    | "pending_verify"
    | "unsupported";
  httpStatus: number | null;
  latencyMs: number;
  code: string;
  message: string;
}

export interface AuditEntry {
  category: "auth" | "check" | "config" | "operation" | "workflow";
  action: string;
  target?: string | null;
  detail?: Record<string, unknown> | null;
  actor?: string;
}
/** MCP 连接档案（与凭证一一对应，支持多账号） */
export interface McpProfileRow {
  credential_id: string;
  integration_id: string;
  base_url: string;
  header_name: string;
  protocol_version: string | null;
  server_name: string | null;
  server_version: string | null;
  tools_json: string | null;
  tools_count: number;
  next_cursor: string | null;
  business_tools_json: string | null;
  business_tools_count: number | null;
  connected_at: string | null;
  updated_at: string;
}