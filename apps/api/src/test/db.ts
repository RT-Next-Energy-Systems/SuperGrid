// 整合測試用的獨立資料庫（supergrid_test），不碰開發資料。
import { existsSync } from "node:fs";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { createDb } from "../db/client.js";

export const TEST_DATABASE = "supergrid_test";

export function testDatabaseUrl(): string {
  if (!process.env.DATABASE_URL && existsSync("../../.env")) process.loadEnvFile("../../.env");
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is required for integration tests");
  const url = new URL(base);
  url.pathname = `/${TEST_DATABASE}`;
  return url.toString();
}

/** globalSetup：建立測試資料庫（若不存在）並套用全部遷移。 */
export async function setupTestDatabase() {
  const adminUrl = new URL(testDatabaseUrl());
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const exists = await admin.query("select 1 from pg_database where datname = $1", [TEST_DATABASE]);
  if (exists.rowCount === 0) await admin.query(`create database ${TEST_DATABASE}`);
  await admin.end();

  const { db, pool } = createDb(testDatabaseUrl());
  await migrate(db, { migrationsFolder: "./drizzle" });
  await pool.end();
}

export function createTestDb() {
  return createDb(testDatabaseUrl());
}

/** 清空所有資料表（保留結構）。 */
export async function resetDatabase(db: ReturnType<typeof createDb>["db"]) {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const names = rows.map((r) => `"${r.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`truncate table ${names} restart identity cascade`));
}
