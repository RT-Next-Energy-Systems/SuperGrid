// 手動重新同步：App 沒裝在 repo 的帳號時回 409，並附安裝網址（GIT）。
import { afterAll, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import type { GitHubService } from "./service.js";

const { db, pool } = createTestDb();
afterAll(() => pool.end());

function fakeGithub(syncRepo: GitHubService["syncRepo"]): GitHubService {
  return { enabled: true, installUrl: "https://github.com/apps/supergrid/installations/new", syncRepo } as unknown as GitHubService;
}

async function setup(syncRepo: GitHubService["syncRepo"]) {
  const { call, createUser, giveRole } = createHarness(db, { github: fakeGithub(syncRepo) });
  await resetDatabase(db);
  await seedPermissions(db);
  const director = await createUser("Director");
  await giveRole(director, "director");
  const project = (await call(director, "POST", "/projects", { name: "主控板" })).json.id as string;
  const repo = (await call(director, "POST", `/projects/${project}/repos`, { category: "code", owner: "acme", name: "board" })).json.id as string;
  return { call, director, path: `/projects/${project}/repos/${repo}/sync` };
}

describe("POST /repos/:id/sync", () => {
  it("returns 409 github_app_not_installed with the install url when the App is not installed", async () => {
    const { call, director, path } = await setup(async () => false);
    const res = await call(director, "POST", path);
    expect(res.status).toBe(409);
    expect(res.json).toEqual({ error: "github_app_not_installed", installUrl: "https://github.com/apps/supergrid/installations/new" });
  });

  it("returns ok when the sync ran", async () => {
    const { call, director, path } = await setup(async () => true);
    expect((await call(director, "POST", path)).json).toEqual({ ok: true });
  });
});
