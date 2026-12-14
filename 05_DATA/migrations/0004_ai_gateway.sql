-- 0004：AI 智能账号、统一 MCP 网关与读写权限中心
-- 说明：权限只有 can_read / can_write 两个业务开关；工具内部分类写入工具注册表，
-- 仅用于技术安全判定，不构成用户授权维度。

CREATE TABLE IF NOT EXISTS ai_accounts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  label TEXT NOT NULL,
  note TEXT,
  auth_mode TEXT NOT NULL DEFAULT 'token',
  status TEXT NOT NULL DEFAULT 'pending_authorization',
  can_read INTEGER NOT NULL DEFAULT 0,
  can_write INTEGER NOT NULL DEFAULT 0,
  authorized_at TEXT,
  last_used_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_accounts_platform ON ai_accounts(platform);

CREATE TABLE IF NOT EXISTS ai_tokens (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_ai_tokens_account ON ai_tokens(account_id);

CREATE TABLE IF NOT EXISTS mcp_tool_registry (
  id TEXT PRIMARY KEY,
  integration_key TEXT NOT NULL,
  upstream_name TEXT NOT NULL,
  exposed_name TEXT NOT NULL,
  description TEXT,
  input_schema TEXT,
  kind TEXT NOT NULL,
  source TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  behavior_verified INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE(integration_key, upstream_name)
);

CREATE INDEX IF NOT EXISTS idx_tool_registry_integration ON mcp_tool_registry(integration_key);

CREATE TABLE IF NOT EXISTS mcp_call_logs (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  token_id TEXT,
  platform TEXT,
  integration_key TEXT,
  tool_name TEXT,
  kind TEXT,
  status TEXT NOT NULL,
  params_digest TEXT,
  result_digest TEXT,
  latency_ms INTEGER,
  error_code TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_call_logs_created ON mcp_call_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_mcp_call_logs_account ON mcp_call_logs(account_id);

-- 领星 MCP 网关工具的默认分类（行为已在 P02-001 实测确认，只读探针 help/search/approval_status）
INSERT OR IGNORE INTO mcp_tool_registry
  (id, integration_key, upstream_name, exposed_name, description, input_schema, kind, source, available, behavior_verified, first_seen_at, last_seen_at)
VALUES
  ('reg-lingxing-help', 'lingxing-mcp', 'help', 'lingxing_help',
   '查询领星 MCP 当前可调用的业务工具及推荐调用链路（只读）。', NULL, 'read', 'gateway', 1, 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('reg-lingxing-search', 'lingxing-mcp', 'search', 'lingxing_search',
   '检索指定领星业务工具的 JSON Schema（只读）。', NULL, 'read', 'gateway', 1, 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('reg-lingxing-approval', 'lingxing-mcp', 'approval_status', 'lingxing_approval_status',
   '查询领星审批或执行状态（只读）。', NULL, 'read', 'gateway', 1, 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z'),
  ('reg-lingxing-action', 'lingxing-mcp', 'action', 'lingxing_action',
   '执行指定领星业务工具，可能改变业务状态（写入类，需 Write 权限）。', NULL, 'mixed', 'gateway', 1, 1, '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z');

INSERT INTO system_settings (key, value, updated_at) VALUES ('ai_gateway_enabled', '1', datetime('now')) ON CONFLICT(key) DO NOTHING;