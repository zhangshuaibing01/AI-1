-- P04-001 补充：标记合成父分组节点
-- 上游 erp_listing 不返回独立父体记录，父节点仅用于按 parent_asin 分组。
ALTER TABLE product_catalog ADD COLUMN is_synthetic INTEGER NOT NULL DEFAULT 0;
UPDATE product_catalog SET is_synthetic = 1 WHERE node_type = 'parent';
