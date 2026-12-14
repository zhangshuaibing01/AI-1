# cloudflare — Cloudflare

**适配器已实现。**

- 检测方式：`GET https://api.cloudflare.com/client/v4/user/tokens/verify`。
- 判定：`success=true` → 已连接；401/403 → 凭证失效。
- 权限建议：仅授予 DNS / Workers 只读或必要范围，禁止使用 Global API Key 作为应用运行凭证。
