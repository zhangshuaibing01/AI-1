import { defineConfig } from "vitest/config";

// 默认排除 tests/live：该目录会访问真实第三方端点（领星 MCP），
// 只在人工触发时用 `npm run test:live` 运行，避免 CI 受外网与限流影响。
export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "tests/live/**"]
  }
});
