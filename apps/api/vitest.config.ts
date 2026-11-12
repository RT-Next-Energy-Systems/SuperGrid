import { defineConfig } from "vitest/config";

// `npm test` 只跑單元測試；`npm run test:integration` 跑需要資料庫的整合測試（--mode integration）。
export default defineConfig(({ mode }) => {
  const integration = mode === "integration";
  return {
    test: {
      include: [integration ? "src/**/*.integration.test.ts" : "src/**/*.test.ts"],
      exclude: integration ? [] : ["src/**/*.integration.test.ts"],
      fileParallelism: !integration,
    },
  };
});
