// KB-54、KB-55：知識庫的匯入（本機 Markdown、repo 的 Markdown）與連結（雙向同步、不同步）。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { kbPages } from "../db/schema-kb.js";
import type { GitHubService } from "../github/service.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import type { KbService } from "./service.js";

const { db, pool } = createTestDb();

// 假的 GitHub：一個 repo，目前最新提交 sha 與檔案內容可以在測試裡改。
const remote = { sha: "sha1", files: { "docs/design-system/design.md": "# 設計筆記\n\n第一版 **內容**", "README.md": "# 說明\n\n- a\n- b" } as Record<string, string> };
const github = {
  enabled: true,
  listFiles: vi.fn(async (_repo: unknown, filter: (path: string, size: number) => boolean) => ({
    sha: remote.sha,
    files: Object.entries(remote.files).filter(([p, c]) => filter(p, c.length)).map(([path, c]) => ({ path, size: c.length })).sort((a, b) => a.path.localeCompare(b.path)),
    truncated: false,
  })),
  readFileAt: vi.fn(async (_repo: unknown, sha: string, path: string) => Buffer.from((history[sha] ?? remote.files)[path] ?? "")),
  commitFile: vi.fn(async (_repo: unknown, path: string, content: string) => {
    history[remote.sha] = { ...remote.files };
    remote.files[path] = content;
    remote.sha = `${remote.sha}+push`;
    return remote.sha;
  }),
} as unknown as GitHubService;
/** 舊提交的檔案內容（推送前留下快照，讓「上次同步後有沒有被改」比得出來）。 */
let history: Record<string, Record<string, string>> = {};
const restore = vi.fn(async () => {});
const kb = { restore } as unknown as KbService;
const { call, createUser, giveRole } = createHarness(db, { github, kb });

let ann: string;
let bob: string;
let admin: string;
let projectId: string;
let projectSpace: string;
let teamSpace: string;
let dept: string;

const textOf = async (id: string) => {
  const [row] = await db.select().from(kbPages).where(eq(kbPages.id, id));
  return row!;
};

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  vi.clearAllMocks();
  remote.sha = "sha1";
  history = {};
  remote.files = { "docs/design-system/design.md": "# 設計筆記\n\n第一版 **內容**", "README.md": "# 說明\n\n- a\n- b" };
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  admin = await createUser("Admin");
  await giveRole(ann, "member");
  await giveRole(bob, "member");
  await giveRole(admin, "admin");
  teamSpace = (await call(ann, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team").id;
  dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
  projectId = (await call(admin, "POST", "/projects", { name: "P", ownerId: admin })).json.id;
  projectSpace = (await call(admin, "GET", `/projects/${projectId}/kb-space`)).json.id;
  await call(admin, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "docs" });
});
afterAll(() => pool.end());

describe("匯入本機 Markdown（KB-55）", () => {
  it("每個檔案成為一頁：標題、內容與純文字（搜尋用）都建立好", async () => {
    const res = await call(admin, "POST", `/kb/spaces/${projectSpace}/import`, {
      parentId: null,
      files: [
        { name: "notes/電源.md", content: "# 電源設計\n\n輸出 **5V**\n\n- 項目" },
        { name: "plain.md", content: "沒有標題的內容" },
      ],
    });
    expect(res.status).toBe(201);
    expect(res.json.pages.map((p: any) => p.title)).toEqual(["電源設計", "plain"]);
    const row = await textOf(res.json.pages[0].id);
    expect(row.textContent).toContain("輸出 5V");
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(row.ydoc!));
    expect(doc.getXmlFragment("default").length).toBe(2);
    const search = await call(admin, "GET", "/kb/search?q=%E9%9B%BB%E6%BA%90");
    expect(search.json.pages.map((p: any) => p.title)).toContain("電源設計");
  });

  it("可以匯入到某一頁底下；團隊知識的最上層不能放頁面", async () => {
    const parent = (await call(admin, "POST", `/kb/spaces/${projectSpace}/pages`, { title: "父", parentId: null })).json.id;
    const ok = await call(admin, "POST", `/kb/spaces/${projectSpace}/import`, { parentId: parent, files: [{ name: "a.md", content: "x" }] });
    expect(ok.status).toBe(201);
    expect((await textOf(ok.json.pages[0].id)).parentId).toBe(parent);
    const root = await call(ann, "POST", `/kb/spaces/${teamSpace}/import`, { parentId: null, files: [{ name: "a.md", content: "x" }] });
    expect(root.status).toBe(400);
  });

  it("沒有專案編輯權限的人不能匯入；看不到私有專案的人得到 404", async () => {
    await call(admin, "PATCH", `/projects/${projectId}`, { visibility: "private" });
    expect((await call(bob, "POST", `/kb/spaces/${projectSpace}/import`, { files: [{ name: "a.md", content: "x" }] })).status).toBe(404);
  });

  it("拒絕空清單與過大的檔案", async () => {
    expect((await call(admin, "POST", `/kb/spaces/${projectSpace}/import`, { files: [] })).status).toBe(400);
    expect((await call(admin, "POST", `/kb/spaces/${projectSpace}/import`, { files: [{ name: "big.md", content: "x".repeat(1024 * 1024 + 1) }] })).status).toBe(400);
  });
});

