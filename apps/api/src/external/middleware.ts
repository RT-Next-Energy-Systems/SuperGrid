// 外部整合 API 中介層：認證、scope 檢查、限流、Idempotency-Key 與版本標頭（ADR 0051）。
import { createHash, randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Db } from "../db/client.js";
import { externalIdempotency, type ExternalScope } from "../db/schema-external.js";
import {
  authenticateServiceToken,
  type AuthenticatedExternalClient,
  createExternalRateLimiter,
  touchServiceToken,
} from "./tokens.js";

export type ExternalEnv = {
  Variables: {
    external: AuthenticatedExternalClient;
    requestId: string;
  };
};

export function extError(
  c: Context,
  status: ContentfulStatusCode,
  error: string,
  message: string,
  details?: Record<string, unknown>,
) {
  const requestId = (c.get("requestId") as string | undefined) ?? randomUUID();
  return c.json({ error, message, requestId, ...(details ? { details } : {}) }, status);
}

const DEFAULT_LIMITER = createExternalRateLimiter();
const TOUCH_INTERVAL_MS = 60_000;

export const shouldTouch = (lastUsedAt: Date | null, now = Date.now()) => !lastUsedAt || now - lastUsedAt.getTime() >= TOUCH_INTERVAL_MS;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;
const MAX_IDEMPOTENCY_KEY_LEN = 128;

export function requireExternalClient(
  db: Db,
  apiVersion: string,
  limiter = DEFAULT_LIMITER,
): MiddlewareHandler<ExternalEnv> {
  return async (c, next) => {
    const requestId = c.req.header("x-request-id")?.trim() || randomUUID();
    c.set("requestId", requestId);
    c.header("X-API-Version", apiVersion);
    c.header("X-Request-Id", requestId);

    const auth = await authenticateServiceToken(db, c.req.header("authorization"));
    if (!auth) {
      return extError(c, 401, "unauthorized", "Missing, invalid, expired, or revoked service token.");
    }
    const retryAfter = limiter.check(auth.client.id);
    if (retryAfter !== null) {
      c.header("Retry-After", String(retryAfter));
      return extError(c, 429, "rate_limited", "External client rate limit exceeded.", { retryAfter });
    }
    c.set("external", auth);
    // 非同步更新 lastUsedAt，不阻塞請求；一分鐘內只寫一次（KiVo 會輪詢，避免 Pi 的 SD 卡每個請求都寫一次）。
    if (shouldTouch(auth.token.lastUsedAt)) void touchServiceToken(db, auth.token.id).catch(() => {});
    await next();
  };
}

export function requireScope(scope: ExternalScope): MiddlewareHandler<ExternalEnv> {
  return async (c, next) => {
    const ext = c.get("external");
    if (!ext.effectiveScopes.has(scope)) {
      return extError(c, 403, "forbidden", `Missing required scope: ${scope}`);
    }
    await next();
  };
}

const hashRequest = (method: string, path: string, rawBody: string) =>
  createHash("sha256").update(`${method}\n${path}\n${rawBody}`).digest("hex");

/**
 * 冪等中介層（Idempotency-Key）：
 * - 未帶標頭：直接執行。
 * - 帶標頭：先讀 raw body（存進 c.req 或透過 clone），比對快取；相同摘要回傳快取回應，不同摘要回傳 409 idempotency_conflict。
 */
export function withIdempotency(db: Db): MiddlewareHandler<ExternalEnv> {
  return async (c, next) => {
    const key = c.req.header("idempotency-key")?.trim();
    if (!key) {
      await next();
      return;
    }
    if (key.length > MAX_IDEMPOTENCY_KEY_LEN) {
      return extError(c, 400, "invalid_input", "Idempotency-Key must be at most 128 characters.");
    }
    const ext = c.get("external");
    const rawBody = await c.req.raw.clone().text();
    const reqHash = hashRequest(c.req.method, c.req.path, rawBody);

    const [existing] = await db
      .select()
      .from(externalIdempotency)
      .where(and(eq(externalIdempotency.clientId, ext.client.id), eq(externalIdempotency.idempotencyKey, key)));

    if (existing && existing.expiresAt.getTime() > Date.now()) {
      if (existing.requestHash !== reqHash) {
        return extError(c, 409, "idempotency_conflict", "Idempotency-Key was reused with a different request.");
      }
      c.header("Idempotency-Replayed", "true");
      return c.json(existing.responseBody, existing.statusCode as ContentfulStatusCode);
    }

    await next();

    const status = c.res.status;
    if (status >= 200 && status < 500) {
      const cloned = c.res.clone();
      const body = (await cloned.json().catch(() => null)) as Record<string, unknown> | null;
      if (body !== null) {
        const expiresAt = new Date(Date.now() + IDEMPOTENCY_TTL_MS);
        await db
          .insert(externalIdempotency)
          .values({
            clientId: ext.client.id,
            idempotencyKey: key,
            method: c.req.method,
            path: c.req.path,
            requestHash: reqHash,
            statusCode: status,
            responseBody: body,
            expiresAt,
          })
          .onConflictDoUpdate({
            target: [externalIdempotency.clientId, externalIdempotency.idempotencyKey],
            set: {
              method: c.req.method,
              path: c.req.path,
              requestHash: reqHash,
              statusCode: status,
              responseBody: body,
              expiresAt,
            },
          });
      }
      c.header("Idempotency-Replayed", "false");
    }
  };
}

/** 清理已過期的外部 API 冪等紀錄（由 worker 定期呼叫，避免資料表無限膨脹）。 */
export async function purgeExpiredIdempotency(db: Db, now = new Date()): Promise<number> {
  const deleted = await db
    .delete(externalIdempotency)
    .where(lt(externalIdempotency.expiresAt, now))
    .returning({ key: externalIdempotency.idempotencyKey });
  return deleted.length;
}
