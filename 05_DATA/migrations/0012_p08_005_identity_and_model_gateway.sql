-- P08-005-A：统一业务身份/授权基础表 + 内置模型网关（配置、密钥轮换、用量审计、会话）
-- 全部为新增表（IF NOT EXISTS），不修改、不删除任何已有业务表与数据；未映射记录不做默认归属。

-- 1) 业务主体（客户）
CREATE TABLE IF NOT EXISTS business_entities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2) 业务主体 ↔ 连接凭证 ↔ 店铺 的授权关系（数据隔离机制，不新增 MCP 业务权限分类）
CREATE TABLE IF NOT EXISTS business_entity_stores (
  id TEXT PRIMARY KEY,
  entity_id TEXT NOT NULL,
  integration_key TEXT NOT NULL,
  store_id TEXT NOT NULL,
  marketplace TEXT NOT NULL DEFAULT '',
  store_name TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (entity_id, integration_key, store_id, marketplace)
);
CREATE INDEX IF NOT EXISTS idx_business_entity_stores_entity ON business_entity_stores(entity_id, status);
CREATE INDEX IF NOT EXISTS idx_business_entity_stores_store ON business_entity_stores(integration_key, store_id);

-- 3) 内置模型配置（每个供应商 + 模型一条；API Key 仅存 AES-256-GCM 密文与掩码）
CREATE TABLE IF NOT EXISTS ai_model_configs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  protocol TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  api_key_ciphertext TEXT,
  api_key_nonce TEXT,
  api_key_mask TEXT,
  key_version TEXT,
  pending_key_ciphertext TEXT,
  pending_key_nonce TEXT,
  pending_key_mask TEXT,
  pending_key_version TEXT,
  pending_key_created_at TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unconfigured',
  last_error_code TEXT,
  last_error_message TEXT,
  last_verified_at TEXT,
  timeout_ms INTEGER NOT NULL DEFAULT 20000,
  max_output_tokens INTEGER NOT NULL DEFAULT 1024,
  daily_budget REAL,
  monthly_budget REAL,
  max_requests_per_day INTEGER,
  max_concurrency INTEGER NOT NULL DEFAULT 2,
  currency TEXT NOT NULL DEFAULT 'USD',
  price_input_per_mtok REAL,
  price_output_per_mtok REAL,
  price_source TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_model_configs_default ON ai_model_configs(is_default, enabled);

-- 4) 模型密钥轮换历史（只含密文与掩码，可回滚）
CREATE TABLE IF NOT EXISTS ai_model_key_history (
  id TEXT PRIMARY KEY,
  config_id TEXT NOT NULL,
  ciphertext TEXT,
  nonce TEXT,
  mask TEXT,
  key_version TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_at TEXT,
  retired_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_model_key_history_config ON ai_model_key_history(config_id, created_at);

-- 5) 模型调用审计与用量（不保存完整提示词/业务原文）
CREATE TABLE IF NOT EXISTS ai_model_usage (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  config_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  protocol TEXT NOT NULL,
  model TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL,
  error_code TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  duration_ms INTEGER,
  cost_status TEXT NOT NULL DEFAULT 'unknown',
  cost_amount REAL,
  currency TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_model_usage_config_time ON ai_model_usage(config_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_model_usage_request ON ai_model_usage(request_id);

-- 6) 内置模型会话与消息（与规则助手 ai_assistant_* 独立，不互相冒用）
CREATE TABLE IF NOT EXISTS ai_model_chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT,
  config_id TEXT,
  model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_model_chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  usage_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_model_chat_messages_session ON ai_model_chat_messages(session_id, created_at);
-- 7) 复用既有 ai-models 软件对接登记位（仅更新说明，不改适配状态与启用状态；真实 Key 验证通过前保持未适配）
UPDATE integrations SET description = '内置智能模型网关：通过官方模型 API 接入（配置/密钥/连接测试/用量预算由 /api/models 与第12页模型配置区管理）' WHERE key = 'ai-models';