describe("同步 repo 的 Markdown（KB-55）", () => {
  it("列出專案 repo 裡的 .md，匯入後記住來源", async () => {
    const list = await call(admin, "GET", `/kb/spaces/${projectSpace}/repo-markdown`);
    expect(list.status).toBe(200);
    expect(list.json.repos[0].name).toBe("acme/docs");
    expect(list.json.repos[0].files.map((f: any) => f.path)).toEqual(["docs/design-system/design.md", "README.md"]);
    const repoId = list.json.repos[0].id;
    const made = await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["docs/design-system/design.md"] });
    expect(made.status).toBe(201);
    expect(made.json.pages[0].title).toBe("設計筆記");
    const row = await textOf(made.json.pages[0].id);
    expect(row.importSource).toMatchObject({ kind: "github", path: "docs/design-system/design.md", sha: "sha1" });
    const detail = await call(admin, "GET", `/kb/pages/${row.id}`);
    expect(detail.json.importSource).toEqual({ path: "docs/design-system/design.md" });
  });

  it("不信任瀏覽器送來的路徑：清單外的檔案被拒絕", async () => {
    const repoId = (await call(admin, "GET", `/kb/spaces/${projectSpace}/repo-markdown`)).json.repos[0].id;
    expect((await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["../../etc/passwd.md"] })).status).toBe(400);
    expect((await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["secret.txt"] })).status).toBe(400);
  });

  it("團隊空間沒有 repo，不能從 repo 匯入", async () => {
    expect((await call(ann, "GET", `/kb/spaces/${teamSpace}/repo-markdown`)).status).toBe(400);
  });

  it("重新同步：沒變不動作；有新提交就走協作服務覆蓋內容並更新 sha", async () => {
    const repoId = (await call(admin, "GET", `/kb/spaces/${projectSpace}/repo-markdown`)).json.repos[0].id;
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["docs/design-system/design.md"] })).json.pages[0].id;
    expect((await call(admin, "POST", `/kb/pages/${id}/resync`)).json).toEqual({ changed: false });
    expect(restore).not.toHaveBeenCalled();
    remote.sha = "sha2";
    remote.files["docs/design-system/design.md"] = "# 設計筆記 v2\n\n第二版";
    expect((await call(admin, "POST", `/kb/pages/${id}/resync`)).json).toEqual({ changed: true });
    expect(restore).toHaveBeenCalledTimes(1);
    const row = await textOf(id);
    expect(row.importSource?.sha).toBe("sha2");
    expect(row.title).toBe("設計筆記 v2");
  });

  it("推送（#65）：寫回 repo 並更新 sha；repo 在同步後被改過時回 409", async () => {
    const repoId = (await call(admin, "GET", `/kb/spaces/${projectSpace}/repo-markdown`)).json.repos[0].id;
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["docs/design-system/design.md"] })).json.pages[0].id;
    const pushed = await call(admin, "POST", `/kb/pages/${id}/push`, { markdown: "# 設計筆記\n\n改過\n" });
    expect(pushed.json).toEqual({ sha: "sha1+push" });
    expect(remote.files["docs/design-system/design.md"]).toBe("# 設計筆記\n\n改過\n");
    expect((await textOf(id)).importSource?.sha).toBe("sha1+push");
    // 別人改了其他檔案：這個檔案沒變，可以推送。
    history[remote.sha] = { ...remote.files };
    remote.sha = "sha4";
    remote.files["README.md"] = "# 改了別的";
    expect((await call(admin, "POST", `/kb/pages/${id}/push`, { markdown: "第三版" })).status).toBe(200);
    // 有人在 repo 改了這個檔案：拒絕，要先重新同步。
    history[remote.sha] = { ...remote.files };
    remote.sha = "sha5";
    remote.files["docs/design-system/design.md"] = "repo 上的修改";
    expect((await call(admin, "POST", `/kb/pages/${id}/push`, { markdown: "第四版" })).json.error).toBe("source_changed");
    expect(remote.files["docs/design-system/design.md"]).toBe("repo 上的修改");
    const plain = (await call(admin, "POST", `/kb/spaces/${projectSpace}/pages`, { title: "x", parentId: null })).json.id;
    expect((await call(admin, "POST", `/kb/pages/${plain}/push`, { markdown: "x" })).status).toBe(400);
  });

  it("來源檔案被刪除時回 410；不是匯入的頁面回 400", async () => {
    const repoId = (await call(admin, "GET", `/kb/spaces/${projectSpace}/repo-markdown`)).json.repos[0].id;
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/import-repo`, { repoId, paths: ["README.md"] })).json.pages[0].id;
    delete remote.files["README.md"];
    remote.sha = "sha3";
    expect((await call(admin, "POST", `/kb/pages/${id}/resync`)).status).toBe(410);
    const plain = (await call(admin, "POST", `/kb/spaces/${projectSpace}/pages`, { title: "x", parentId: null })).json.id;
    expect((await call(admin, "POST", `/kb/pages/${plain}/resync`)).status).toBe(400);
  });
});

describe("連結其他知識庫（KB-54）", () => {
  let source: string;
  beforeEach(async () => {
    source = (await call(ann, "POST", `/kb/spaces/${teamSpace}/pages`, { title: "團隊規範", parentId: dept })).json.id;
    const doc = new Y.Doc();
    doc.getXmlFragment("default").insert(0, [new Y.XmlElement("paragraph")]);
    await db.update(kbPages).set({ ydoc: Buffer.from(Y.encodeStateAsUpdate(doc)), textContent: "規範內文" }).where(eq(kbPages.id, source));
  });

  it("雙向同步：新頁面不存內容，只記來源；詳情回報來源", async () => {
    const res = await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" });
    expect(res.status).toBe(201);
    const row = await textOf(res.json.id);
    expect(row).toMatchObject({ title: "團隊規範", linkMode: "sync", linkSourceId: source, ydoc: null, textContent: "" });
    const detail = await call(admin, "GET", `/kb/pages/${res.json.id}`);
    expect(detail.json.link).toMatchObject({ mode: "sync", sourceId: source, sourceTitle: "團隊規範", status: "ok" });
  });

  it("不同步：複製目前內容，之後各改各的", async () => {
    const res = await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "copy" });
    const row = await textOf(res.json.id);
    expect(row).toMatchObject({ linkMode: "copy", linkSourceId: source, textContent: "規範內文" });
    expect(row.ydoc).not.toBeNull();
  });

  it("連到一個同步頁面，等於連到它的來源（不形成鏈）", async () => {
    const first = (await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" })).json.id;
    const second = await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: first, mode: "sync" });
    expect((await textOf(second.json.id)).linkSourceId).toBe(source);
  });

  it("看不到來源頁的人不能連結（404，不洩漏）；部門與資料庫不能連結", async () => {
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "private" });
    expect((await call(bob, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" })).status).toBe(404);
    expect((await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: dept, mode: "sync" })).status).toBe(400);
  });

  it("來源被刪除後，同步頁面顯示來源已刪除", async () => {
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" })).json.id;
    await call(ann, "DELETE", `/kb/pages/${source}`);
    expect((await call(admin, "GET", `/kb/pages/${id}`)).json.link).toMatchObject({ mode: "sync", status: "deleted" });
  });

  it("來源變成私人後，沒有權限的人只看到「無權限」，不含來源標題", async () => {
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" })).json.id;
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "private" });
    const detail = await call(bob, "GET", `/kb/pages/${id}`);
    expect(detail.json.link).toEqual({ mode: "sync", sourceId: source, sourceTitle: null, status: "forbidden" });
  });

  it("解除連結：同步的頁面帶走來源目前內容，之後獨立", async () => {
    const id = (await call(admin, "POST", `/kb/spaces/${projectSpace}/link`, { sourcePageId: source, mode: "sync" })).json.id;
    expect((await call(admin, "POST", `/kb/pages/${id}/unlink`)).status).toBe(200);
    const row = await textOf(id);
    expect(row).toMatchObject({ linkMode: null, linkSourceId: null, textContent: "規範內文" });
    expect(row.ydoc).not.toBeNull();
    expect((await call(admin, "POST", `/kb/pages/${id}/unlink`)).status).toBe(400);
  });
});
