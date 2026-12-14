-- P02-001：领星 MCP 真实对接
-- 1) 软件名称修正：领先 MCP → 领星 MCP（保留模块 ID int-leading-mcp 与全部历史配置/凭证）
-- 2) 凭证增加账号级元数据：请求头名称、账号备注、服务地址（支持多账号）
-- 3) 新增 MCP 连接档案表（协议版本、服务端信息、工具快照）
-- 4) 新增跨实例共享限流表（替代进程内计数）

UPDATE integrations
SET key         = 'lingxing-mcp',
    name        = '领星 MCP',
    description = '领星 ERP 官方 MCP 服务（Streamable HTTP，X-Mcp-Key 认证）。地址与密钥由管理员在后台直接维护。',
    adapter     = 'mcp',
    auth_type   = 'header',
    base_url    = 'https://openmcp.lingxing.com/mcp-servers/lingxing-mcp',
    status      = 'unconfigured',
    updated_at  = datetime('now')
WHERE key = 'leading-mcp';

ALTER TABLE integration_credentials ADD COLUMN header_name TEXT;
ALTER TABLE integration_credentials ADD COLUMN account_note TEXT;
ALTER TABLE integration_credentials ADD COLUMN base_url TEXT;

CREATE TABLE IF NOT EXISTS integration_mcp_profiles (
  credential_id        TEXT PRIMARY KEY,
  integration_id       TEXT NOT NULL,
  base_url             TEXT NOT NULL,
  header_name          TEXT NOT NULL,
  protocol_version     TEXT,
  server_name          TEXT,
  server_version       TEXT,
  tools_json           TEXT,
  tools_count          INTEGER NOT NULL DEFAULT 0,
  next_cursor          TEXT,
  business_tools_json  TEXT,
  business_tools_count INTEGER,
  connected_at         TEXT,
  updated_at           TEXT NOT NULL,
  FOREIGN KEY (credential_id) REFERENCES integration_credentials(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mcp_profile_integration ON integration_mcp_profiles(integration_id);

CREATE TABLE IF NOT EXISTS request_limits (
  scope        TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL
);

INSERT INTO system_settings (key, value, updated_at)
VALUES ('mcp_last_rate_limited_at', '', datetime('now'))
ON CONFLICT(key) DO NOTHING;