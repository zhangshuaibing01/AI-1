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