import { defineConfig } from "vitest/config";

// 真实端点联调配置：仅在云端沙箱或本地手动执行 `npm run test:live` 时使用。
export default defineConfig({
  test: {
    include: ["tests/live/**/*.test.ts"],
    testTimeout: 60000,
    hookTimeout: 60000
  }
});
