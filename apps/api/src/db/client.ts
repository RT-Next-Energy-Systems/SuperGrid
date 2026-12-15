import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as core from "./schema.js";
import * as integrations from "./schema-integrations.js";
import * as invitations from "./schema-invitations.js";
import * as kb from "./schema-kb.js";
import * as ai from "./schema-ai.js";
import * as overview from "./schema-overview.js";
import * as external from "./schema-external.js";
import * as notes from "./schema-notes.js";

const schema = { ...core, ...integrations, ...kb, ...invitations, ...ai, ...overview, ...external, ...notes };

export function createDb(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000, allowExitOnIdle: true });
  return { db: drizzle(pool, { schema }), pool };
}

export type Db = ReturnType<typeof createDb>["db"];
