// 知識庫即時協作走真的 WebSocket（KB-3、KB-4、KB-11、KB-12、ADR 0003）。
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import * as Y from "yjs";
import { kbPages, kbSpaces, kbSyncedBlocks } from "../db/schema-kb.js";
import { projects, systemSettings, users } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { testAuth } from "../test/harness.js";
import { createCollab } from "./collab.js";
import { ensureTeamSpace } from "./service.js";

const { db, pool } = createTestDb();

// 測試用登入：以 cookie「uid=<使用者 id>」代表登入的使用者。
const auth = testAuth(db);
const cookieAuth = {
  ...auth,
  getUser: (headers: Headers) => {
    const id = /uid=([0-9a-f-]{36})/.exec(headers.get("cookie") ?? "")?.[1];
    return auth.getUser(new Headers(id ? { "x-test-user": id } : {}));
  },
};
const collab = createCollab(db, cookieAuth);
let server: Server;
let url: string;

beforeAll(async () => {
  server = createServer();
  server.on("upgrade", (req, socket, head) => {
    if (!collab.handleUpgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((r) => server.listen(0, r));
  url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`;
});
afterAll(async () => {
  await collab.close();
  server.close();
  await pool.end();
});

const providers: HocuspocusProvider[] = [];
function connect(userId: string, pageId: string) {
  const doc = new Y.Doc();
  const Polyfill = class extends WebSocket {
    constructor(address: string, protocols?: string | string[]) {
      super(address, protocols, { headers: { cookie: `uid=${userId}` } });
    }
  };
  const access = { readOnly: null as boolean | null, reason: null as string | null };
  let closed = false;
  const websocketProvider = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: Polyfill });
  const provider = new HocuspocusProvider({
    websocketProvider,
    name: pageId.startsWith("sync:") ? pageId : `kb:${pageId}`,
    document: doc,
    token: "session",
    onStateless: ({ payload }) => {
      const msg = JSON.parse(payload);
      if (msg.type === "access") Object.assign(access, { readOnly: msg.readOnly, reason: msg.reason });
    },
    onClose: () => {
      closed = true;
    },
  });
  // 自行建立 websocketProvider 時需要手動 attach。
  provider.attach();
  providers.push(provider);
  return { doc, provider, access, isClosed: () => closed };
}

async function until(check: () => boolean | Promise<boolean>, ms = 5000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
}

function type(doc: Y.Doc, text: string) {
  const fragment = doc.getXmlFragment("default");
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText(text)]);
  fragment.insert(fragment.length, [p]);
}

const text = (doc: Y.Doc) => doc.getXmlFragment("default").toString();

let alice: string;
let bob: string;
let teamPage: string;

beforeEach(async () => {
  for (const p of providers.splice(0)) p.destroy();
  await resetDatabase(db);
  await seedPermissions(db);
  [alice, bob] = (await db.insert(users).values([{ name: "Alice", email: "a@x.com" }, { name: "Bob", email: "b@x.com" }]).returning()).map((u) => u.id) as [string, string];
  const team = await ensureTeamSpace(db);
  teamPage = (await db.insert(kbPages).values({ spaceId: team.id, title: "P" }).returning())[0]!.id;
});

describe("collaboration server", () => {
  it("syncs edits between two editors and stores them with a text copy", async () => {
    const a = connect(alice, teamPage);
    const b = connect(bob, teamPage);
    await until(() => a.access.readOnly === false && b.access.readOnly === false);
    type(a.doc, "hello <world>");
    await until(() => text(b.doc).includes("hello &lt;world&gt;") || text(b.doc).includes("hello <world>"));
    await until(async () => {
      const [row] = await db.select().from(kbPages).where(eq(kbPages.id, teamPage));
      return row?.textContent === "hello <world>";
    }, 15_000);
  }, 20_000);

  it("rejects users who cannot see the page", async () => {
    const [project] = await db.insert(projects).values({ name: "secret", ownerId: alice, visibility: "private" }).returning();
    const [space] = await db.insert(kbSpaces).values({ kind: "project", projectId: project!.id }).returning();
    const [page] = await db.insert(kbPages).values({ spaceId: space!.id, title: "S" }).returning();
    const b = connect(bob, page!.id);
    await new Promise((r) => setTimeout(r, 800));
    expect(b.access.readOnly).toBeNull();
    type(b.doc, "leak");
    await new Promise((r) => setTimeout(r, 2500));
    const [row] = await db.select().from(kbPages).where(eq(kbPages.id, page!.id));
    expect(row?.textContent ?? "").toBe("");
  });

  it("opens read-only beyond the editor limit (KB-3, KB-4)", async () => {
    await db.insert(systemSettings).values({ key: "kb.max_editors", value: 1 });
    const a = connect(alice, teamPage);
    await until(() => a.access.readOnly === false);
    const b = connect(bob, teamPage);
    await until(() => b.access.readOnly === true);
    expect(b.access.reason).toBe("editor_limit");
  });

  it("opens locked pages read-only with the reason, and cuts editors off when a page gets locked (KB-43)", async () => {
    await db.update(kbPages).set({ locked: true }).where(eq(kbPages.id, teamPage));
    const a = connect(alice, teamPage);
    await until(() => a.access.readOnly === true);
    expect(a.access.reason).toBe("locked");
    type(a.doc, "不該寫進去");
    await new Promise((r) => setTimeout(r, 2500));
    const [row] = await db.select().from(kbPages).where(eq(kbPages.id, teamPage));
    expect(row?.textContent ?? "").toBe("");

    // 解鎖後重新連線可以編輯；連線中被鎖定，recheck 會把編輯連線中斷（重新連線後唯讀）。
    await db.update(kbPages).set({ locked: false }).where(eq(kbPages.id, teamPage));
    const b = connect(bob, teamPage);
    await until(() => b.access.readOnly === false);
    await db.update(kbPages).set({ locked: true }).where(eq(kbPages.id, teamPage));
    await collab.recheck();
    await until(() => b.isClosed());
  }, 20_000);

  it("rejects people who cannot see a private page and disconnects them when it becomes private (KB-44, KB-12)", async () => {
    const a = connect(alice, teamPage);
    const b = connect(bob, teamPage);
    await until(() => a.access.readOnly === false && b.access.readOnly === false);
    await db.update(kbPages).set({ access: "private", createdBy: alice }).where(eq(kbPages.id, teamPage));
    await collab.recheck();
    await until(() => b.isClosed());
    expect(a.isClosed()).toBe(false);
    // 重新連線也進不來。
    const again = connect(bob, teamPage);
    await new Promise((r) => setTimeout(r, 800));
    expect(again.access.readOnly).toBeNull();
  }, 20_000);

  it("serves synced blocks in their own room with the source page's permissions (KB-52)", async () => {
    const [block] = await db.insert(kbSyncedBlocks).values({ sourcePageId: teamPage, createdBy: alice }).returning();
    const room = (id: string, userId: string) => connect(userId, `${id}`);
    const a = room(`sync:${block!.id}`.replace(/^/, ""), alice);
    await until(() => a.access.readOnly === false);
    type(a.doc, "共用內容");
    await until(async () => {
      const [row] = await db.select().from(kbSyncedBlocks).where(eq(kbSyncedBlocks.id, block!.id));
      return Boolean(row?.ydoc);
    }, 15_000);
    // 同步區塊的內容不會併進來源頁的搜尋文字（ADR 0033）。
    const [page] = await db.select().from(kbPages).where(eq(kbPages.id, teamPage));
    expect(page?.textContent ?? "").toBe("");

    // 來源頁改成私人：別人連不進來，連線中的人在 recheck 後被中斷；建立者仍可連線。
    const b = room(`sync:${block!.id}`, bob);
    await until(() => b.access.readOnly === false);
    await db.update(kbPages).set({ access: "private", createdBy: alice }).where(eq(kbPages.id, teamPage));
    await collab.recheck();
    await until(() => b.isClosed());
    expect(a.isClosed()).toBe(false);
    const again = room(`sync:${block!.id}`, bob);
    await new Promise((r) => setTimeout(r, 800));
    expect(again.access.readOnly).toBeNull();
  }, 30_000);

  it("rejects rooms of synced blocks that do not exist", async () => {
    const b = connect(alice, "sync:00000000-0000-4000-8000-000000000000");
    await new Promise((r) => setTimeout(r, 800));
    expect(b.access.readOnly).toBeNull();
  });

  it("disconnects users who lose access within seconds (KB-12)", async () => {
    const b = connect(bob, teamPage);
    await until(() => b.access.readOnly === false);
    await db.update(users).set({ isActive: false }).where(eq(users.id, bob));
    await collab.recheck();
    await until(() => b.isClosed());
  });
});
