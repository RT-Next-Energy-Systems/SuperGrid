// 站內收件匣的 API（NTF-7）。只能讀、標記自己的通知；前端每 30 秒與視窗取得焦點時輪詢（ADR 0034）。
import { and, count, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { projectMembers, projects, userNotifications } from "../db/schema.js";
import type { Access } from "../permissions/rules.js";
import { parseQuery, uuidParam } from "../http.js";

const listQuery = z.object({
  filter: z.enum(["unread", "all"]).default("unread"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export function inboxRoutes(db: Db) {
  const app = new Hono<AuthEnv>();

  /**
   * AUTH-5：被移出私有專案（或專案改為私有）後，舊通知的標題與內容也不能再看到。
   * 通知是送出當下寫入的，所以讀取時依目前的可見範圍過濾，而不是刪掉（重新加入後會再出現）。
   */
  function visible(userId: string, access: Access): SQL | undefined {
    if (access.permissions.has("project.view_private")) return undefined;
    return sql`(${userNotifications.projectId} is null or not exists (
      select 1 from ${projects} p where p.id = ${userNotifications.projectId} and p.visibility = 'private' and p.owner_id <> ${userId}
        and not exists (select 1 from ${projectMembers} m where m.project_id = p.id and m.user_id = ${userId})))`;
  }

  async function unreadCount(userId: string, access: Access) {
    const [row] = await db
      .select({ n: count() })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, userId), isNull(userNotifications.readAt), visible(userId, access)));
    return row?.n ?? 0;
  }

  // 輪詢用：只回未讀數，查詢最輕（走 (user_id, read_at, created_at) 索引）。
  app.get("/me/notifications/count", async (c) => c.json({ unread: await unreadCount(c.get("user").id, c.get("access")) }));

  app.get("/me/notifications", async (c) => {
    const query = parseQuery(c, listQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    const userId = c.get("user").id;
    const access = c.get("access");
    // 清單與未讀數互不相依，同時查詢。
    const [rows, unread] = await Promise.all([
      db
        .select()
        .from(userNotifications)
        .where(and(eq(userNotifications.userId, userId), query.filter === "unread" ? isNull(userNotifications.readAt) : undefined, visible(userId, access)))
        .orderBy(desc(userNotifications.createdAt), desc(userNotifications.id))
        .limit(query.limit),
      unreadCount(userId, access),
    ]);
    return c.json({
      unread,
      items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: r.href, projectId: r.projectId, read: r.readAt !== null, createdAt: r.createdAt.toISOString() })),
    });
  });

  app.post("/me/notifications/read-all", async (c) => {
    await db
      .update(userNotifications)
      .set({ readAt: new Date() })
      .where(and(eq(userNotifications.userId, c.get("user").id), isNull(userNotifications.readAt)));
    return c.json({ ok: true });
  });

  app.post("/me/notifications/:id/read", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const done = await db
      .update(userNotifications)
      .set({ readAt: new Date() })
      .where(and(eq(userNotifications.id, id.data), eq(userNotifications.userId, c.get("user").id), isNull(userNotifications.readAt)))
      .returning({ id: userNotifications.id });
    if (done.length === 0) {
      // 已經是已讀也算成功；不是自己的或不存在才回 404。
      const [own] = await db
        .select({ id: userNotifications.id })
        .from(userNotifications)
        .where(and(eq(userNotifications.id, id.data), eq(userNotifications.userId, c.get("user").id)));
      if (!own) return c.json({ error: "not_found" }, 404);
    }
    return c.json({ ok: true });
  });

  return app;
}
