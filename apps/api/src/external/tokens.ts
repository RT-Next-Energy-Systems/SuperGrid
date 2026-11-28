// 外部系統 Service Token（ADR 0051）：產生、雜湊、驗證、權限範圍與單機限流。
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { externalClients, externalTokens, type ExternalScope } from "../db/schema-external.js";

export const SVC_TOKEN_PREFIX = "sg_svc_";
export const DEFAULT_SVC_RATE_LIMIT = 120;
export const MAX_RATE_LIMIT_CLIENTS = 512;

export const hashServiceToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function generateServiceToken() {
  const token = SVC_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return {
    token,
    hash: hashServiceToken(token),
    prefix: token.slice(0, SVC_TOKEN_PREFIX.length + 6),
  };
}

export type ExternalClientRow = typeof externalClients.$inferSelect;
export type ExternalTokenRow = typeof externalTokens.$inferSelect;

export function serviceTokenStatus(
  row: Pick<ExternalTokenRow, "revokedAt" | "expiresAt">,
  now = new Date(),
): "active" | "revoked" | "expired" {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}

export interface AuthenticatedExternalClient {
  client: ExternalClientRow;
  token: ExternalTokenRow;
  effectiveScopes: Set<ExternalScope>;
}

/**
 * 驗證 `Authorization: Bearer sg_svc_...`：
 * client 須為 active、token 未撤銷且未過期；有效 scope 為 client.scopes 與 token.scopes 的聯集交集（若 token.scopes 非空則取交集，否則繼承 client.scopes）。
 */
export async function authenticateServiceToken(
  db: Db,
  header: string | undefined,
  now = new Date(),
): Promise<AuthenticatedExternalClient | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  if (!match || !match[1]!.startsWith(SVC_TOKEN_PREFIX)) return null;
  const [row] = await db
    .select({ token: externalTokens, client: externalClients })
    .from(externalTokens)
    .innerJoin(externalClients, eq(externalClients.id, externalTokens.clientId))
    .where(eq(externalTokens.tokenHash, hashServiceToken(match[1]!)));
  if (!row) return null;
  if (row.client.status !== "active") return null;
  if (serviceTokenStatus(row.token, now) !== "active") return null;

  const clientScopes = new Set(row.client.scopes as ExternalScope[]);
  const tokenScopes = row.token.scopes as ExternalScope[];
  const effectiveScopes =
    tokenScopes.length > 0
      ? new Set(tokenScopes.filter((s) => clientScopes.has(s)))
      : clientScopes;

  return { client: row.client, token: row.token, effectiveScopes };
}

export async function touchServiceToken(db: Db, tokenId: string) {
  await db.update(externalTokens).set({ lastUsedAt: new Date() }).where(eq(externalTokens.id, tokenId));
}

export function clientCanAccessProject(client: Pick<ExternalClientRow, "projectIds">, projectId: string): boolean {
  if (!client.projectIds) return true;
  const target = projectId.toLowerCase();
  return client.projectIds.some((id) => id.toLowerCase() === target);
}

/** 每個外部 client 每分鐘的請求上限（單機記憶體滑動視窗，上限限制 Map 大小以兼顧 Pi 5 4GB）。 */
export function createExternalRateLimiter(limit = DEFAULT_SVC_RATE_LIMIT, windowMs = 60_000, now = () => Date.now()) {
  const hits = new Map<string, number[]>();
  return {
    check(clientId: string): number | null {
      const t = now();
      const cutoff = t - windowMs;
      const list = (hits.get(clientId) ?? []).filter((x) => x > cutoff);
      if (list.length >= limit) {
        hits.set(clientId, list);
        const oldest = list[0]!;
        return Math.max(1, Math.ceil((oldest + windowMs - t) / 1000));
      }
      list.push(t);
      if (!hits.has(clientId) && hits.size >= MAX_RATE_LIMIT_CLIENTS) {
        const firstKey = hits.keys().next().value;
        if (firstKey !== undefined) hits.delete(firstKey);
      }
      hits.set(clientId, list);
      return null;
    },
  };
}
