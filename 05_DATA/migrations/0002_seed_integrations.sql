-- AI-1 初始对接模块登记（V2.0）
-- 领先 MCP / SIF / AI 模型：尚未取得接口规范 → adapter=unsupported，状态「待适配」。
-- GitHub / Cloudflare：具备官方接口规范，可实现真实身份校验。
-- 自定义：仅通用连通性检测，不代表业务对接成功。

INSERT INTO integrations
  (id, key, name, description, category, base_url, auth_type, adapter, enabled, status, sort_order, created_at, updated_at)
VALUES
  ('int-leading-mcp', 'leading-mcp', '领先 MCP', '领星相关 MCP 服务，等待官方接口规范（地址、传输方式、工具清单）', 'erp', NULL, 'bearer', 'unsupported', 1, 'unadapted', 10, datetime('now'), datetime('now')),
  ('int-sif', 'sif', 'SIF', 'SIF 数据服务，等待官方接口规范（协议、地址、认证方式）', 'data', NULL, 'bearer', 'unsupported', 1, 'unadapted', 20, datetime('now'), datetime('now')),
  ('int-ai-models', 'ai-models', 'AI 模型', '大模型供应商接入位，等待确定供应商与接口规范', 'ai', NULL, 'bearer', 'unsupported', 1, 'unadapted', 30, datetime('now'), datetime('now')),
  ('int-github', 'github', 'GitHub', 'GitHub REST API，用于仓库、提交与 Actions 管理', 'devops', 'https://api.github.com', 'bearer', 'github', 1, 'unconfigured', 40, datetime('now'), datetime('now')),
  ('int-cloudflare', 'cloudflare', 'Cloudflare', 'Cloudflare API，用于 Workers / D1 / DNS 资源管理', 'infra', 'https://api.cloudflare.com', 'bearer', 'cloudflare', 1, 'unconfigured', 50, datetime('now'), datetime('now')),
  ('int-custom', 'custom', '自定义软件', '预留扩展位，仅提供通用 HTTPS 连通性检测', 'custom', NULL, 'bearer', 'generic', 1, 'unconfigured', 90, datetime('now'), datetime('now'))
ON CONFLICT(key) DO NOTHING;