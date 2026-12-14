# core — 适配器核心

- `runCheck(adapter, ctx)`：执行检测，返回 `{ok, status, httpStatus, latencyMs, code, message}`。
- `computeStatus()`：由「启用 / 适配器 / 是否有生效凭证 / 最近检测结果」推导展示状态。
- 白名单与 URL 校验位于 `../../src/security.ts`。
- 状态枚举：unconfigured / pending_verify / unadapted / checking / connected / error / credential_invalid / disabled。
