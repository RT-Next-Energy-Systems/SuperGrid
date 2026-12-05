// 邀請連結（AUTH-7、ADR 0019）：管理員建立連結，受邀者用 Google 登入後開啟連結加入，並自動取得連結指定的角色。
// 連結的 token 只存雜湊用來比對，另存加密的原文讓管理員可以再次複製（與整合憑證相同的 AES-256-GCM）。
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { Config } from "../config.js";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { roles, userRoles, users } from "../db/schema.js";
import { invitationUses, invitations } from "../db/schema-invitations.js";
import { parseBody, uuidParam } from "../http.js";
import { loadAccess } from "../permissions/access.js";
import { type Access, canManageLevel } from "../permissions/rules.js";
import { missingPermissionsForRoles } from "../permissions/service.js";

const createInput = z.object({
  label: z.string().trim().max(100).default(""),
  roleId: z.uuid().nullable().default(null),
  /** 有效天數；null 表示不會過期。 */
  expiresInDays: z.number().int().min(1).max(365).nullable().default(7),
  /** 使用次數上限；null 表示不限。 */
  maxUses: z.number().int().min(1).max(1000).nullable().default(null),
});

export type InvitationStatus = "active" | "expired" | "revoked" | "used_up";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function invitationStatus(i: { revokedAt: Date | null; expiresAt: Date | null; maxUses: number | null; uses: number }, now = new Date()): InvitationStatus {
  if (i.revokedAt) return "revoked";
  if (i.expiresAt && i.expiresAt <= now) return "expired";
  if (i.maxUses !== null && i.uses >= i.maxUses) return "used_up";
  return "active";
}

