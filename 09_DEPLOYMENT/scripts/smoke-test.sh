#!/usr/bin/env bash
# AI-1 线上验收脚本
# 用法： BASE_URL=https://ai-1.sorilo-uk.com ADMIN_PASSWORD='***' ./smoke-test.sh
# 说明：密码只通过环境变量传入，脚本不会打印密码，也不会写入任何文件。
# 注意：限流测试会锁定当前出口 IP 15 分钟，因此放在最后执行。

set -uo pipefail

BASE="${BASE_URL:-https://ai-1.sorilo-uk.com}"
JAR="$(mktemp)"
PASS_COUNT=0
FAIL_COUNT=0

pass() { echo "  [PASS] $1"; PASS_COUNT=$((PASS_COUNT+1)); }
fail() { echo "  [FAIL] $1"; FAIL_COUNT=$((FAIL_COUNT+1)); }

req() { # method path [body] [extra-header]
  local method="$1" path="$2" body="${3:-}" extra="${4:-}"
  if [ -n "$body" ]; then
    curl -s -o /tmp/ai1_body.txt -D /tmp/ai1_head.txt -w "%{http_code}" -X "$method" \
      -H "content-type: application/json" ${extra:+-H "$extra"} \
      --data "$body" -b "$JAR" -c "$JAR" "$BASE$path"
  else
    curl -s -o /tmp/ai1_body.txt -D /tmp/ai1_head.txt -w "%{http_code}" -X "$method" \
      ${extra:+-H "$extra"} -b "$JAR" -c "$JAR" "$BASE$path"
  fi
}

echo "== 1. 站点访问与 HTTPS =="
code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/")
if [ "$code" = "302" ] || [ "$code" = "200" ]; then pass "根路径可访问 (HTTP $code)"; else fail "根路径异常 (HTTP $code)"; fi

tls=$(curl -s -o /dev/null -w "%{http_code}" "https://ai-1.sorilo-uk.com/api/health")
if [ "$tls" = "200" ]; then pass "HTTPS 健康检查 200"; else fail "HTTPS 健康检查 $tls"; fi

echo "== 2. 未登录访问控制 =="
code=$(req GET /api/overview)
if [ "$code" = "401" ]; then pass "未登录访问 /api/overview 返回 401"; else fail "未登录访问 /api/overview 返回 $code"; fi

code=$(req GET /api/integrations)
if [ "$code" = "401" ]; then pass "未登录访问 /api/integrations 返回 401"; else fail "未登录访问接口返回 $code"; fi

echo "== 3. 错误密码 =="
code=$(req POST /api/auth/login '{"password":"definitely-wrong-password"}')
if [ "$code" = "401" ]; then pass "错误密码被拒绝 (401)"; else fail "错误密码返回 $code"; fi

echo "== 4. 正确密码登录 =="
code=$(req POST /api/auth/login "{\"password\":\"$ADMIN_PASSWORD\"}")
if [ "$code" = "200" ]; then pass "正确密码登录成功 (200)"; else fail "正确密码登录返回 $code"; fi

if grep -qi "set-cookie: ai1_sid=" /tmp/ai1_head.txt; then
  cookie_line=$(grep -i "set-cookie: ai1_sid=" /tmp/ai1_head.txt | head -1)
  okflags=1
  echo "$cookie_line" | grep -qi "HttpOnly" || okflags=0
  echo "$cookie_line" | grep -qi "Secure" || okflags=0
  echo "$cookie_line" | grep -qi "SameSite=Lax" || okflags=0
  if [ "$okflags" = "1" ]; then pass "会话 Cookie 具备 HttpOnly / Secure / SameSite"; else fail "Cookie 安全属性缺失"; fi
else
  fail "未返回会话 Cookie"
fi

echo "== 5. 登录后接口 =="
code=$(req GET /api/session)
CSRF=""
if [ "$code" = "200" ]; then
  pass "/api/session 200"
  CSRF=$(python3 -c "import json;print(json.load(open('/tmp/ai1_body.txt')).get('csrf_token',''))" 2>/dev/null)
else
  fail "/api/session 返回 $code"
fi

code=$(req GET /api/overview)
if [ "$code" = "200" ]; then pass "/api/overview 200"; else fail "/api/overview 返回 $code"; fi

code=$(req GET /api/integrations)
if [ "$code" = "200" ]; then pass "/api/integrations 200"; else fail "/api/integrations 返回 $code"; fi

echo "== 6. CSRF 防护 =="
code=$(req PATCH /api/integrations/github '{"description":"csrf-test"}')
if [ "$code" = "403" ]; then pass "缺少 CSRF 头的写操作被拒绝 (403)"; else fail "缺少 CSRF 头的写操作返回 $code"; fi

echo "== 7. 凭证不回传明文 =="
if grep -qE "(ciphertext|nonce)" /tmp/ai1_body.txt; then
  fail "接口响应包含 ciphertext/nonce 字段"
else
  pass "接口响应不含密文字段"
fi

echo "== 8. 退出登录与会话失效 =="
code=$(req POST /api/auth/logout '' "x-csrf-token: $CSRF")
if [ "$code" = "200" ]; then pass "退出登录 200"; else fail "退出登录返回 $code"; fi

code=$(req GET /api/session)
if [ "$code" = "401" ]; then pass "退出后原会话不可用 (401)"; else fail "退出后会话仍有效 ($code)"; fi

echo "== 9. 登录限流（会锁定当前 IP 15 分钟）=="
locked=0
for i in 1 2 3 4 5 6 7; do
  code=$(req POST /api/auth/login '{"password":"wrong-again-000"}')
  if [ "$code" = "429" ]; then locked=1; break; fi
done
if [ "$locked" = "1" ]; then pass "连续失败触发限流 (429)"; else fail "未触发限流"; fi

rm -f "$JAR"
echo
echo "== 结果：通过 $PASS_COUNT 项，失败 $FAIL_COUNT 项 =="
[ "$FAIL_COUNT" -eq 0 ]