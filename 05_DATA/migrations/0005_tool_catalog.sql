-- 领星业务工具目录（惰性缓存）：用于判定 action 实际执行的工具是读还是写
CREATE TABLE IF NOT EXISTS mcp_tool_catalog (
  id TEXT PRIMARY KEY,
  integration_key TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  display_name TEXT,
  description TEXT,
  tool_type TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (integration_key, tool_id)
);

CREATE INDEX IF NOT EXISTS idx_tool_catalog_lookup ON mcp_tool_catalog (integration_key, tool_id);
