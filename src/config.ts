/**
 * 系统常量配置
 * 说明：所有时间均为 UTC ISO 字符串存储。
 */

export const APP_NAME = "AI-1";
export const APP_SUBTITLE = "AI 自动化工作流管理中心";
export const APP_VERSION = "0.1.0";

/** 会话有效期（小时） */
export const SESSION_TTL_HOURS = 12;
/** 会话滑动续期上限（小时，自创建起） */
export const SESSION_MAX_LIFETIME_HOURS = 24;

/** 会话 Cookie 名称 */
export const SESSION_COOKIE = "ai1_sid";

/** 密码派生迭代次数（见 00_PROJECT/07_DECISIONS.md 中关于 Workers Free 计划 CPU 限制的说明） */
export const PBKDF2_ITERATIONS = 20000;

/** 登录限流：单 IP 15 分钟内最大失败次数 */
export const AUTH_MAX_FAILURES_PER_IP = 5;
export const AUTH_IP_WINDOW_MINUTES = 15;
/** 登录限流：全站 30 分钟内最大失败次数（防分布式撞库） */
export const AUTH_MAX_FAILURES_GLOBAL = 40;
export const AUTH_GLOBAL_WINDOW_MINUTES = 30;

/** 密码最小长度 */
export const PASSWORD_MIN_LENGTH = 16;

/** 凭证加密密钥版本 */
export const CREDENTIAL_KEY_VERSION = "v1";

/** 运行日志默认返回条数 */
export const LOG_DEFAULT_LIMIT = 50;
export const LOG_MAX_LIMIT = 200;

/** 允许的对接服务域名白名单（SSRF 防护，按租户可扩展） */
export const DEFAULT_ALLOWED_HOSTS = [
  "openmcp.lingxing.com",
  "api.github.com",
  "api.cloudflare.com",
  "api.openai.com",
  "api.anthropic.com",
  "openapi.lingxing.com",
  "api.lingxing.com",
  "sif-api.sorilo-uk.com",
  "listing-copy-api.sorilo-uk.com"
];

/* ------------------------- MCP（领星）对接参数 ------------------------- */

/** 领星 MCP 官方服务地址（可在后台修改，但必须命中白名单） */
export const LINGXING_MCP_URL = "https://openmcp.lingxing.com/mcp-servers/lingxing-mcp";
/** 领星 MCP 官方认证请求头名称 */
export const LINGXING_MCP_HEADER = "X-Mcp-Key";
/** 领星官方频率限制：约 1 次/秒、100 次/分钟；这里取更保守的上限 */
export const MCP_MIN_INTERVAL_MS = 1100;
export const MCP_MAX_PER_MINUTE = 60;
/** 单次 MCP 请求超时 */
export const MCP_TIMEOUT_MS = 9000;

/** 状态中文映射 */
export const STATUS_LABELS: Record<string, string> = {
  unconfigured: "未配置",
  pending_verify: "待验证",
  unadapted: "待适配",
  checking: "检测中",
  connected: "已连接",
  connected_no_tools: "已连接但无可用工具",
  credential_invalid: "认证失败",
  forbidden: "权限不足",
  not_found: "地址错误",
  protocol_mismatch: "协议不兼容",
  rate_limited: "服务限流",
  timeout: "连接超时",
  error: "连接异常",
  disabled: "已停用"
};