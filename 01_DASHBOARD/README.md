# 01_DASHBOARD — 管理后台

实际代码位置：

- 后端与路由：`../src/`（`index.ts` 入口、`api.ts` 接口、`auth.ts` 认证、`setup.ts` 初始化、`integrations.ts` 适配器、`crypto.ts` 加密、`security.ts` SSRF 与脱敏）。
- 前端：`../public/`（`login.html` / `index.html` / `setup.html` / `app.js` / `styles.css`）。
- 认证与会话逻辑见 `../src/auth.ts`。

本目录用于存放后台相关的设计说明与后续拆分产物。

- `frontend/` — 前端页面与交互说明
- `backend/` — 接口与数据访问说明
- `auth/` — 认证流程与安全约束
- `assets/` — 静态资源与图标
