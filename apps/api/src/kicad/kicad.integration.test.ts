// PRJ-11、PRJ-12：特殊專案（一般 → KiCad 元件庫）的轉換與鎖定，以及元件庫的預覽 API。
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubError } from "../github/client.js";
import type { GitHubService } from "../github/service.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();

const SYM = `(kicad_symbol_lib
	(version 20251024)
	(symbol "AO3400A"
		(property "Value" "AO3400A" (at 0 0 0))
		(property "Footprint" "RTnexen:SOT23" (at 0 0 0))
		(property "Description" "N-MOSFET" (at 0 0 0))
		(property "Datasheet" "https://example.com/ds.pdf" (at 0 0 0))
	)
	(symbol "NoFoot" (property "Value" "NoFoot" (at 0 0 0)))
)`;
const MOD = `(footprint "SOT23" (model "\${RTNEXEN_3DMODELS}/SOT23.step" (offset (xyz 0 0 0))))`;
const files: Record<string, string> = {
  "RTnexen.kicad_sym": SYM,
  "Footprint.pretty/SOT23.kicad_mod": MOD,
  "3dmodels/SOT23.step": "ISO-10303-21;",
  "3dmodels/SOT23.wrl": "#VRML V2.0 utf8",
};
const listFiles = vi.fn(async (_repo: unknown, filter: (path: string, size: number) => boolean) => ({
  sha: "abc",
  files: Object.entries(files).filter(([p, c]) => filter(p, c.length)).map(([path, c]) => ({ path, size: c.length })),
  truncated: false,
}));
const readFileAt = vi.fn(async (_repo: unknown, _sha: string, path: string) => {
  if (!(path in files)) throw new GitHubError("missing", 404);
  return Buffer.from(files[path]!);
});
const github = { enabled: true, listFiles, readFileAt } as unknown as GitHubService;
const { call, createUser, giveRole, app } = createHarness(db, { github });

let owner: string;
let member: string;
let outsider: string;
let projectId: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  vi.clearAllMocks();
  owner = await createUser("Owner");
  member = await createUser("Member");
  outsider = await createUser("Outsider");
  for (const u of [owner, member, outsider]) await giveRole(u, "member");
  await giveRole(owner, "admin");
  projectId = (await call(owner, "POST", "/projects", { name: "Lib", ownerId: owner })).json.id;
});
afterAll(() => pool.end());

describe("轉為特殊專案（PRJ-11）", () => {
  it("一般專案轉成 KiCad 元件庫：自動綁定元件庫 repo，專案標示為特殊專案", async () => {
    const res = await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
    expect(res.status).toBe(200);
    const detail = (await call(owner, "GET", `/projects/${projectId}`)).json;
    expect(detail.kind).toBe("kicad_library");
    expect(detail.repos).toHaveLength(1);
    expect(detail.repos[0]).toMatchObject({ owner: "RT-Next-Energy-Systems", name: "RTnexen_Kicad_Library", category: "circuit" });
  });

  it("只有管理專案的人能轉換；沒有管理權的成員被拒絕", async () => {
    expect((await call(member, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" })).status).toBe(403);
  });

  it("不能轉成不存在的種類，也不能轉兩次；一般專案不能「停用」", async () => {
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "bogus" })).status).toBe(400);
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "standard" })).json.error).toBe("not_special_project");
    await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" })).json.error).toBe("not_standard_project");
  });

  it("KiCad 元件庫專案只顯示「元件庫」與「知識庫」分頁；任務與設定資料不刪除", async () => {
    await call(owner, "POST", `/projects/${projectId}/work-items`, { title: "保留的任務", tab: "general" });
    await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
    expect((await call(owner, "GET", `/projects/${projectId}`)).json.tabs).toEqual(["library", "kb"]);
    const listed = (await call(owner, "GET", "/projects")).json.projects.find((p: any) => p.id === projectId);
    expect(listed.tabs).toEqual(["library", "kb"]);
    expect(listed.progress).toEqual({});
  });

  it("可以「不啟用」：切回一般專案，分頁、設定與資料原樣回來，repo 保留", async () => {
    await call(owner, "POST", `/projects/${projectId}/work-items`, { title: "保留的任務", tab: "general" });
    await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
    expect((await call(member, "POST", `/projects/${projectId}/convert`, { kind: "standard" })).status).toBe(403);
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "standard" })).status).toBe(200);
    const detail = (await call(owner, "GET", `/projects/${projectId}`)).json;
    expect(detail.kind).toBe("standard");
    expect(detail.tabs).toEqual(["general", "circuit", "code", "mechanical", "kb", "notes"]);
    expect(detail.repos).toHaveLength(1);
    expect(detail.progress.general).toEqual({ done: 0, total: 1 });
    // 設定解除鎖定，可以再轉一次。
    expect((await call(owner, "PATCH", `/projects/${projectId}`, { name: "改名" })).status).toBe(200);
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" })).status).toBe(200);
  });

  it("專案已有其他 repo 時不能轉；元件庫 repo 已被別的專案綁定時不能轉", async () => {
    await call(owner, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "firmware" });
    expect((await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" })).json.error).toBe("special_project_repo");
    const other = (await call(owner, "POST", "/projects", { name: "Other", ownerId: owner })).json.id;
    await call(owner, "POST", `/projects/${other}/convert`, { kind: "kicad_library" });
    const third = (await call(owner, "POST", "/projects", { name: "Third", ownerId: owner })).json.id;
    expect((await call(owner, "POST", `/projects/${third}/convert`, { kind: "kicad_library" })).json.error).toBe("repo_taken");
  });

  it("特殊專案只鎖基本資料（PATCH 被拒絕）；成員、分組、repo、通知規則仍可設定；任務與刪除不受影響", async () => {
    await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
    const repoId = (await call(owner, "GET", `/projects/${projectId}`)).json.repos[0].id;
    // 基本資料（名稱、日期、狀態、可見範圍、分頁、封存）鎖定。
    for (const body of [{ name: "改名" }, { archived: true }, { status: "done" }]) {
      const res = await call(owner, "PATCH", `/projects/${projectId}`, body);
      expect([res.status, res.json]).toEqual([403, { error: "special_project_locked" }]);
    }
    // 其餘設定與一般專案一致。
    expect((await call(owner, "PUT", `/projects/${projectId}/members`, { userIds: [owner, member] })).status).toBe(200);
    expect((await call(owner, "PUT", `/projects/${projectId}/groups/circuit`, { userIds: [member] })).status).toBe(200);
    expect((await call(owner, "PATCH", `/projects/${projectId}/repos/${repoId}`, { displayName: "元件庫" })).status).toBe(200);
    expect((await call(owner, "PUT", `/projects/${projectId}/notification-rules`, { rules: [] })).status).toBe(200);
    expect((await call(owner, "DELETE", `/projects/${projectId}/repos/${repoId}`)).status).toBe(200);
    expect((await call(owner, "POST", `/projects/${projectId}/repos`, { category: "circuit", owner: "acme", name: "other" })).status).toBe(201);
    // 工作項（任務）與一般專案一致。
    expect((await call(owner, "POST", `/projects/${projectId}/work-items`, { title: "任務", tab: "general" })).status).toBe(201);
    expect((await call(owner, "DELETE", `/projects/${projectId}`)).status).toBe(200);
  });
});

