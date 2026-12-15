// 便利貼的 API（#99、NOTE-1 至 NOTE-4）。個人：/notes；專案：/projects/:projectId/notes。兩者共用同一套 service。
import { type Context, Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { parseBody, parseQuery, respond, uuidParam } from "../http.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import { createNote, createNoteInput, deleteNote, getNote, listNotes, listNotesQuery, type NoteScope, restoreNote, updateNote, updateNoteInput } from "./service.js";

function mountNoteRoutes<E extends AuthEnv>(app: Hono<E>, db: Db, scopeOf: (c: Context<E>) => NoteScope) {
  app.get("/notes", async (c) => {
    const query = parseQuery(c, listNotesQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    return c.json({ notes: await listNotes(db, scopeOf(c), query) });
  });

  app.post("/notes", async (c) => {
    const input = await parseBody(c, createNoteInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createNote(db, scopeOf(c), input), 201);
  });

  app.get("/notes/:noteId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("noteId"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    return respond(c, await getNote(db, scopeOf(c), id.data));
  });

  app.patch("/notes/:noteId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("noteId"));
    const input = await parseBody(c, updateNoteInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateNote(db, scopeOf(c), id.data, input));
  });

  app.delete("/notes/:noteId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("noteId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteNote(db, scopeOf(c), id.data));
  });

  app.post("/notes/:noteId/restore", async (c) => {
    const id = uuidParam.safeParse(c.req.param("noteId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await restoreNote(db, scopeOf(c), id.data));
  });
  return app;
}

/** 個人便利貼（NOTE-1）：只有建立者看得到。 */
export function personalNoteRoutes(db: Db) {
  return mountNoteRoutes(new Hono<AuthEnv>(), db, (c) => ({ kind: "personal", userId: c.get("user").id }));
}

/** 專案便利貼（NOTE-2）：掛在 /projects/:projectId 底下。 */
export function projectNoteRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("/notes", withProject(db));
  app.use("/notes/*", withProject(db));
  return mountNoteRoutes(app, db, (c) => ({ kind: "project", userId: c.get("user").id, ctx: c.get("project") }));
}
