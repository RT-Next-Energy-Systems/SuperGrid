import { defineConfig } from "vitest/config";

// `npm test` 只跑單元測試；`npm run test:integration` 跑需要資料庫的整合測試（--mode integration），
// 使用獨立的 supergrid_test 資料庫，不碰開發資料。
export default defineConfig(({ mode }) => {
  const integration = mode === "integration";
  return {
    test: {
      include: [integration ? "src/**/*.integration.test.ts" : "src/**/*.test.ts"],
      exclude: integration ? [] : ["src/**/*.integration.test.ts"],
      fileParallelism: !integration,
      globalSetup: integration ? ["src/test/global-setup.ts"] : [],
    },
  };
});
