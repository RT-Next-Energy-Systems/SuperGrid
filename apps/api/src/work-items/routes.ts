import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { parseBody, parseQuery, respond, uuidParam } from "../http.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import {
  createInput,
  createWorkItem,
  deleteWorkItem,
  listQuery,
  listWorkItems,
  updateInput,
  updateWorkItem,
} from "./service.js";

export function workItemRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  app.get("/", async (c) => {
    const query = parseQuery(c, listQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    return c.json({ items: await listWorkItems(db, c.get("user").id, c.get("project"), query) });
  });

  app.post("/", async (c) => {
    const input = await parseBody(c, createInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createWorkItem(db, c.get("user"), c.get("project"), input), 201);
  });

  app.patch("/:itemId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("itemId"));
    const input = await parseBody(c, updateInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    const result = await updateWorkItem(db, c.get("user"), c.get("project"), id.data, input);
    // GitHub 欄位已排入佇列時回 202。
    return respond(c, result, result.ok && result.value.queued.length > 0 ? 202 : 200);
  });

  app.delete("/:itemId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("itemId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteWorkItem(db, c.get("user"), c.get("project"), id.data));
  });

  return app;
}
