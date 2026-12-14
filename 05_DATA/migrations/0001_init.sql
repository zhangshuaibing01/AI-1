-- AI-1 初始化迁移（V2.0）
-- 约定：时间使用 ISO8601 UTC 文本；布尔使用 0/1 整数。
PRAGMA foreign_keys = ON;

/* 1. 软件对接基础信息 */
CREATE TABLE IF NOT EXISTS integrations (
  id              TEXT PRIMARY KEY,
  key             TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  description     TEXT,
  category        TEXT NOT NULL DEFAULT 'external',
  base_url        TEXT,
  auth_type       TEXT NOT NULL DEFAULT 'bearer',
  adapter         TEXT NOT NULL DEFAULT 'unsupported',
  enabled         INTEGER NOT NULL DEFAULT 1,
  status          TEXT NOT NULL DEFAULT 'unconfigured',
  last_checked_at TEXT,
  last_error      TEXT,
  sort_order      INTEGER NOT NULL DEFAULT 100,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

/* 2. 对接配置版本（不含任何密钥，仅记录非敏感配置历史） */
CREATE TABLE IF NOT EXISTS integration_configs (
  id             TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL,
  version        INTEGER NOT NULL,
  config_json    TEXT NOT NULL,
  changed_by     TEXT NOT NULL DEFAULT 'admin',
  created_at     TEXT NOT NULL,
  FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_configs_integration ON integration_configs(integration_id, version DESC);

/* 3. 加密凭证及版本 */
CREATE TABLE IF NOT EXISTS integration_credentials (
  id               TEXT PRIMARY KEY,
  integration_id   TEXT NOT NULL,
  label            TEXT NOT NULL,
  ciphertext       TEXT NOT NULL,
  nonce            TEXT NOT NULL,
  key_version      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending',
  mask             TEXT,
  created_at       TEXT NOT NULL,
  activated_at     TEXT,
  retired_at       TEXT,
  last_verified_at TEXT,
  FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_credentials_integration ON integration_credentials(integration_id, status);

/* 4. 连接检测记录 */
CREATE TABLE IF NOT EXISTS integration_checks (
  id             TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL,
  credential_id  TEXT,
  status         TEXT NOT NULL,
  http_status    INTEGER,
  latency_ms     INTEGER NOT NULL DEFAULT 0,
  error_code     TEXT,
  error_message  TEXT,
  checked_at     TEXT NOT NULL,
  FOREIGN KEY (integration_id) REFERENCES integrations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_checks_integration ON integration_checks(integration_id, checked_at DESC);

/* 5. 非敏感系统设置 */
CREATE TABLE IF NOT EXISTS system_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

/* 6. 脱敏操作日志 */
CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  category   TEXT NOT NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  actor      TEXT NOT NULL DEFAULT 'admin',
  ip_hash    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_category ON audit_logs(category, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at DESC);

/* 7. 登录会话 */
CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  csrf_token   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at   TEXT,
  epoch        INTEGER NOT NULL DEFAULT 1,
  ip_hash      TEXT,
  user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

/* 8. 登录与初始化限流 */
CREATE TABLE IF NOT EXISTS auth_attempts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash      TEXT NOT NULL,
  action       TEXT NOT NULL DEFAULT 'login',
  success      INTEGER NOT NULL DEFAULT 0,
  attempted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_ip ON auth_attempts(ip_hash, attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_attempts_time ON auth_attempts(attempted_at DESC);

/* 9. 工作流定义（本阶段仅结构） */
CREATE TABLE IF NOT EXISTS workflow_definitions (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  enabled     INTEGER NOT NULL DEFAULT 0,
  definition_json TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

/* 10. 工作流运行记录（本阶段仅结构） */
CREATE TABLE IF NOT EXISTS workflow_runs (
  id            TEXT PRIMARY KEY,
  workflow_id   TEXT NOT NULL,
  status        TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  duration_ms   INTEGER,
  summary       TEXT,
  FOREIGN KEY (workflow_id) REFERENCES workflow_definitions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_runs_workflow ON workflow_runs(workflow_id, started_at DESC);

/* 11. AI 智能体（本阶段仅结构） */
CREATE TABLE IF NOT EXISTS agents (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  role        TEXT,
  duty        TEXT,
  model       TEXT,
  prompt_version TEXT,
  enabled     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

/* 12. 部署记录（非敏感版本信息） */
CREATE TABLE IF NOT EXISTS deployment_records (
  id           TEXT PRIMARY KEY,
  version      TEXT NOT NULL,
  commit_sha   TEXT,
  environment  TEXT NOT NULL DEFAULT 'production',
  worker_name  TEXT NOT NULL DEFAULT 'ai-1',
  deployed_at  TEXT NOT NULL,
  deployed_by  TEXT,
  note         TEXT
);
CREATE INDEX IF NOT EXISTS idx_deploy_time ON deployment_records(deployed_at DESC);

/* 初始设置 */
INSERT INTO system_settings (key, value, updated_at) VALUES ('session_epoch', '1', datetime('now')) ON CONFLICT(key) DO NOTHING;
INSERT INTO system_settings (key, value, updated_at) VALUES ('system_name', 'AI-1', datetime('now')) ON CONFLICT(key) DO NOTHING;
INSERT INTO system_settings (key, value, updated_at) VALUES ('initialized', 'false', datetime('now')) ON CONFLICT(key) DO NOTHING;