// 角色與成員管理的 API（AUTH-2、AUTH-6）。授權規則在 service.ts。
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { respond as respondHttp } from "../http.js";
import { PERMISSION_KEYS, PERMISSIONS } from "./keys.js";
import { createField, createFieldInput, deleteField, fieldValueInput, listFields, listFieldValues, setFieldValue, updateField, updateFieldInput } from "./member-fields.js";
import { builtinColumnsFor, canEditMemberValues, canManageMemberFields } from "./member-policy.js";
import {
  type Actor,
  createRole,
  createRoleInput,
  deleteRole,
  listMembers,
  listRoles,
  type Result,
  setMemberActive,
  setMemberRoles,
  updateRole,
  updateRoleInput,
} from "./service.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  not_found: 404,
  level: 403,
  permission_not_held: 403,
  system_role: 409,
  last_admin: 409,
  self: 409,
  name_taken: 409,
  forbidden: 403,
  invalid_input: 400,
  limit_reached: 409,
  parent_cycle: 409,
  parent_not_found: 400,
};

const uuid = z.uuid();
const memberRolesInput = z.object({ roleIds: z.array(z.uuid()).max(50) });
const memberInput = z.object({ isActive: z.boolean() });

export function permissionRoutes(db: Db) {
  const app = new Hono<AuthEnv>();

  const actor = (c: { get: (k: "user" | "access") => unknown }): Actor => ({
    id: (c.get("user") as { id: string }).id,
    access: c.get("access") as Actor["access"],
  });

  function respond<T>(c: { json: (body: unknown, status?: ContentfulStatusCode) => Response }, result: Result<T>, okStatus: ContentfulStatusCode = 200) {
    if (result.ok) return c.json(result.value ?? { ok: true }, okStatus);
    const { ok: _ok, ...failure } = result;
    return c.json(failure, STATUS[failure.error] ?? 400);
  }

  async function body<T>(req: { json: () => Promise<unknown> }, schema: z.ZodType<T>) {
    const parsed = schema.safeParse(await req.json().catch(() => undefined));
    return parsed.success ? parsed.data : null;
  }

  const manageRoles = requirePermission("system.roles.manage");

  app.get("/roles", manageRoles, async (c) => {
    return c.json({
      roles: await listRoles(db),
      permissionKeys: PERMISSION_KEYS.map((key) => ({ key, requirement: PERMISSIONS[key].requirement })),
    });
  });

  app.post("/roles", manageRoles, async (c) => {
    const input = await body(c.req, createRoleInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createRole(db, actor(c), input), 201);
  });

  app.patch("/roles/:id", manageRoles, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    const input = await body(c.req, updateRoleInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateRole(db, actor(c), id.data, input));
  });

  app.delete("/roles/:id", manageRoles, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteRole(db, actor(c), id.data));
  });

  const viewMembers = requirePermission("system.roles.manage", "system.members.manage");

  // 成員表（AUTH-9，#101）：內建欄位＋自訂欄位；每一列能不能改由 member-policy.ts 算好給介面。
  app.get("/members", viewMembers, async (c) => {
    const me = actor(c);
    const [members, fields, values] = await Promise.all([listMembers(db), listFields(db), listFieldValues(db)]);
    return c.json({
      members: members.map((m) => ({ ...m, fields: values[m.id] ?? {}, canEditFields: canEditMemberValues(me, m) })),
      fields,
      columns: builtinColumnsFor(me.access),
      canManageFields: canManageMemberFields(me.access),
    });
  });

  app.post("/member-fields", viewMembers, async (c) => {
    const input = await body(c.req, createFieldInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respondHttp(c, await createField(db, actor(c), input), 201);
  });

  app.patch("/member-fields/:id", viewMembers, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    const input = await body(c.req, updateFieldInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respondHttp(c, await updateField(db, actor(c), id.data, input));
  });

  app.delete("/member-fields/:id", viewMembers, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respondHttp(c, await deleteField(db, actor(c), id.data));
  });

  app.put("/members/:id/fields/:fieldId", viewMembers, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    const fieldId = uuid.safeParse(c.req.param("fieldId"));
    const input = await body(c.req, fieldValueInput);
    if (!id.success || !fieldId.success || !input) return c.json({ error: "invalid_input" }, 400);
    const target = (await listMembers(db)).find((m) => m.id === id.data);
    if (!target) return c.json({ error: "not_found" }, 404);
    return respondHttp(c, await setFieldValue(db, actor(c), target, fieldId.data, input.value));
  });

  app.put("/members/:id/roles", manageRoles, async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    const input = await body(c.req, memberRolesInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await setMemberRoles(db, actor(c), id.data, input.roleIds));
  });

  app.patch("/members/:id", requirePermission("system.members.manage"), async (c) => {
    const id = uuid.safeParse(c.req.param("id"));
    const input = await body(c.req, memberInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await setMemberActive(db, actor(c), id.data, input.isActive));
  });

  return app;
}