describe("元件庫預覽（PRJ-12）", () => {
  beforeEach(async () => {
    await call(owner, "POST", `/projects/${projectId}/convert`, { kind: "kicad_library" });
  });
  const base = () => `/projects/${projectId}/kicad-library`;

  it("列出元件：名稱、數值、說明、封裝、資料手冊", async () => {
    const res = await call(member, "GET", base());
    expect(res.status).toBe(200);
    expect(res.json.sha).toBe("abc");
    expect(res.json.components).toEqual([
      { name: "AO3400A", value: "AO3400A", description: "N-MOSFET", footprint: "RTnexen:SOT23", datasheet: "https://example.com/ds.pdf" },
      { name: "NoFoot", value: "NoFoot", description: "", footprint: "", datasheet: "" },
    ]);
  });

  it("單一元件：屬性、單元數、封裝路徑，3D 模型優先 WRL", async () => {
    const res = await call(member, "GET", `${base()}/part?name=AO3400A`);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ name: "AO3400A", units: 1, properties: { Footprint: "RTnexen:SOT23" } });
    expect(res.json.footprint).toEqual({ path: "Footprint.pretty/SOT23.kicad_mod", name: "SOT23.kicad_mod" });
    expect(res.json.model).toMatchObject({ path: "3dmodels/SOT23.wrl", ext: "wrl" });
    const none = await call(member, "GET", `${base()}/part?name=NoFoot`);
    expect(none.json.footprint).toBeNull();
    expect(none.json.model).toBeNull();
    expect((await call(member, "GET", `${base()}/part?name=nope`)).status).toBe(404);
  });

  it("符號與封裝的 SVG（ADR 0039）：image/svg+xml、禁止腳本的 CSP；原始檔下載", async () => {
    const get = (path: string) => app.request(`/api${base()}${path}`, { headers: { "x-test-user": member } });
    for (const path of ["/symbol.svg?name=AO3400A&theme=dark", "/footprint.svg?name=AO3400A"]) {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("image/svg+xml");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect((await res.text()).startsWith("<svg")).toBe(true);
    }
    expect((await get("/footprint.svg?name=NoFoot")).status).toBe(404);
    expect((await get("/symbol.svg?name=nope")).status).toBe(404);
    const sym = await get("/source?name=AO3400A&kind=symbol");
    expect(sym.headers.get("content-disposition")).toContain('filename="AO3400A.kicad_sym"');
    expect(await sym.text()).toContain('(symbol "AO3400A"');
    const mod = await get("/source?name=AO3400A&kind=footprint");
    expect(await mod.text()).toBe(MOD);
  });

  it("3D 模型下載：只提供檔案清單裡的模型，標頭不讓瀏覽器猜型別", async () => {
    const ok = await app.request(`/api${base()}/model?path=3dmodels/SOT23.step`, { headers: { "x-test-user": member } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/octet-stream");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await ok.text()).toBe("ISO-10303-21;");
    for (const path of ["../../.env", "RTnexen.kicad_sym", "3dmodels/Missing.step"]) {
      expect((await call(member, "GET", `${base()}/model?path=${encodeURIComponent(path)}`)).status).toBe(404);
    }
  });

  it("一般專案沒有元件庫；看不到的私有專案是 404", async () => {
    const plain = (await call(owner, "POST", "/projects", { name: "Plain", ownerId: owner })).json.id;
    expect((await call(owner, "GET", `/projects/${plain}/kicad-library`)).status).toBe(404);
    const priv = (await call(owner, "POST", "/projects", { name: "Priv", ownerId: owner, visibility: "private" })).json.id;
    expect((await call(outsider, "GET", `/projects/${priv}/kicad-library`)).status).toBe(404);
  });

  it("GitHub App 沒裝在元件庫 repo 時回 502 與說明代碼", async () => {
    listFiles.mockRejectedValueOnce(new GitHubError("nope", 404));
    const res = await call(member, "GET", base());
    expect(res.status).toBe(502);
    expect(res.json.error).toBe("github_app_not_installed");
  });
});
