-- P06-001 AI 智能运营中枢：任务、巡检、知识库、AI 助手与计划版本
CREATE TABLE IF NOT EXISTS ai_tasks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  task_type TEXT NOT NULL,
  description TEXT,
  scope_type TEXT NOT NULL DEFAULT 'global',
  store_id TEXT,
  product_id TEXT,
  trigger_mode TEXT NOT NULL DEFAULT 'manual',
  frequency TEXT NOT NULL DEFAULT 'daily',
  schedule_time TEXT NOT NULL DEFAULT '09:00',
  schedule_day INTEGER,
  run_date TEXT,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  data_source TEXT,
  config_json TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  last_run_at TEXT,
  next_run_at TEXT,
  last_result TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_tasks_due ON ai_tasks(enabled, next_run_at);

CREATE TABLE IF NOT EXISTS ai_task_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  run_key TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  data_source TEXT,
  data_completeness TEXT,
  summary TEXT,
  problems TEXT,
  ai_conclusion TEXT,
  suggestions TEXT,
  error TEXT,
  log TEXT,
  result_json TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_task_runs_key ON ai_task_runs(run_key);
CREATE INDEX IF NOT EXISTS idx_ai_task_runs_task ON ai_task_runs(task_id, started_at DESC);

CREATE TABLE IF NOT EXISTS inspection_items (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  target_type TEXT NOT NULL DEFAULT 'product',
  store_id TEXT,
  product_id TEXT,
  data_source TEXT,
  fields TEXT,
  frequency TEXT NOT NULL DEFAULT 'daily',
  condition_text TEXT,
  normal_range TEXT,
  warn_threshold TEXT,
  critical_threshold TEXT,
  analysis_rule TEXT,
  output_format TEXT,
  risk_level TEXT NOT NULL DEFAULT 'medium',
  enabled INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspection_runs (
  id TEXT PRIMARY KEY,
  item_id TEXT,
  task_id TEXT,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  summary TEXT,
  findings_count INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_inspection_runs_time ON inspection_runs(started_at DESC);

CREATE TABLE IF NOT EXISTS inspection_findings (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  store_id TEXT,
  product_id TEXT,
  checked_at TEXT NOT NULL,
  actual_data TEXT,
  rule_version TEXT,
  result TEXT NOT NULL,
  reason TEXT,
  ai_analysis TEXT,
  suggestion TEXT,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_findings_time ON inspection_findings(checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_findings_product ON inspection_findings(product_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  scope_site TEXT,
  scope_product_id TEXT,
  tags TEXT,
  summary TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  source_type TEXT NOT NULL DEFAULT 'text',
  effective_from TEXT,
  effective_to TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_knowledge_docs_category ON knowledge_documents(category, status);

CREATE TABLE IF NOT EXISTS knowledge_versions (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  change_note TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_version ON knowledge_versions(doc_id, version);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  keywords TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_doc ON knowledge_chunks(doc_id, version);

CREATE TABLE IF NOT EXISTS knowledge_rules (
  id TEXT PRIMARY KEY,
  doc_id TEXT,
  rule_type TEXT NOT NULL,
  name TEXT NOT NULL,
  site TEXT,
  product_id TEXT,
  activity_type TEXT,
  condition_json TEXT,
  action_json TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  effective_from TEXT,
  effective_to TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_knowledge_rules_type ON knowledge_rules(rule_type, enabled);

CREATE TABLE IF NOT EXISTS ai_assistant_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  product_id TEXT,
  store_id TEXT,
  context_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_assistant_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations_json TEXT,
  tool_calls_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_messages_session ON ai_assistant_messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS ai_plan_versions (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  product_id TEXT NOT NULL,
  store_id TEXT,
  title TEXT NOT NULL,
  activity_type TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  reference_price REAL,
  reference_source TEXT,
  reference_observed_at TEXT,
  reference_type TEXT,
  base_price REAL,
  min_margin REAL,
  currency TEXT,
  knowledge_refs TEXT,
  input_json TEXT,
  summary TEXT,
  version_no INTEGER NOT NULL DEFAULT 1,
  parent_plan_id TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_plan_product ON ai_plan_versions(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_plan_items (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  phase TEXT NOT NULL,
  item_type TEXT NOT NULL,
  title TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  price REAL,
  currency TEXT,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  calendar_event_id TEXT,
  price_plan_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_items_plan ON ai_plan_items(plan_id);

CREATE TABLE IF NOT EXISTS plan_dependencies (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  depends_on_type TEXT NOT NULL,
  depends_on_id TEXT,
  rule_json TEXT,
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO inspection_items
(id,key,name,category,description,data_source,fields,frequency,condition_text,normal_range,warn_threshold,critical_threshold,analysis_rule,output_format,risk_level,enabled,builtin,status,created_at,updated_at)
VALUES
('ins_price','price','价格巡检','price','检查当前售价、计划售价与实际售价偏离','erp_listing + AI-1 价格计划','listing_price,regular_price,price_plan','daily','计划价与实际价差异','差异 <= 3%','差异 > 3%','差异 > 10%','对比最新实际价与有效价格计划','当前价 / 计划价 / 差异 / 结论','high',1,1,'active',datetime('now'),datetime('now')),
('ins_buybox','buybox','购物车巡检','price','检查 Buy Box 获取状态','待接入：领星 Listing 无 Buy Box 状态字段','buybox_status','daily','Buy Box 状态','有购物车','丢失风险','已丢失','无字段时输出待接入','状态 / 结论','high',1,1,'pending',datetime('now'),datetime('now')),
('ins_underline','underline','下划线巡检','price','检查划线价与当前售价关系','erp_listing.regular_price/list_price','regular_price,list_price,listing_price','daily','划线价是否存在及变化','划线价 >= 售价','划线价低于售价','划线价缺失','比较划线价与售价','划线价 / 售价 / 差异','medium',1,1,'active',datetime('now'),datetime('now')),
('ins_rating','rating','评分巡检','reputation','检查评分及异常下降','product_inventory_snapshots.rating','rating','daily','评分变化','评分稳定','下降 >= 0.2','下降 >= 0.5','对比最近两次有效观察','当前评分 / 变化 / 结论','high',1,1,'active',datetime('now'),datetime('now')),
('ins_reviews','reviews','评论数巡检','reputation','检查评论数量变化','product_inventory_snapshots.reviews','reviews','daily','评论数变化','评论增长','零增长','负增长','对比历史快照','当前评论数 / 变化','medium',1,1,'active',datetime('now'),datetime('now')),
('ins_sales','sales','销量巡检','sales','检查 7/14/30 天销量趋势','product_inventory_snapshots.sales_7/14/30','sales_7,sales_14,sales_30','daily','销量趋势与历史对比','波动 <= 20%','下降 > 20%','下降 > 50%','比较短期与长期日均','7/14/30 销量 / 趋势','high',1,1,'active',datetime('now'),datetime('now')),
('ins_profit','profit','利润巡检','profit','检查单件利润与利润率','待接入：真实成本、佣金、广告费用','cost,commission,ad_cost,profit,margin','daily','利润率与底线','利润率 >= 知识库底线','低于底线','负利润','缺成本时输出数据不足','利润 / 利润率 / 结论','high',1,1,'pending',datetime('now'),datetime('now')),
('ins_ranking','ranking','排名巡检','traffic','检查关键词自然/广告排名','待接入：关键词排名数据源','keyword,natural_rank,ad_rank','daily','排名变化','排名稳定','下降 > 10 位','下降 > 30 位','无数据源时不输出排名','关键词 / 排名 / 变化','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_inventory','inventory','库存巡检','inventory','检查可售库存、日均销量与售罄日期','product_inventory_snapshots + forecast','available_qty,avg_daily_sales,days_left','daily','预计可售天数','> 30 天','15-30 天','< 15 天','使用 14 天预测口径','可售 / 日均 / 天数 / 日期','high',1,1,'active',datetime('now'),datetime('now')),
('ins_age','inventory_age','库龄巡检','inventory','检查库龄与长期仓储风险','待接入：库龄数据源','age_days,long_term_qty','weekly','库龄区间','<= 180 天','181-270 天','> 270 天','无库龄字段时输出待接入','库龄分布 / 风险','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_activity','activity','活动巡检','operation','检查当前活动、计划活动与实际状态','AI-1 运营日历','event_type,start_date,end_date,status,actual_status','daily','活动计划与实际状态','按计划执行','计划待核实','计划已过期未完成','对比日历计划与状态','活动 / 日期 / 状态 / 结论','high',1,1,'active',datetime('now'),datetime('now')),
('ins_ad_budget','ad_budget','广告活动组预算巡检','advertising','检查预算、花费与耗尽','待接入：广告 API','campaign,budget,spend','daily','预算使用率','< 80%','80-100%','超预算','无广告数据源时输出待接入','预算 / 花费 / 使用率','high',1,1,'pending',datetime('now'),datetime('now')),
('ins_ad_group','ad_group','广告组诊断','advertising','检查曝光、点击、花费、转化、ACOS、ROAS','待接入：广告 API','impressions,clicks,spend,orders,acos,roas','daily','ACOS/ROAS 异常','在目标范围','偏离目标','严重偏离','无广告数据源时输出待接入','指标 / 结论','high',1,1,'pending',datetime('now'),datetime('now')),
('ins_ad_share','ad_share','广告占比巡检','advertising','检查广告销售占比与 TACOS','待接入：广告 API + 销售数据','ad_sales,total_sales,acos,tacos','weekly','TACOS/ACOS','在目标范围','高于目标','显著高于目标','无广告数据源时输出待接入','占比 / 结论','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_search_term','search_term','搜索关键词诊断','advertising','检查关键词曝光、点击、转化与排名','待接入：广告 API + 关键词排名','search_term,impressions,clicks,orders,rank','weekly','关键词异常','稳定','下降','严重下降','无数据源时输出待接入','关键词 / 指标','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_shipment','shipment','货件跟进巡检','supply','检查货件状态、预计送达与入仓','待接入：货件数据源','shipment_status,eta,received_at','daily','货件延迟','按时','延迟','严重延迟','无数据源时输出待接入','货件 / 状态 / ETA','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_qa','qa','QA 回复巡检','service','检查新增 QA 与待回复问题','待接入：QA 数据源','new_questions,pending,reply_status','daily','待回复数量','0','1-3','> 3','无数据源时输出待接入','问题 / 状态','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_rhythm','rhythm','节奏把控巡检','operation','检查价格、活动、广告、库存节奏衔接','AI-1 运营日历 + 库存预测','event,price_plan,inventory_days','daily','活动前库存与价格计划','衔接正常','存在缺口','活动前将断货','交叉检查活动前 7 天库存与价格计划','异常 / 建议','high',1,1,'active',datetime('now'),datetime('now')),
('ins_promotion_words','promotion_words','推广词监控','advertising','检查推广词排名与表现','待接入：关键词排名 + 广告 API','keyword,rank,performance','weekly','推广词变化','稳定','下降','严重下降','无数据源时输出待接入','关键词 / 变化','medium',1,1,'pending',datetime('now'),datetime('now')),
('ins_traffic','traffic','流量结构巡检','traffic','检查自然/广告流量占比与变化','待接入：流量数据源','natural_sessions,ad_sessions,share','weekly','流量结构','稳定','结构变化','严重依赖单一流量','无数据源时输出待接入','流量 / 占比','medium',1,1,'pending',datetime('now'),datetime('now'));
