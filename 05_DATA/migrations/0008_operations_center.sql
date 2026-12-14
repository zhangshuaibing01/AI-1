-- P05-001 产品运营管理中心：人工品名、运营日历、价格计划、运营日志、库存预测、竞品监控
ALTER TABLE product_catalog ADD COLUMN display_name TEXT;
CREATE INDEX IF NOT EXISTS idx_pc_display_name ON product_catalog (display_name);

CREATE TABLE IF NOT EXISTS product_calendar_events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'other',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  actual_status TEXT NOT NULL DEFAULT 'unknown',
  color TEXT NOT NULL DEFAULT '#2563eb',
  notes TEXT,
  data_nature TEXT NOT NULL DEFAULT 'plan',
  source TEXT NOT NULL DEFAULT 'manual',
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pce_store_date ON product_calendar_events (store_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_pce_product ON product_calendar_events (product_id, start_date);

CREATE TABLE IF NOT EXISTS product_price_plans (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  price REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  price_type TEXT NOT NULL DEFAULT 'listing',
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  data_nature TEXT NOT NULL DEFAULT 'plan',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ppp_product_date ON product_price_plans (product_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS product_price_observations (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  price REAL,
  currency TEXT,
  price_type TEXT NOT NULL DEFAULT 'listing',
  observed_at TEXT NOT NULL,
  business_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'lingxing',
  created_at TEXT NOT NULL,
  UNIQUE (product_id, business_date, price_type, source)
);

CREATE TABLE IF NOT EXISTS product_operation_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  op_at TEXT NOT NULL,
  title TEXT NOT NULL,
  op_type TEXT NOT NULL DEFAULT 'other',
  description TEXT,
  reason TEXT,
  before_state TEXT,
  after_state TEXT,
  follow_up TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pol_product_time ON product_operation_logs (product_id, op_at);

CREATE TABLE IF NOT EXISTS product_operation_log_revisions (
  id TEXT PRIMARY KEY,
  log_id TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  edited_at TEXT NOT NULL,
  editor TEXT
);

CREATE TABLE IF NOT EXISTS product_inventory_snapshots (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  available_qty INTEGER NOT NULL DEFAULT 0,
  reserved_qty INTEGER NOT NULL DEFAULT 0,
  inbound_qty INTEGER NOT NULL DEFAULT 0,
  unsellable_qty INTEGER NOT NULL DEFAULT 0,
  sales_7 INTEGER,
  sales_14 INTEGER,
  sales_30 INTEGER,
  avg_7 REAL,
  avg_14 REAL,
  avg_30 REAL,
  rating REAL,
  reviews INTEGER,
  currency TEXT,
  observed_at TEXT NOT NULL,
  business_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'lingxing',
  created_at TEXT NOT NULL,
  UNIQUE (product_id, business_date, source)
);

CREATE TABLE IF NOT EXISTS product_inventory_forecasts (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  period_days INTEGER NOT NULL,
  avg_daily_sales REAL,
  available_qty INTEGER NOT NULL,
  days_left REAL,
  expected_date TEXT,
  basis TEXT,
  computed_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'lingxing'
);
CREATE INDEX IF NOT EXISTS idx_pif_product_time ON product_inventory_forecasts (product_id, computed_at);

CREATE TABLE IF NOT EXISTS competitors (
  id TEXT PRIMARY KEY,
  asin TEXT NOT NULL,
  marketplace TEXT NOT NULL,
  country_code TEXT,
  note_name TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (marketplace, asin)
);

CREATE TABLE IF NOT EXISTS product_competitor_links (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  competitor_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (product_id, competitor_id)
);

CREATE TABLE IF NOT EXISTS competitor_price_snapshots (
  id TEXT PRIMARY KEY,
  competitor_id TEXT NOT NULL,
  price REAL,
  currency TEXT,
  price_type TEXT NOT NULL DEFAULT 'buybox',
  observed_at TEXT NOT NULL,
  business_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'lingxing',
  created_at TEXT NOT NULL,
  UNIQUE (competitor_id, business_date, price_type, source)
);

CREATE TABLE IF NOT EXISTS competitor_activity_records (
  id TEXT PRIMARY KEY,
  competitor_id TEXT NOT NULL,
  activity_type TEXT NOT NULL DEFAULT 'other',
  description TEXT,
  discount TEXT,
  first_seen_at TEXT,
  last_seen_at TEXT,
  confirmed_start TEXT,
  confirmed_end TEXT,
  status TEXT NOT NULL DEFAULT 'observing',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS competitor_rating_snapshots (
  id TEXT PRIMARY KEY,
  competitor_id TEXT NOT NULL,
  rating REAL,
  review_count INTEGER,
  observed_at TEXT NOT NULL,
  business_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'lingxing',
  created_at TEXT NOT NULL,
  UNIQUE (competitor_id, business_date, source)
);

CREATE TABLE IF NOT EXISTS keyword_observations (
  id TEXT PRIMARY KEY,
  owner_type TEXT NOT NULL DEFAULT 'self',
  product_id TEXT,
  competitor_id TEXT,
  asin TEXT NOT NULL,
  marketplace TEXT,
  keyword TEXT NOT NULL,
  natural_rank INTEGER,
  ad_rank INTEGER,
  observed_at TEXT NOT NULL,
  business_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ko_owner ON keyword_observations (owner_type, asin, keyword, business_date);

CREATE TABLE IF NOT EXISTS operation_sync_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  store_id TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  total INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS operation_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);
