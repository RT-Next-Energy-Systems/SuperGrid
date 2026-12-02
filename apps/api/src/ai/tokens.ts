// AI token（AI-2、AI-3、AI-8）：建立、驗證、限流。token 只在建立時回傳一次，資料庫只存 SHA-256 雜湊。
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import { aiTokens } from "../db/schema-ai.js";
import { projects, systemSettings, users } from "../db/schema.js";
import type { AiScope } from "./principal.js";

export const TOKEN_PREFIX = "sgai_";
export const DEFAULT_EXPIRES_DAYS = 30;
export const MAX_EXPIRES_DAYS = 365;
export const RATE_LIMIT_PER_MINUTE = 60;
export const DEFAULT_BULK_THRESHOLD = 10;
export const APPROVAL_TTL_MS = 24 * 60 * 60_000;

export const hashAiToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function generateToken() {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashAiToken(token), prefix: token.slice(0, TOKEN_PREFIX.length + 6) };
}

export type TokenRow = typeof aiTokens.$inferSelect;

export function tokenStatus(row: Pick<TokenRow, "revokedAt" | "expiresAt">, now = new Date()): "active" | "revoked" | "expired" {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export function scopeOf(row: TokenRow): AiScope {
  return { tokenId: row.id, tokenName: row.name, mode: row.mode, projectIds: row.projectIds.map((p) => p.toLowerCase()), kb: row.kb };
}

/**
 * AI 實際可用的範圍：token 勾選的專案扣掉已封存的（#55，死設定：AI 不得存取或編輯已封存的專案）。
 * 每次請求重新查，專案被封存後立即生效，不論 token 怎麼設定。
 */
export async function liveScopeOf(db: Db, row: TokenRow): Promise<AiScope> {
  const scope = scopeOf(row);
  if (scope.projectIds.length === 0) return scope;
  const archived = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(inArray(projects.id, [...scope.projectIds]), isNotNull(projects.archivedAt)));
  if (archived.length === 0) return scope;
  const drop = new Set(archived.map((r) => r.id.toLowerCase()));
  return { ...scope, projectIds: scope.projectIds.filter((id) => !drop.has(id)) };
}

/**
 * 驗證 Bearer token：未撤銷、未過期、成員仍啟用（AI-2：成員停用時 token 立即失效）。
 * 每次都查資料庫，撤銷與停用即時生效。
 */
export async function authenticateToken(db: Db, header: string | undefined): Promise<{ token: TokenRow; user: CurrentUser } | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  if (!match || !match[1]!.startsWith(TOKEN_PREFIX)) return null;
  const [row] = await db
    .select({ token: aiTokens, user: { id: users.id, name: users.name, email: users.email, image: users.image, isActive: users.isActive } })
    .from(aiTokens)
    .innerJoin(users, eq(users.id, aiTokens.userId))
    .where(eq(aiTokens.tokenHash, hashAiToken(match[1]!)));
  if (!row || !row.user.isActive || tokenStatus(row.token) !== "active") return null;
  return { token: row.token, user: row.user };
}

export async function touchToken(db: Db, tokenId: string) {
  await db.update(aiTokens).set({ lastUsedAt: new Date() }).where(eq(aiTokens.id, tokenId));
}

/** 每個 token 每分鐘的請求上限（AI-8）。單機單行程（NFR-6），記憶體內的滑動視窗即可。 */
export function createRateLimiter(limit = RATE_LIMIT_PER_MINUTE, windowMs = 60_000, now = () => Date.now()) {
  const hits = new Map<string, number[]>();
  return {
    /** 回傳 null 表示放行；否則是建議等待的秒數。 */
    take(key: string): number | null {
      const t = now();
      const list = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (list.length >= limit) {
        hits.set(key, list);
        return Math.max(1, Math.ceil((windowMs - (t - list[0]!)) / 1000));
      }
      list.push(t);
      hits.set(key, list);
      if (hits.size > 10_000) hits.clear();
      return null;
    },
  };
}

/** 一次影響超過 N 筆視為 L3（AI-8）；系統設定 ai.bulk_threshold 可調整。 */
export async function bulkThreshold(db: Db) {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "ai.bulk_threshold"));
  const n = Number(row?.value);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_BULK_THRESHOLD;
}
