// route 共用的輸入驗證與結果回應。
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";

export type Failure = { error: string; [key: string]: unknown };
export type Result<T> = { ok: true; value: T } | ({ ok: false } & Failure);

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(error: string, extra: Record<string, unknown> = {}): Result<T> => ({
  ok: false,
  error,
  ...extra,
});

const STATUS: Record<string, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  level: 403,
  permission_not_held: 403,
  tab_forbidden: 403,
  invalid_input: 400,
  conflict: 409,
  system_role: 409,
  last_admin: 409,
  self: 409,
  name_taken: 409,
  not_member: 409,
  repo_taken: 409,
  special_project_locked: 403,
  not_standard_project: 409,
  not_special_project: 409,
  special_project_unsupported: 400,
  special_project_repo: 409,
  github_unavailable: 502,
  github_error: 502,
};

export function respond<T>(c: Context, result: Result<T>, okStatus: ContentfulStatusCode = 200) {
  if (result.ok) return c.json((result.value ?? { ok: true }) as object, okStatus);
  const { ok: _ok, ...failure } = result;
  return c.json(failure, STATUS[failure.error] ?? 400);
}

export async function parseBody<T>(c: Context, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  return parsed.success ? parsed.data : null;
}

export function parseQuery<T>(c: Context, schema: z.ZodType<T>): T | null {
  const parsed = schema.safeParse(c.req.query());
  return parsed.success ? parsed.data : null;
}

export const uuidParam = z.uuid();
export const isoDate = z.iso.date();

/** 客戶端 IP：Cloudflare Tunnel 的 CF-Connecting-IP、反向代理的 X-Forwarded-For 第一個位址、最後才用連線位址。 */
export function clientIp(headers: Headers, remote?: string | null): string | null {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const ip = remote?.trim();
  if (!ip) return null;
  // IPv4-mapped IPv6（::ffff:172.18.0.1）還原成 IPv4。
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/** PostgreSQL 唯一索引衝突（23505）；drizzle 會把原始錯誤包在 cause 裡。 */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}
