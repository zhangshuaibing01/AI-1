-- P05 演示数据（全部为虚拟数据，仅用于本地 UI 验收，禁止用于生产）
INSERT OR REPLACE INTO product_stores (id, integration_key, store_id, store_name, marketplace_id, country_code, seller_id, product_count, parent_count, last_synced_at, sync_status, created_at, updated_at) VALUES
 ('ps_demo_us','lingxing-mcp','9001','Demo US Store','ATVPDKIKX0DER','US','SELLER-DEMO',6,2,'2026-12-15T00:10:00Z','idle','2026-12-01T00:00:00Z','2026-12-15T00:10:00Z'),
 ('ps_demo_uk','lingxing-mcp','9002','Demo UK Store','A1F83G8C2ARO7P','GB','SELLER-DEMO-UK',3,1,'2026-12-15T00:10:00Z','idle','2026-12-01T00:00:00Z','2026-12-15T00:10:00Z');
INSERT OR REPLACE INTO product_catalog (id, integration_key, store_id, record_key, node_type, parent_asin, asin, sku, fnsku, parent_id, upstream_id, is_active, first_seen_at, last_seen_at, display_name) VALUES
 ('pc_demo_p1','lingxing-mcp','9001','asin:DEMO-P1','parent','DEMO-P1','DEMO-P1',NULL,NULL,NULL,'9001-P1',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','胡桃木桌面收纳架'),
 ('pc_demo_c1','lingxing-mcp','9001','msku:DEMO-C1','child','DEMO-P1','DEMO-A1','DEMO-C1','XDEMO01','pc_demo_p1','9001-C1',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','收纳架·小号'),
 ('pc_demo_c2','lingxing-mcp','9001','msku:DEMO-C2','child','DEMO-P1','DEMO-A2','DEMO-C2','XDEMO02','pc_demo_p1','9001-C2',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z',NULL),
 ('pc_demo_s1','lingxing-mcp','9001','msku:DEMO-S1','standalone','DEMO-S1','DEMO-S1','DEMO-S1','XDEMO03',NULL,'9001-S1',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','金属平板支架'),
 ('pc_demo_p2','lingxing-mcp','9001','asin:DEMO-P2','parent','DEMO-P2','DEMO-P2',NULL,NULL,NULL,'9001-P2',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','硅胶厨房垫套装'),
 ('pc_demo_c3','lingxing-mcp','9001','msku:DEMO-C3','child','DEMO-P2','DEMO-A3','DEMO-C3','XDEMO04','pc_demo_p2','9001-C3',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','厨房垫·灰色'),
 ('pc_demo_p3','lingxing-mcp','9002','msku:DEMO-U1','standalone','DEMO-U1','DEMO-U1','DEMO-U1','XDEMO05',NULL,'9002-U1',1,'2026-11-01T00:00:00Z','2026-12-15T00:10:00Z','黄铜门铰链');
INSERT OR REPLACE INTO product_tag_assignments (id, product_id, tag_id, created_at) VALUES
 ('pta_d1','pc_demo_p1','tag-main','2026-11-02T00:00:00Z'),
 ('pta_d2','pc_demo_c1','tag-profit','2026-11-02T00:00:00Z'),
 ('pta_d3','pc_demo_s1','tag-new','2026-11-02T00:00:00Z'),
 ('pta_d4','pc_demo_p3','tag-potential','2026-11-02T00:00:00Z');
INSERT OR REPLACE INTO product_inventory_snapshots (id, product_id, store_id, available_qty, reserved_qty, inbound_qty, unsellable_qty, sales_7, sales_14, sales_30, avg_7, avg_14, avg_30, rating, reviews, currency, observed_at, business_date, source, created_at) VALUES
 ('inv_c1_1215','pc_demo_c1','9001',140,12,60,2,70,140,300,10,10,10,4.6,128,'USD','2026-12-15T00:10:00Z','2026-12-15','lingxing:erp_listing','2026-12-15T00:10:00Z'),

 ('inv_c2_1215','pc_demo_c2','9001',0,0,0,0,0,0,0,0,0,0,4.2,31,'USD','2026-12-15T00:10:00Z','2026-12-15','lingxing:erp_listing','2026-12-15T00:10:00Z'),

 ('inv_s1_1215','pc_demo_s1','9001',58,4,0,1,21,42,90,3,3,3,4.7,64,'USD','2026-12-15T00:10:00Z','2026-12-15','lingxing:erp_listing','2026-12-15T00:10:00Z'),

 ('inv_p3_1215','pc_demo_p3','9002',26,2,40,0,7,14,35,1,1,1.17,4.4,19,'GBP','2026-12-15T00:10:00Z','2026-12-15','lingxing:erp_listing','2026-12-15T00:10:00Z');

INSERT OR REPLACE INTO product_inventory_forecasts (id, product_id, store_id, period_days, avg_daily_sales, available_qty, days_left, expected_date, basis, computed_at, source) VALUES
 ('fc_c1','pc_demo_c1','9001',14,10,140,14,'2026-12-29','available 140 / avg 14d 10.00','2026-12-15T00:15:00Z','manual'),
 ('fc_s1','pc_demo_s1','9001',14,3,58,19.333,'2027-01-03','available 58 / avg 14d 3.00','2026-12-15T00:15:00Z','manual');
INSERT OR REPLACE INTO product_price_observations (id, product_id, store_id, price, currency, price_type, observed_at, business_date, source, created_at) VALUES
 ('po_c1_1213','pc_demo_c1','9001',24.99,'USD','listing','2026-12-13T00:10:00Z','2026-12-13','lingxing:erp_listing','2026-12-13T00:10:00Z'),
 ('po_c1_1215','pc_demo_c1','9001',24.99,'USD','listing','2026-12-15T00:10:00Z','2026-12-15','lingxing:erp_listing','2026-12-15T00:10:00Z');
INSERT OR REPLACE INTO product_calendar_events (id, store_id, product_id, title, event_type, start_date, end_date, status, actual_status, color, notes, data_nature, source, created_by, created_at, updated_at) VALUES
 ('ev_coupon','9001','pc_demo_c1','圣诞优惠券 15%','coupon','2026-12-10','2026-12-26','active','pending','#dc2626','站内优惠券，预算 300 美元','plan','manual','admin','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
 ('ev_newyear','9001','pc_demo_p1','跨年新品推广','new_product','2026-12-28','2027-01-05','pending','pending','#2563eb','跨月跨年活动，父体整体推广','plan','manual','admin','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
 ('ev_clearance','9002','pc_demo_p3','清仓周','clearance','2026-12-14','2026-12-20','active','pending','#6b7280','UK 站清仓','plan','manual','admin','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z');
INSERT OR REPLACE INTO product_price_plans (id, store_id, product_id, start_date, end_date, price, currency, price_type, status, notes, data_nature, source, created_at, updated_at) VALUES
 ('pp_1','9001','pc_demo_c1','2026-12-01','2026-12-10',24.99,'USD','listing','completed','月初常规价','plan','manual','2026-11-25T00:00:00Z','2026-12-11T00:00:00Z'),
 ('pp_2','9001','pc_demo_c1','2026-12-11','2026-12-24',19.99,'USD','listing','active','圣诞促销价','plan','manual','2026-11-25T00:00:00Z','2026-12-11T00:00:00Z'),
 ('pp_3','9001','pc_demo_c1','2026-12-25','2026-12-31',22.99,'USD','listing','pending','节后恢复价','plan','manual','2026-11-25T00:00:00Z','2026-11-25T00:00:00Z');
INSERT OR REPLACE INTO product_operation_logs (id, store_id, product_id, op_at, title, op_type, description, reason, before_state, after_state, follow_up, source, created_at, updated_at) VALUES
 ('log_1','9001','pc_demo_c1','2026-12-11T09:30:00Z','下调售价至 19.99','price','将 listing 售价从 24.99 调整为 19.99','跟进圣诞促销节奏','售价 24.99，转化偏低','售价 19.99，观察 7 天','观察转化率与 Buy Box','manual','2026-12-11T09:35:00Z','2026-12-11T09:35:00Z'),
 ('log_2','9001','pc_demo_s1','2026-12-12T02:00:00Z','开启自动广告','ads','自动广告预算从 5 调到 8 美元','新品期需要更多曝光','日预算 5 美元','日预算 8 美元','观察 ACOS 与曝光','manual','2026-12-12T02:05:00Z','2026-12-12T02:05:00Z');
INSERT OR REPLACE INTO competitors (id, asin, marketplace, country_code, note_name, status, created_at, updated_at) VALUES
 ('cmp_1','B0DEMO0001','US','US','竞品-A 收纳架','active','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
 ('cmp_2','B0DEMO0002','US','US','竞品-B 支架','active','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z');
INSERT OR REPLACE INTO product_competitor_links (id, product_id, store_id, competitor_id, status, note, created_at, updated_at) VALUES
 ('link_1','pc_demo_c1','9001','cmp_1','active','主竞品','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
 ('link_2','pc_demo_s1','9001','cmp_1','active','共享同一竞品','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z'),
 ('link_3','pc_demo_s1','9001','cmp_2','active',NULL,'2026-12-01T00:00:00Z','2026-12-01T00:00:00Z');
INSERT OR REPLACE INTO competitor_price_snapshots (id, competitor_id, price, currency, price_type, observed_at, business_date, source, created_at) VALUES
 ('cp_1_1210','cmp_1',18.99,'USD','buybox','2026-12-10T00:00:00Z','2026-12-10','lingxing:competitive_monitor','2026-12-15T00:00:00Z'),

 ('cp_1_1211','cmp_1',16.99,'USD','buybox','2026-12-11T00:00:00Z','2026-12-11','lingxing:competitive_monitor','2026-12-15T00:00:00Z'),

 ('cp_1_1212','cmp_1',16.99,'USD','buybox','2026-12-12T00:00:00Z','2026-12-12','lingxing:competitive_monitor','2026-12-15T00:00:00Z'),

 ('cp_1_1215','cmp_1',15.99,'USD','buybox','2026-12-15T00:00:00Z','2026-12-15','lingxing:competitive_monitor','2026-12-15T00:00:00Z');

INSERT OR REPLACE INTO competitor_rating_snapshots (id, competitor_id, rating, review_count, observed_at, business_date, source, created_at) VALUES
 ('cr_1_1210','cmp_1',4.3,210,'2026-12-10T00:00:00Z','2026-12-10','lingxing:competitive_monitor','2026-12-15T00:00:00Z'),

 ('cr_1_1212','cmp_1',4.3,214,'2026-12-12T00:00:00Z','2026-12-12','lingxing:competitive_monitor','2026-12-15T00:00:00Z'),

 ('cr_1_1215','cmp_1',4.4,221,'2026-12-15T00:00:00Z','2026-12-15','lingxing:competitive_monitor','2026-12-15T00:00:00Z');

INSERT OR REPLACE INTO competitor_activity_records (id, competitor_id, activity_type, description, discount, first_seen_at, last_seen_at, confirmed_start, confirmed_end, status, source, created_at) VALUES
 ('ca_1','cmp_1','coupon','页面出现 10% 优惠券','10%','2026-12-12T00:00:00Z','2026-12-15T00:00:00Z',NULL,NULL,'observing','manual','2026-12-12T00:00:00Z');
-- 补充库存与售价历史（虚拟数据，用于趋势图展示）
INSERT OR REPLACE INTO product_inventory_snapshots (id, product_id, store_id, available_qty, reserved_qty, inbound_qty, unsellable_qty, sales_7, sales_14, sales_30, avg_7, avg_14, avg_30, rating, reviews, currency, observed_at, business_date, source, created_at) VALUES
 ('inv_c1_1208','pc_demo_c1','9001',212,10,60,2,68,136,290,9.7,9.7,9.7,4.6,124,'USD','2026-12-08T00:10:00Z','2026-12-08','lingxing:erp_listing','2026-12-08T00:10:00Z'),
 ('inv_c1_1209','pc_demo_c1','9001',200,10,60,2,69,138,292,9.9,9.9,9.7,4.6,125,'USD','2026-12-09T00:10:00Z','2026-12-09','lingxing:erp_listing','2026-12-09T00:10:00Z'),
 ('inv_c1_1210','pc_demo_c1','9001',188,11,60,2,69,138,294,9.9,9.9,9.8,4.6,126,'USD','2026-12-10T00:10:00Z','2026-12-10','lingxing:erp_listing','2026-12-10T00:10:00Z'),
 ('inv_c1_1211','pc_demo_c1','9001',176,11,60,2,70,140,296,10,10,9.9,4.6,126,'USD','2026-12-11T00:10:00Z','2026-12-11','lingxing:erp_listing','2026-12-11T00:10:00Z'),
 ('inv_c1_1212','pc_demo_c1','9001',164,12,60,2,70,140,298,10,10,9.9,4.6,127,'USD','2026-12-12T00:10:00Z','2026-12-12','lingxing:erp_listing','2026-12-12T00:10:00Z'),
 ('inv_c1_1213','pc_demo_c1','9001',152,12,60,2,70,140,300,10,10,10,4.6,127,'USD','2026-12-13T00:10:00Z','2026-12-13','lingxing:erp_listing','2026-12-13T00:10:00Z'),
 ('inv_c1_1214','pc_demo_c1','9001',146,12,60,2,70,140,300,10,10,10,4.6,128,'USD','2026-12-14T00:10:00Z','2026-12-14','lingxing:erp_listing','2026-12-14T00:10:00Z');
INSERT OR REPLACE INTO product_price_observations (id, product_id, store_id, price, currency, price_type, observed_at, business_date, source, created_at) VALUES
 ('po_c1_1208','pc_demo_c1','9001',24.99,'USD','listing','2026-12-08T00:10:00Z','2026-12-08','lingxing:erp_listing','2026-12-08T00:10:00Z'),
 ('po_c1_1210','pc_demo_c1','9001',24.99,'USD','listing','2026-12-10T00:10:00Z','2026-12-10','lingxing:erp_listing','2026-12-10T00:10:00Z'),
 ('po_c1_1211','pc_demo_c1','9001',19.99,'USD','listing','2026-12-11T00:10:00Z','2026-12-11','lingxing:erp_listing','2026-12-11T00:10:00Z'),
 ('po_c1_1212','pc_demo_c1','9001',19.99,'USD','listing','2026-12-12T00:10:00Z','2026-12-12','lingxing:erp_listing','2026-12-12T00:10:00Z');
