import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit 不會讀取專案根目錄的 .env；已設定的環境變數優先。
if (existsSync("../../.env")) process.loadEnvFile("../../.env");

export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/db/schema.ts", "./src/db/schema-integrations.ts", "./src/db/schema-kb.ts", "./src/db/schema-invitations.ts", "./src/db/schema-ai.ts", "./src/db/schema-overview.ts", "./src/db/schema-external.ts", "./src/db/schema-notes.ts"],
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
