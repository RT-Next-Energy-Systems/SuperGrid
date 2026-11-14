// GitHub App 的憑證（SYS-4、ADR 0022）：管理員在「外部整合」填寫，加密存在 system_settings 的 github.app；
// .env 是後備。每次動作前重新讀取（10 秒快取），所以設定後 API 與 worker 都不必重啟。
import { eq } from "drizzle-orm";
import type { Config } from "../config.js";
import { createCipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { systemSettings } from "../db/schema.js";

export const GITHUB_FIELDS = ["appId", "privateKey", "webhookSecret", "clientId", "clientSecret", "slug"] as const;
export type GithubField = (typeof GITHUB_FIELDS)[number];
export type GithubAppSettings = Partial<Record<GithubField, string>>;

const KEY = "github.app";
const TTL_MS = 10_000;

const ENV_NAMES: Record<GithubField, keyof Config> = {
  appId: "GITHUB_APP_ID",
  privateKey: "GITHUB_APP_PRIVATE_KEY",
  webhookSecret: "GITHUB_WEBHOOK_SECRET",
  clientId: "GITHUB_APP_CLIENT_ID",
  clientSecret: "GITHUB_APP_CLIENT_SECRET",
  slug: "GITHUB_APP_SLUG",
};

export function createGithubSettings(db: Db, config: Pick<Config, "BETTER_AUTH_SECRET"> & Partial<Config>) {
  const cipher = createCipher(config.BETTER_AUTH_SECRET);
  let cache: { at: number; stored: GithubAppSettings } | null = null;

  async function stored(): Promise<GithubAppSettings> {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.stored;
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, KEY));
    let value: GithubAppSettings = {};
    const v = (row?.value as { v?: string } | undefined)?.v;
    if (v) {
      try {
        value = cipher.decrypt<GithubAppSettings>(Buffer.from(v, "base64"));
      } catch {
        value = {};
      }
    }
    cache = { at: Date.now(), stored: value };
    return value;
  }

  return {
    /** 資料庫的值優先，.env 後備。 */
    async resolve(): Promise<GithubAppSettings> {
      const db = await stored();
      const out: GithubAppSettings = {};
      for (const f of GITHUB_FIELDS) {
        const env = config[ENV_NAMES[f]] as string | undefined;
        const value = db[f] || env;
        if (value) out[f] = value;
      }
      return out;
    },
    /** 各憑證的狀態；永遠不回傳內容（slug 與 App ID 不是機密，一併回傳方便辨認）。 */
    async status() {
      const dbValues = await stored();
      return GITHUB_FIELDS.map((f) => {
        const env = config[ENV_NAMES[f]] as string | undefined;
        const source = dbValues[f] ? ("database" as const) : env ? ("env" as const) : null;
        return { field: f, configured: source !== null, source, value: f === "appId" || f === "slug" || f === "clientId" ? (dbValues[f] || env || null) : null };
      });
    },
    /** 只更新有傳入的欄位；空字串表示清除該欄位（回到 .env 的值）。 */
    async save(patch: GithubAppSettings) {
      const next = { ...(await stored()) };
      for (const f of GITHUB_FIELDS) {
        const v = patch[f];
        if (v === undefined) continue;
        if (v === "") delete next[f];
        else next[f] = f === "privateKey" ? v.replace(/\n/g, "\n") : v;
      }
      const value = { v: cipher.encrypt(next).toString("base64") };
      await db
        .insert(systemSettings)
        .values({ key: KEY, value })
        .onConflictDoUpdate({ target: systemSettings.key, set: { value } });
      cache = null;
    },
    async clear() {
      await db.delete(systemSettings).where(eq(systemSettings.key, KEY));
      cache = null;
    },
    invalidate() {
      cache = null;
    },
  };
}

export type GithubSettingsStore = ReturnType<typeof createGithubSettings>;
