-- 产品资料库：多店铺、父子 ASIN、标签、同步任务
CREATE TABLE IF NOT EXISTS product_stores (
  id TEXT PRIMARY KEY,
  integration_key TEXT NOT NULL,
  store_id TEXT NOT NULL,
  store_name TEXT NOT NULL,
  marketplace_id TEXT,
  country_code TEXT,
  seller_id TEXT,
  product_count INTEGER NOT NULL DEFAULT 0,
  parent_count INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'idle',
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (integration_key, store_id)
);

CREATE TABLE IF NOT EXISTS product_catalog (
  id TEXT PRIMARY KEY,
  integration_key TEXT NOT NULL,
  store_id TEXT NOT NULL,
  record_key TEXT NOT NULL,
  node_type TEXT NOT NULL,
  parent_asin TEXT,
  asin TEXT,
  sku TEXT,
  fnsku TEXT,
  parent_id TEXT,
  upstream_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (integration_key, store_id, record_key)
);
CREATE INDEX IF NOT EXISTS idx_pc_store ON product_catalog (integration_key, store_id, node_type);
CREATE INDEX IF NOT EXISTS idx_pc_parent ON product_catalog (integration_key, store_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_pc_asin ON product_catalog (integration_key, store_id, asin);
CREATE INDEX IF NOT EXISTS idx_pc_sku ON product_catalog (integration_key, store_id, sku);

CREATE TABLE IF NOT EXISTS product_tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#2563eb',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_tag_assignments (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (product_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_pta_product ON product_tag_assignments (product_id);
CREATE INDEX IF NOT EXISTS idx_pta_tag ON product_tag_assignments (tag_id);

CREATE TABLE IF NOT EXISTS product_sync_jobs (
  id TEXT PRIMARY KEY,
  integration_key TEXT NOT NULL,
  store_id TEXT,
  status TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

INSERT INTO product_tags (id, name, color, created_at) VALUES
  ('tag-main', '主推款', '#dc2626', datetime('now')),
  ('tag-profit', '利润款', '#16a34a', datetime('now')),
  ('tag-new', '新品', '#2563eb', datetime('now')),
  ('tag-potential', '潜力款', '#d97706', datetime('now')),
  ('tag-clearance', '清仓款', '#6b7280', datetime('now'))
ON CONFLICT(name) DO NOTHING;
