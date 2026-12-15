-- P06-001：数据源能力映射（只记录已确认能力，不虚构字段）
CREATE TABLE IF NOT EXISTS data_source_capabilities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  tool_name TEXT,
  parameters TEXT,
  return_fields TEXT,
  sites TEXT,
  target TEXT,
  read_permission INTEGER NOT NULL DEFAULT 1,
  update_frequency TEXT,
  pagination INTEGER NOT NULL DEFAULT 0,
  rate_limit TEXT,
  last_success_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO data_source_capabilities
(id,name,kind,tool_name,parameters,return_fields,sites,target,read_permission,update_frequency,pagination,rate_limit,status,notes,updated_at)
VALUES
('ds_erp_listing','领星商品 / Listing','mcp','erp_listing','store_id,page,page_size','sku,asin,fnsku,parent_asin,title,price','按店铺授权站点','店铺产品档案',1,'手动或每日同步',1,'上游限流，分批 50 行','connected','用于产品资料与价格观察；不含 Buy Box、关键词排名',datetime('now')),
('ds_store_options','领星店铺选项','mcp','amazon_marketplace_store_options','无','store_id,store_name,marketplace','按账号授权','店铺列表',1,'随产品同步',0,'低','connected','只读店铺目录',datetime('now')),
('ds_ai1_inventory','AI-1 库存快照','internal','product_inventory_snapshots','product_id,business_date','available_qty,avg_14,rating,reviews,sales_7,sales_14,sales_30','全部店铺','库存 / 销量 / 评分',1,'随同步更新',1,'内部 D1','connected','预测基于真实快照，无快照时输出数据不足',datetime('now')),
('ds_ai1_calendar','AI-1 运营日历','internal','operations_calendar','from,to,store_id,product_id','events,price_plans,logs','全部店铺','活动 / 价格计划 / 日志',1,'实时',1,'内部 D1','connected','只读写 AI-1，不写亚马逊',datetime('now')),
('ds_ai1_knowledge','AI-1 运营知识库','internal','knowledge_documents','category,status,q','title,body,version,effective_from,effective_to','全部站点','运营规则与经验',1,'人工维护',1,'内部 D1','connected','AI 只检索已发布且在有效期内的知识',datetime('now')),
('ds_competitor','竞品监控（有限）','internal','ai1_competitors','product_id','asin,price,rating,activity','已添加竞品','竞品价格 / 评分',1,'手动更新',1,'内部 D1','partial','竞品关键词排名与活动精确起止上游无字段',datetime('now')),
('ds_ads','亚马逊广告 API','mcp',NULL,NULL,NULL,'US / UK 等','广告预算 / ACOS / TACOS / 搜索词',0,'待接入',0,'未知','pending','当前未接入 Ads API，广告类巡检显示待接入',datetime('now')),
('ds_buybox','Buy Box 状态','mcp',NULL,NULL,NULL,'全部站点','购物车获取状态',0,'待接入',0,'未知','pending','领星 Listing 无 Buy Box 字段',datetime('now')),
('ds_rank','关键词排名','mcp',NULL,NULL,NULL,'全部站点','自然 / 广告排名',0,'待接入',0,'未知','pending','无排名数据源，不生成推断排名',datetime('now')),
('ds_qa','QA 问答','mcp',NULL,NULL,NULL,'全部站点','问题 / 回复状态',0,'待接入',0,'未知','pending','无 QA 数据源',datetime('now')),
('ds_shipment','货件 / 物流','mcp',NULL,NULL,NULL,'全部站点','货件与入仓状态',0,'待接入',0,'未知','pending','无货件数据源',datetime('now')),
('ds_traffic','流量结构','mcp',NULL,NULL,NULL,'全部站点','自然 / 广告流量占比',0,'待接入',0,'未知','pending','无流量来源字段',datetime('now')),
('ds_cost','成本 / 佣金 / 广告费','internal',NULL,NULL,NULL,'全部店铺','真实成本与费用',0,'待录入',0,'内部 D1','pending','缺少成本主档，利润巡检输出数据不足，不编造利润',datetime('now'));
