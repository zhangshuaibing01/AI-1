#!/usr/bin/env bash
# AI-1 生产部署脚本
# 使用前必须已在环境中设置：
#   CLOUDFLARE_API_KEY / CLOUDFLARE_EMAIL（或 CLOUDFLARE_API_TOKEN）
# 脚本不会读取或打印任何 Secret 明文。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

echo "== 1/5 校验配置 =="
if ! grep -q '"database_id": "[0-9a-f-]\{36\}"' wrangler.jsonc; then
  echo "wrangler.jsonc 中的 database_id 尚未填写真实值" >&2
  exit 1
fi

echo "== 2/5 类型检查与测试 =="
npm run typecheck
npm test

echo "== 3/5 执行远程数据库迁移 =="
npx wrangler d1 migrations apply ai-1-db --remote

echo "== 4/5 部署 Worker =="
npx wrangler deploy

echo "== 5/5 健康检查 =="
for i in $(seq 1 10); do
  code=$(curl -s -o /dev/null -w "%{http_code}" https://ai-1.sorilo-uk.com/api/health || true)
  if [ "$code" = "200" ]; then
    echo "健康检查通过 (HTTP 200)"
    exit 0
  fi
  echo "等待服务就绪... ($i/10, 当前 $code)"
  sleep 6
done

echo "健康检查失败，请查看 wrangler tail 日志" >&2
exit 1