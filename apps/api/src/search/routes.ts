// 全站搜尋（OVR-5）：指令面板（Ctrl/Cmd+K）呼叫，一次回傳任務、PR、頁面、資料庫列四組。
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { parseQuery } from "../http.js";
import { SEARCH_LIMIT, searchAll } from "./service.js";

const query = z.object({ q: z.string().max(200).default(""), limit: z.coerce.number().int().min(1).max(20).default(SEARCH_LIMIT) });

export function searchRoutes(db: Db) {
  const app = new Hono<AuthEnv>();
  app.get("/search", async (c) => {
    const input = parseQuery(c, query);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return c.json(await searchAll(db, { id: c.get("user").id, access: c.get("access") }, input.q, input.limit));
  });
  return app;
}
