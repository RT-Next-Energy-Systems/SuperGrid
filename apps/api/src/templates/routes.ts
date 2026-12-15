// 範本庫的 API（#100、TSK-9）：/templates，所有登入的成員都可讀取與新增。
import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { parseBody, respond, uuidParam } from "../http.js";
import { createTemplate, createTemplateInput, deleteTemplate, listTemplates, type TemplateActor, updateTemplate, updateTemplateInput } from "./service.js";

export function templateRoutes(db: Db) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => unknown }): TemplateActor => ({
    id: (c.get("user") as { id: string }).id,
    access: c.get("access") as TemplateActor["access"],
  });

  app.get("/templates", async (c) => c.json({ templates: await listTemplates(db, actor(c)) }));

  app.post("/templates", async (c) => {
    const input = await parseBody(c, createTemplateInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createTemplate(db, actor(c), input), 201);
  });

  app.patch("/templates/:templateId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("templateId"));
    const input = await parseBody(c, updateTemplateInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateTemplate(db, actor(c), id.data, input));
  });

  app.delete("/templates/:templateId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("templateId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteTemplate(db, actor(c), id.data));
  });

  return app;
}
