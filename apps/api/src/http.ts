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