export function invitationRoutes({ db, config, cipher }: { db: Db; config: Config | undefined; cipher: Cipher | undefined }) {
  const app = new Hono<AuthEnv>();
  const manage = requirePermission("system.invitations.manage");
  const linkOf = (token: string) => `${config?.BETTER_AUTH_URL ?? ""}/invite/${token}`;

  async function canGrantRole(dbConn: Db, actorId: string, access: Access, role: { id: string; level: number; systemKey: string | null }) {
    if (!canManageLevel(access.level, role.level)) return false;
    const missing = await missingPermissionsForRoles(dbConn, { id: actorId, access }, [role]);
    return missing.length === 0;
  }

  /** 只能經手自己也能授予的角色的連結：否則權重低的管理者可以複製高權重角色的連結給自己用（ADR 0011）。 */
  async function manageableInvitation(id: string, actorId: string, access: Access) {
    const [row] = await db
      .select({ invitation: invitations, role: { id: roles.id, level: roles.level, systemKey: roles.systemKey } })
      .from(invitations)
      .leftJoin(roles, eq(roles.id, invitations.roleId))
      .where(eq(invitations.id, id));
    if (!row) return null;
    if (!row.role) return row.invitation;
    return (await canGrantRole(db, actorId, access, row.role)) ? row.invitation : null;
  }

  async function grantableRoles(actorId: string, access: Access) {
    const all = await db.select({ id: roles.id, name: roles.name, level: roles.level, systemKey: roles.systemKey }).from(roles).orderBy(desc(roles.level), asc(roles.name));
    const out: Array<{ id: string; name: string; level: number }> = [];
    for (const r of all) {
      if (await canGrantRole(db, actorId, access, r)) out.push({ id: r.id, name: r.name, level: r.level });
    }
    return out;
  }

  app.get("/invitations", manage, async (c) => {
    const actorId = c.get("user").id;
    const access = c.get("access");
    const rows = await db
      .select({ invitation: invitations, role: { id: roles.id, name: roles.name, level: roles.level, systemKey: roles.systemKey }, createdByName: users.name })
      .from(invitations)
      .leftJoin(roles, eq(roles.id, invitations.roleId))
      .leftJoin(users, eq(users.id, invitations.createdBy))
      .orderBy(desc(invitations.createdAt));
    const ids = rows.map((r) => r.invitation.id);
    const joined = ids.length
      ? await db
          .select({ invitationId: invitationUses.invitationId, name: users.name, usedAt: invitationUses.usedAt })
          .from(invitationUses)
          .innerJoin(users, eq(users.id, invitationUses.userId))
          .where(inArray(invitationUses.invitationId, ids))
          .orderBy(desc(invitationUses.usedAt))
      : [];
    const grantable = await grantableRoles(actorId, access);
    const grantableIds = new Set(grantable.map((r) => r.id));
    return c.json({
      invitations: rows.map(({ invitation: i, role, createdByName }) => ({
        id: i.id,
        label: i.label,
        role: role ? { id: role.id, name: role.name } : null,
        // 角色權重高於自己或含未持有權限的連結只列出，不能複製、撤銷或刪除。
        manageable: !role || grantableIds.has(role.id),
        status: invitationStatus(i),
        uses: i.uses,
        maxUses: i.maxUses,
        expiresAt: i.expiresAt,
        createdAt: i.createdAt,
        createdBy: createdByName,
        joined: joined.filter((j) => j.invitationId === i.id).slice(0, 20).map((j) => ({ name: j.name, at: j.usedAt })),
      })),
      grantableRoles: grantable,
    });
  });

  app.post("/invitations", manage, async (c) => {
    const input = await parseBody(c, createInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (!cipher) return c.json({ error: "github_unavailable" }, 503);
    if (input.roleId) {
      const [role] = await db.select().from(roles).where(eq(roles.id, input.roleId));
      if (!role) return c.json({ error: "not_found" }, 404);
      // 只能邀請到權重比自己低且未超出自己持有權限的角色（與指派角色同一條規則，ADR 0011）。
      if (!canManageLevel(c.get("access").level, role.level)) return c.json({ error: "level_too_low" }, 403);
      const missing = await missingPermissionsForRoles(db, { id: c.get("user").id, access: c.get("access") }, [role]);
      if (missing.length > 0) return c.json({ error: "permission_not_held", keys: missing }, 403);
    }
    const token = randomBytes(32).toString("base64url");
    const [row] = await db
      .insert(invitations)
      .values({
        label: input.label,
        roleId: input.roleId,
        tokenHash: hashToken(token),
        tokenEncrypted: cipher.encrypt({ token }),
        expiresAt: input.expiresInDays === null ? null : new Date(Date.now() + input.expiresInDays * 86_400_000),
        maxUses: input.maxUses,
        createdBy: c.get("user").id,
      })
      .returning({ id: invitations.id });
    return c.json({ id: row!.id, link: linkOf(token) }, 201);
  });

  app.get("/invitations/:id/link", manage, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success || !cipher) return c.json({ error: "not_found" }, 404);
    const row = await manageableInvitation(id.data, c.get("user").id, c.get("access"));
    if (!row) return c.json({ error: "not_found" }, 404);
    return c.json({ link: linkOf(cipher.decrypt<{ token: string }>(row.tokenEncrypted).token) });
  });

  app.post("/invitations/:id/revoke", manage, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success || !(await manageableInvitation(id.data, c.get("user").id, c.get("access")))) return c.json({ error: "not_found" }, 404);
    const res = await db.update(invitations).set({ revokedAt: new Date() }).where(and(eq(invitations.id, id.data), sql`${invitations.revokedAt} is null`)).returning({ id: invitations.id });
    return res.length ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  // 停用可復原（UX-2）：撤銷後的「復原」把連結恢復為有效
  app.post("/invitations/:id/restore", manage, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success || !(await manageableInvitation(id.data, c.get("user").id, c.get("access")))) return c.json({ error: "not_found" }, 404);
    const res = await db.update(invitations).set({ revokedAt: null }).where(and(eq(invitations.id, id.data), sql`${invitations.revokedAt} is not null`)).returning({ id: invitations.id });
    return res.length ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  app.delete("/invitations/:id", manage, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success || !(await manageableInvitation(id.data, c.get("user").id, c.get("access")))) return c.json({ error: "not_found" }, 404);
    await db.delete(invitations).where(eq(invitations.id, id.data));
    return c.json({ ok: true });
  });

  // ----- 受邀者：任何已登入的人都可以用連結查詢與加入 -----

  async function byToken(token: string) {
    const [row] = await db
      .select({ invitation: invitations, role: { id: roles.id, name: roles.name, level: roles.level, systemKey: roles.systemKey }, inviter: { id: users.id, name: users.name, isActive: users.isActive } })
      .from(invitations)
      .leftJoin(roles, eq(roles.id, invitations.roleId))
      .leftJoin(users, eq(users.id, invitations.createdBy))
      .where(eq(invitations.tokenHash, hashToken(token)));
    return row ?? null;
  }

  app.get("/invites/:token", async (c) => {
    const row = await byToken(c.req.param("token"));
    if (!row) return c.json({ error: "not_found" }, 404);
    const [mine] = await db
      .select({ id: invitationUses.userId })
      .from(invitationUses)
      .where(and(eq(invitationUses.invitationId, row.invitation.id), eq(invitationUses.userId, c.get("user").id)));
    return c.json({ role: row.role ? { name: row.role.name } : null, inviter: row.inviter?.name ?? null, status: invitationStatus(row.invitation), joined: Boolean(mine) });
  });

  app.post("/invites/:token/accept", async (c) => {
    const row = await byToken(c.req.param("token"));
    if (!row) return c.json({ error: "not_found" }, 404);
    const userId = c.get("user").id;
    const result = await db.transaction(async (tx) => {
      // 鎖住這筆邀請，避免同時加入時超過次數上限。
      const [locked] = await tx.select().from(invitations).where(eq(invitations.id, row.invitation.id)).for("update");
      if (!locked) return "revoked" as const;
      const [already] = await tx.select().from(invitationUses).where(and(eq(invitationUses.invitationId, row.invitation.id), eq(invitationUses.userId, userId)));
      if (already) return "joined" as const;
      const status = invitationStatus(locked);
      if (status !== "active") return status;
      // 建立者必須仍啟用，而且仍然有權限授予這個角色（建立後可能被降級或停用）。
      if (row.role) {
        if (!row.inviter?.isActive) return "invalid" as const;
        const tdb = tx as unknown as Db;
        const creator = await loadAccess(tdb, row.inviter.id);
        if (!creator.permissions.has("system.invitations.manage") || !(await canGrantRole(tdb, row.inviter.id, creator, row.role))) return "invalid" as const;
        await tx.insert(userRoles).values({ userId, roleId: row.role.id }).onConflictDoNothing();
      }
      await tx.insert(invitationUses).values({ invitationId: row.invitation.id, userId });
      await tx.update(invitations).set({ uses: sql`${invitations.uses} + 1` }).where(eq(invitations.id, row.invitation.id));
      return "joined" as const;
    });
    return result === "joined" ? c.json({ ok: true }) : c.json({ error: "invitation_unavailable", reason: result }, 410);
  });

  return app;
}
