import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { localDate } from "../dates.js";
import { GROUP_KINDS } from "../db/schema.js";
import { parseBody, parseQuery, respond, uuidParam } from "../http.js";
import { loadProjectContext, type ProjectContext } from "./access.js";
import {
  addRepo,
  convertProject,
  convertProjectInput,
  createProject,
  createProjectInput,
  deleteProject,
  getProject,
  listProjects,
  listProjectsQuery,
  listUsers,
  removeRepo,
  repoInput,
  setGroupMembers,
  setMembers,
  updateProject,
  updateProjectInput,
  updateRepo,
  updateRepoInput,
} from "./service.js";

export type ProjectEnv = AuthEnv & { Variables: AuthEnv["Variables"] & { project: ProjectContext } };

/**
 * 載入 :projectId 並檢查可見性。看不到的專案一律回 404，不洩漏私有專案是否存在（AUTH-5）。
 */
export function withProject(db: Db, param = "projectId") {
  return createMiddleware<ProjectEnv>(async (c, next) => {
    // 同一個請求可能經過多個掛在同一路徑的子路由；已載入就不再查詢。
    if (c.get("project")) return next();
    const id = uuidParam.safeParse(c.req.param(param));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const ctx = await loadProjectContext(db, id.data, c.get("user").id, c.get("access"));
    if (!ctx || !ctx.canView) return c.json({ error: "not_found" }, 404);
    c.set("project", ctx);
    await next();
  });
}

const userIdsInput = z.object({ userIds: z.array(z.uuid()).max(500) });

/** 特殊專案的基本資料鎖定（PRJ-11、ADR 0037）：名稱、描述、負責人、日期、狀態、可見範圍、分頁、封存不能改；成員、分組、repo、通知規則仍可設定，任務、知識庫與刪除不受影響。 */
export const lockSpecialProject = createMiddleware<ProjectEnv>(async (c, next) => {
  if (c.get("project").project.kind !== "standard") return c.json({ error: "special_project_locked" }, 403);
  await next();
});

export function projectRoutes(db: Db, timeZone = "Asia/Taipei") {
  const app = new Hono<ProjectEnv>();
  const actor = (c: { get: ProjectEnv["Variables"] extends infer V ? <K extends keyof V>(k: K) => V[K] : never }) => ({
    id: c.get("user").id,
    access: c.get("access"),
  });

  app.get("/users", async (c) => {
    const perms = c.get("access").permissions;
    const includeEmail = perms.has("system.members.manage") || perms.has("project.members.manage");
    return c.json({ users: await listUsers(db, includeEmail) });
  });

  app.get("/projects", async (c) => {
    const query = parseQuery(c, listProjectsQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    return c.json({ projects: await listProjects(db, actor(c), query, localDate(new Date(), timeZone)) });
  });

  app.post("/projects", async (c) => {
    const input = await parseBody(c, createProjectInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createProject(db, actor(c), input), 201);
  });

  const project = new Hono<ProjectEnv>();
  project.use("*", withProject(db));

  project.get("/", async (c) => c.json(await getProject(db, c.get("project"), c.get("user").id, localDate(new Date(), timeZone))));

  project.patch("/", lockSpecialProject, async (c) => {
    const input = await parseBody(c, updateProjectInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateProject(db, actor(c), c.get("project"), input));
  });

  // 一般專案 → 特殊專案（單向）。
  project.post("/convert", async (c) => {
    const input = await parseBody(c, convertProjectInput);
    if (!input) return c.json({ error: "special_project_unsupported" }, 400);
    return respond(c, await convertProject(db, actor(c), c.get("project"), input));
  });

  project.delete("/", async (c) => respond(c, await deleteProject(db, actor(c), c.get("project"))));

  project.put("/members", async (c) => {
    const input = await parseBody(c, userIdsInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await setMembers(db, actor(c), c.get("project"), input.userIds));
  });

  project.put("/groups/:kind", async (c) => {
    const kind = z.enum(GROUP_KINDS).safeParse(c.req.param("kind"));
    const input = await parseBody(c, userIdsInput);
    if (!kind.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await setGroupMembers(db, c.get("project"), kind.data, input.userIds));
  });

  project.post("/repos", async (c) => {
    const input = await parseBody(c, repoInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await addRepo(db, c.get("project"), input), 201);
  });

  project.patch("/repos/:repoId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("repoId"));
    const input = await parseBody(c, updateRepoInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateRepo(db, c.get("project"), id.data, input));
  });

  project.delete("/repos/:repoId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("repoId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await removeRepo(db, c.get("project"), id.data));
  });

  app.route("/projects/:projectId", project);
  return app;
}
