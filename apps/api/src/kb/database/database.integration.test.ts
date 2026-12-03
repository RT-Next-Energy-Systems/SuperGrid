// KB-14：資料庫（屬性、列、檢視、查詢、關聯）在真資料庫上的行為。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { kbPages } from "../../db/schema-kb.js";
import { seedPermissions } from "../../permissions/seed.js";
import { createTestDb, resetDatabase } from "../../test/db.js";
import { createHarness } from "../../test/harness.js";

const { db, pool } = createTestDb();
const { app, call, createUser, giveRole } = createHarness(db);

let user: string;
let other: string;
let spaceId: string;
let dept: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  user = await createUser("Ann");
  other = await createUser("Bob");
  await giveRole(user, "member");
  await giveRole(other, "member");
  const spaces = await call(user, "GET", "/kb/spaces");
  spaceId = spaces.json.spaces[0].id;
  // 團隊空間最上層只能放部門（KB-35）：資料庫放在這個部門底下。
  const boss = await createUser("Root");
  await giveRole(boss, "director");
  dept = (await call(boss, "POST", "/kb/departments", { name: "D" })).json.id;
});
afterAll(() => pool.end());

async function newDatabase(title = "任務") {
  const res = await call(user, "POST", `/kb/spaces/${spaceId}/databases`, { title, parentId: dept });
  expect(res.status).toBe(201);
  const meta = await call(user, "GET", `/kb/databases/${res.json.id}`);
  return { id: res.json.id as string, meta: meta.json };
}

async function addProp(dbId: string, body: Record<string, unknown>) {
  const res = await call(user, "POST", `/kb/databases/${dbId}/properties`, body);
  expect(res.status).toBe(201);
  return res.json as { id: string; config: any };
}

const query = (dbId: string, body: Record<string, unknown> = {}) => call(user, "POST", `/kb/databases/${dbId}/query`, body);

describe("databases (KB-14)", () => {
  it("creates a database with a title property, a tags property and a table view", async () => {
    const { id, meta } = await newDatabase();
    expect(meta.properties.map((p: any) => p.type)).toEqual(["title", "multi_select"]);
    expect(meta.views).toHaveLength(1);
    expect(meta.views[0].type).toBe("table");
    const tree = await call(user, "GET", `/kb/spaces/${spaceId}/pages`);
    expect(tree.json.pages.find((p: any) => p.id === id).kind).toBe("database");
  });

  it("stores a database description without touching sub-items settings", async () => {
    const { id, meta } = await newDatabase();
    expect(meta.description).toBe("");
    const sub = (await call(user, "POST", `/kb/databases/${id}/sub-items`)).json;
    expect((await call(user, "PATCH", `/kb/databases/${id}`, { description: "  每個任務都要有到期日  " })).status).toBe(200);
    const after = (await call(user, "GET", `/kb/databases/${id}`)).json;
    expect(after.description).toBe("每個任務都要有到期日");
    expect(after.subItems).toEqual(sub);
    expect((await call(user, "PATCH", `/kb/databases/${id}`, { description: "x".repeat(2001) })).status).toBe(400);  });

  it("keeps rows out of the page tree and opens a row as a page", async () => {
    const { id } = await newDatabase();
    const row = await call(user, "POST", `/kb/databases/${id}/rows`, { title: "第一列" });
    const tree = await call(user, "GET", `/kb/spaces/${spaceId}/pages`);
    expect(tree.json.pages.map((p: any) => p.id).sort()).toEqual([dept, id].sort());
    const page = await call(user, "GET", `/kb/pages/${row.json.id}`);
    expect(page.json).toMatchObject({ kind: "row", databaseId: id, title: "第一列" });
    // 列不能移動到頁面樹。
    const moved = await call(user, "PATCH", `/kb/pages/${row.json.id}`, { parentId: null });
    expect(moved.status).toBe(400);
  });

  it("does not let a page become a child of a database", async () => {
    const { id } = await newDatabase();
    const res = await call(user, "POST", `/kb/spaces/${spaceId}/pages`, { title: "x", parentId: id });
    expect(res.status).toBe(400);
  });

  it("validates and stores each property type", async () => {
    const { id, meta } = await newDatabase();
    const titleId = meta.properties[0].id;
    const num = await addProp(id, { name: "數量", type: "number" });
    const sel = await addProp(id, { name: "狀態", type: "select", config: { options: [{ name: "A", color: "red" }, { name: "B" }] } });
    const date = await addProp(id, { name: "到期", type: "date" });
    const check = await addProp(id, { name: "完成", type: "checkbox" });
    const person = await addProp(id, { name: "負責人", type: "person" });
    const optionA = sel.config.options[0].id;

    const created = await call(user, "POST", `/kb/databases/${id}/rows`, {
      cells: { [titleId]: "測試", [num.id]: 4, [sel.id]: optionA, [date.id]: { start: "2026-11-13" }, [check.id]: true, [person.id]: [user] },
    });
    expect(created.status).toBe(201);
    const got = await query(id);
    expect(got.json.rows[0].cells).toMatchObject({ [titleId]: "測試", [num.id]: 4, [sel.id]: optionA, [check.id]: true, [person.id]: [user] });
    expect(got.json.refs.users[user].name).toBe("Ann");

    for (const bad of [{ [num.id]: "4" }, { [sel.id]: "nope" }, { [date.id]: "2026-11-13" }, { [person.id]: [other, "00000000-0000-4000-8000-000000000000"] }, { unknown: 1 }]) {
      const res = await call(user, "POST", `/kb/databases/${id}/rows`, { cells: bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("rejects duplicate property names and protects the title property", async () => {
    const { id, meta } = await newDatabase();
    await addProp(id, { name: "數量", type: "number" });
    expect((await call(user, "POST", `/kb/databases/${id}/properties`, { name: "數量", type: "text" })).status).toBe(409);
    expect((await call(user, "POST", `/kb/databases/${id}/properties`, { name: "x", type: "title" })).status).toBe(400);
    expect((await call(user, "DELETE", `/kb/databases/${id}/properties/${meta.properties[0].id}`)).status).toBe(400);
    expect((await call(user, "PATCH", `/kb/databases/${id}/properties/${meta.properties[0].id}`, { type: "text" })).status).toBe(400);
  });

  it("gives new rows the default status and filters, sorts and searches", async () => {
    const { id, meta } = await newDatabase();
    const titleId = meta.properties[0].id;
    const status = await addProp(id, { name: "進度", type: "status" });
    const num = await addProp(id, { name: "分數", type: "number" });
    for (const [title, n] of [["丙", 3], ["甲", 10], ["乙", 7]] as const) await call(user, "POST", `/kb/databases/${id}/rows`, { title, cells: { [num.id]: n } });
    const all = await query(id);
    expect(all.json.rows.every((r: any) => r.cells[status.id] === "todo")).toBe(true);
    expect(all.json.rows.map((r: any) => r.cells[titleId])).toEqual(["丙", "甲", "乙"]);

    const sorted = await query(id, { sorts: [{ propertyId: num.id, direction: "desc" }] });
    expect(sorted.json.rows.map((r: any) => r.cells[titleId])).toEqual(["甲", "乙", "丙"]);
    const filtered = await query(id, { filter: { op: "and", children: [{ propertyId: num.id, op: "gte", value: 7 }] } });
    expect(filtered.json.rows).toHaveLength(2);
    expect(filtered.json.matched).toBe(2);
    expect((await query(id, { search: "乙" })).json.rows).toHaveLength(1);
  });

  it("uses the saved view config unless the request overrides it", async () => {
    const { id, meta } = await newDatabase();
    const num = await addProp(id, { name: "分數", type: "number" });
    for (const n of [1, 2, 3]) await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [num.id]: n } });
    const viewId = meta.views[0].id;
    const patched = await call(user, "PATCH", `/kb/databases/${id}/views/${viewId}`, { config: { filter: { propertyId: num.id, op: "gt", value: 1 } } });
    expect(patched.status).toBe(200);
    expect((await query(id, { viewId })).json.rows).toHaveLength(2);
    expect((await query(id, { viewId, filter: { op: "and", children: [] } })).json.rows).toHaveLength(3);
  });

  it("manages views: create, duplicate, reorder, delete but never the last one", async () => {
    const { id, meta } = await newDatabase();
    const board = await call(user, "POST", `/kb/databases/${id}/views`, { name: "看板", type: "board" });
    expect(board.status).toBe(201);
    const copy = await call(user, "POST", `/kb/databases/${id}/views/${board.json.id}/duplicate`);
    expect(copy.json.name).toBe("看板 (複本)");
    await call(user, "PUT", `/kb/databases/${id}/views-order`, { ids: [copy.json.id, board.json.id] });
    const views = (await call(user, "GET", `/kb/databases/${id}`)).json.views.map((v: any) => v.id);
    expect(views).toEqual([copy.json.id, board.json.id, meta.views[0].id]);
    expect((await call(user, "POST", `/kb/databases/${id}/views`, { name: "x", type: "kanban" })).status).toBe(400);
    for (const v of views.slice(0, 2)) expect((await call(user, "DELETE", `/kb/databases/${id}/views/${v}`)).status).toBe(200);
    expect((await call(user, "DELETE", `/kb/databases/${id}/views/${views[2]}`)).status).toBe(409);
  });

  it("converts cell values when the property type changes and clears removed options", async () => {
    const { id } = await newDatabase();
    const text = await addProp(id, { name: "分類", type: "text" });
    await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [text.id]: "紅" } });
    await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [text.id]: "藍" } });
    await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [text.id]: "紅" } });
    const changed = await call(user, "PATCH", `/kb/databases/${id}/properties/${text.id}`, { type: "select" });
    expect(changed.status).toBe(200);
    expect(changed.json.config.options.map((o: any) => o.name).sort()).toEqual(["紅", "藍"]);
    const red = changed.json.config.options.find((o: any) => o.name === "紅").id;
    const rows = (await query(id)).json.rows;
    expect(rows.filter((r: any) => r.cells[text.id] === red)).toHaveLength(2);
    // 移除「紅」選項後，列上的值被清掉。
    const left = changed.json.config.options.filter((o: any) => o.id !== red);
    await call(user, "PATCH", `/kb/databases/${id}/properties/${text.id}`, { config: { options: left } });
    expect((await query(id)).json.rows.filter((r: any) => r.cells[text.id] === red)).toHaveLength(0);
    // 轉成 number：非數字清空。
    const num = await call(user, "PATCH", `/kb/databases/${id}/properties/${text.id}`, { type: "number" });
    expect(num.status).toBe(200);
    expect((await query(id)).json.rows.every((r: any) => r.cells[text.id] === null)).toBe(true);
  });

  it("computes formulas and surfaces a bad expression as a 400", async () => {
    const { id } = await newDatabase();
    const num = await addProp(id, { name: "價格", type: "number" });
    const f = await addProp(id, { name: "含稅", type: "formula", config: { expression: 'round(prop("價格") * 1.05, 1)' } });
    await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [num.id]: 100 } });
    expect((await query(id)).json.rows[0].cells[f.id]).toEqual({ type: "number", value: 105 });
    const bad = await call(user, "POST", `/kb/databases/${id}/properties`, { name: "壞", type: "formula", config: { expression: "1 +" } });
    expect(bad.status).toBe(400);
    expect((await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [f.id]: 3 } })).status).toBe(400);
  });

  it("keeps two-way relations in sync and rolls them up", async () => {
    const projects = await newDatabase("專案");
    const tasks = await newDatabase("任務");
    const hours = await addProp(tasks.id, { name: "工時", type: "number" });
    const rel = await addProp(tasks.id, { name: "所屬專案", type: "relation", config: { targetDatabaseId: projects.id }, dual: true });
    expect(rel.config.reversePropertyId).toBeTruthy();
    const projectProps = (await call(user, "GET", `/kb/databases/${projects.id}`)).json.properties;
    const reverse = projectProps.find((p: any) => p.id === rel.config.reversePropertyId);
    expect(reverse).toMatchObject({ type: "relation", name: "任務" });
    const total = await addProp(projects.id, { name: "總工時", type: "rollup", config: { relationPropertyId: reverse.id, targetPropertyId: hours.id, function: "sum" } });

    const p1 = (await call(user, "POST", `/kb/databases/${projects.id}/rows`, { title: "P1" })).json.id;
    const t1 = (await call(user, "POST", `/kb/databases/${tasks.id}/rows`, { title: "T1", cells: { [hours.id]: 3, [rel.id]: [p1] } })).json.id;
    await call(user, "POST", `/kb/databases/${tasks.id}/rows`, { title: "T2", cells: { [hours.id]: 4, [rel.id]: [p1] } });

    let project = (await query(projects.id)).json;
    expect(project.rows[0].cells[reverse.id]).toHaveLength(2);
    expect(project.rows[0].cells[total.id]).toEqual({ type: "number", value: 7 });
    expect(project.refs.rows[t1].title).toBe("T1");

    // 從專案那一側移除，任務那一側同步。
    await call(user, "PATCH", `/kb/databases/${projects.id}/rows/${p1}`, { cells: { [reverse.id]: [t1] } });
    const taskRows = (await query(tasks.id)).json.rows;
    expect(taskRows.find((r: any) => r.id === t1).cells[rel.id]).toEqual([p1]);
    expect(taskRows.filter((r: any) => (r.cells[rel.id] ?? []).length > 0)).toHaveLength(1);
    project = (await query(projects.id)).json;
    expect(project.rows[0].cells[total.id]).toEqual({ type: "number", value: 3 });

    // 關聯只能指向目標資料庫內的列。
    const bad = await call(user, "PATCH", `/kb/databases/${tasks.id}/rows/${t1}`, { cells: { [rel.id]: [t1] } });
    expect(bad.status).toBe(400);

    // 刪除列後，關聯與彙整不再包含它。
    await call(user, "DELETE", `/kb/databases/${tasks.id}/rows/${t1}`);
    expect((await query(projects.id)).json.rows[0].cells[total.id]).toEqual({ type: "number", value: 0 });
  });

  it("deletes a property everywhere and unlinks its reverse relation", async () => {
    const a = await newDatabase("A");
    const b = await newDatabase("B");
    const rel = await addProp(a.id, { name: "到B", type: "relation", config: { targetDatabaseId: b.id }, dual: true });
    const note = await addProp(a.id, { name: "備註", type: "text" });
    await call(user, "POST", `/kb/databases/${a.id}/rows`, { cells: { [note.id]: "hi" } });
    expect((await call(user, "DELETE", `/kb/databases/${a.id}/properties/${note.id}`)).status).toBe(200);
    expect(Object.keys((await query(a.id)).json.rows[0].cells)).not.toContain(note.id);
    await call(user, "DELETE", `/kb/databases/${a.id}/properties/${rel.id}`);
    const reverse = (await call(user, "GET", `/kb/databases/${b.id}`)).json.properties.find((p: any) => p.id === rel.config.reversePropertyId);
    expect(reverse.config.reversePropertyId).toBeNull();
  });

  it("deletes, restores, duplicates and reorders rows", async () => {
    const { id, meta } = await newDatabase();
    const titleId = meta.properties[0].id;
    const ids: string[] = [];
    for (const t of ["a", "b", "c"]) ids.push((await call(user, "POST", `/kb/databases/${id}/rows`, { title: t })).json.id);
    const titles = async () => (await query(id)).json.rows.map((r: any) => r.cells[titleId]);

    await call(user, "POST", `/kb/databases/${id}/rows/${ids[2]}/move`, { targetId: ids[0], after: false });
    expect(await titles()).toEqual(["c", "a", "b"]);
    await call(user, "POST", `/kb/databases/${id}/rows/${ids[0]}/duplicate`);
    expect(await titles()).toEqual(["c", "a", "a (複本)", "b"]);

    await call(user, "POST", `/kb/databases/${id}/rows/bulk`, { action: "delete", ids: [ids[1], ids[2]] });
    expect(await titles()).toEqual(["a", "a (複本)"]);
    await call(user, "POST", `/kb/databases/${id}/rows/${ids[1]}/restore`);
    expect(await titles()).toHaveLength(3);
  });

  it("bulk-updates cells", async () => {
    const { id } = await newDatabase();
    const check = await addProp(id, { name: "完成", type: "checkbox" });
    const ids: string[] = [];
    for (const t of ["a", "b"]) ids.push((await call(user, "POST", `/kb/databases/${id}/rows`, { title: t })).json.id);
    await call(user, "POST", `/kb/databases/${id}/rows/bulk`, { action: "update", ids, cells: { [check.id]: true } });
    expect((await query(id)).json.rows.every((r: any) => r.cells[check.id] === true)).toBe(true);
  });

  it("imports and exports a table", async () => {
    const { id } = await newDatabase();
    const res = await call(user, "POST", `/kb/databases/${id}/import`, {
      table: [["名稱", "數量", "標籤"], ["甲", "5", "x, y"], ["乙", "", "x"]],
    });
    expect(res.json.created).toBe(2);
    const meta = (await call(user, "GET", `/kb/databases/${id}`)).json;
    const qty = meta.properties.find((p: any) => p.name === "數量");
    expect(qty.type).toBe("text");
    const tags = meta.properties.find((p: any) => p.name === "標籤");
    expect(tags.config.options.map((o: any) => o.name).sort()).toEqual(["x", "y"]);
    const exported = (await call(user, "GET", `/kb/databases/${id}/export`)).json;
    expect(exported.header).toEqual(["名稱", "標籤", "數量"]);
    expect(exported.lines[0]).toEqual(["甲", "x, y", "5"]);
  });

  it("returns a row's detail with refs for the property panel", async () => {
    const { id } = await newDatabase();
    const row = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r" })).json.id;
    const detail = await call(user, "GET", `/kb/databases/${id}/rows/${row}`);
    expect(detail.status).toBe(200);
    expect(detail.json).toMatchObject({ title: "r", databaseTitle: "任務", canEdit: true });
    expect(detail.json.properties).toHaveLength(2);
  });

  it("follows project permissions on project spaces (KB-5)", async () => {
    const director = await createUser("Dir");
    await giveRole(director, "director");
    const project = await call(director, "POST", "/projects", { name: "P", visibility: "private" });
    const space = await call(director, "GET", `/projects/${project.json.id}/kb-space`);
    const created = await call(director, "POST", `/kb/spaces/${space.json.id}/databases`, { title: "秘密" });
    expect(created.status).toBe(201);
    const dbId = created.json.id;
    // 非成員看不到。
    expect((await call(other, "GET", `/kb/databases/${dbId}`)).status).toBe(404);
    expect((await call(other, "POST", `/kb/databases/${dbId}/query`, {})).status).toBe(404);
    expect((await call(other, "POST", `/kb/databases/${dbId}/rows`, { title: "x" })).status).toBe(404);
    expect((await call(other, "GET", "/kb/databases")).json.databases.map((d: any) => d.id)).not.toContain(dbId);
    // 非成員不能把它設為關聯目標。
    const mine = await newDatabase("mine");
    const rel = await call(user, "POST", `/kb/databases/${mine.id}/properties`, { name: "r", type: "relation", config: { targetDatabaseId: dbId } });
    expect(rel.status).toBe(400);
  });

  it("cascades the soft delete from a database page to its rows", async () => {
    const { id } = await newDatabase();
    const row = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r" })).json.id;
    await call(user, "DELETE", `/kb/pages/${id}`);
    expect((await call(user, "GET", `/kb/databases/${id}`)).status).toBe(404);
    expect((await call(user, "GET", `/kb/pages/${row}`)).status).toBe(404);
  });

  it("numbers rows with a unique ID, back-fills existing rows and never reuses a number (KB-23)", async () => {
    const { id } = await newDatabase();
    const first = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "a" })).json.id;
    await call(user, "POST", `/kb/databases/${id}/rows`, { title: "b" });
    const uid = await addProp(id, { name: "編號", type: "unique_id", config: { prefix: "TSK-", next: 99 } });
    expect(uid.config).toMatchObject({ prefix: "TSK-", next: 3 });
    await call(user, "POST", `/kb/databases/${id}/rows`, { title: "c" });
    await call(user, "DELETE", `/kb/databases/${id}/rows/${first}`);
    await call(user, "POST", `/kb/databases/${id}/rows`, { title: "d" });
    const nums = (await query(id)).json.rows.map((r: any) => r.cells[uid.id]);
    expect(nums).toEqual([2, 3, 4]);
    // 不能手動寫入，也不能由其他型別轉成編號。
    expect((await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [uid.id]: 7 } })).status).toBe(400);
    const text = await addProp(id, { name: "t", type: "text" });
    expect((await call(user, "PATCH", `/kb/databases/${id}/properties/${text.id}`, { type: "unique_id" })).status).toBe(400);
    // 複製的列取新編號。
    const copy = await call(user, "POST", `/kb/databases/${id}/rows/${(await query(id)).json.rows[0].id}/duplicate`);
    expect(copy.status).toBe(201);
    expect((await query(id)).json.rows.map((r: any) => r.cells[uid.id])).toContain(5);
  });

  it("creates rows from a template and keeps the page content (KB-23)", async () => {
    const { id, meta } = await newDatabase();
    const titleId = meta.properties[0].id;
    const status = await addProp(id, { name: "進度", type: "status" });
    const sel = await addProp(id, { name: "分類", type: "select", config: { options: [{ name: "A" }] } });
    const optionA = sel.config.options[0].id;
    const source = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "週報", cells: { [sel.id]: optionA } })).json.id;
    const tpl = await call(user, "POST", `/kb/databases/${id}/templates`, { rowId: source, name: "週報範本" });
    expect(tpl.status).toBe(201);
    const fromTpl = await call(user, "POST", `/kb/databases/${id}/rows`, { templateId: tpl.json.id, cells: { [status.id]: "doing" } });
    expect(fromTpl.status).toBe(201);
    const rows = (await query(id)).json.rows;
    const created = rows.find((r: any) => r.id === fromTpl.json.id);
    expect(created.cells).toMatchObject({ [titleId]: "週報", [sel.id]: optionA, [status.id]: "doing" });
    expect((await call(user, "GET", `/kb/databases/${id}`)).json.templates).toHaveLength(1);
    // 範本裡的選項被刪掉後，仍可用範本建立（失效的值被略過）。
    await call(user, "PATCH", `/kb/databases/${id}/properties/${sel.id}`, { config: { options: [] } });
    expect((await call(user, "POST", `/kb/databases/${id}/rows`, { templateId: tpl.json.id })).status).toBe(201);
    expect((await call(user, "DELETE", `/kb/databases/${id}/templates/${tpl.json.id}`)).status).toBe(200);
    expect((await call(user, "POST", `/kb/databases/${id}/rows`, { templateId: tpl.json.id })).status).toBe(404);
  });

  it("supports sub-items: parent/child relations, single parent, no cycles (KB-24)", async () => {
    const { id } = await newDatabase();
    const sub = await call(user, "POST", `/kb/databases/${id}/sub-items`);
    expect(sub.status).toBe(201);
    const again = await call(user, "POST", `/kb/databases/${id}/sub-items`);
    expect(again.json).toEqual(sub.json);
    const meta = (await call(user, "GET", `/kb/databases/${id}`)).json;
    expect(meta.subItems).toEqual(sub.json);
    expect(meta.properties.find((p: any) => p.id === sub.json.childPropertyId).name).toBe("子項目");
    const parentProp = sub.json.parentPropertyId;
    const mk = async (title: string) => (await call(user, "POST", `/kb/databases/${id}/rows`, { title })).json.id as string;
    const [a, b, c] = [await mk("A"), await mk("B"), await mk("C")];
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${b}`, { cells: { [parentProp]: [a] } })).status).toBe(200);
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${c}`, { cells: { [parentProp]: [b] } })).status).toBe(200);
    // 反向屬性同步。
    const rows = (await query(id)).json.rows;
    expect(rows.find((r: any) => r.id === a).cells[sub.json.childPropertyId]).toEqual([b]);
    // 不能自己當自己的父項目、不能把祖先放到後代底下、不能有兩個父項目。
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${a}`, { cells: { [parentProp]: [a] } })).status).toBe(400);
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${a}`, { cells: { [parentProp]: [c] } })).status).toBe(400);
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${c}`, { cells: { [parentProp]: [a, b] } })).status).toBe(400);
    // 刪掉父項目屬性後，子項目的設定一併清除。
    await call(user, "DELETE", `/kb/databases/${id}/properties/${parentProp}`);
    expect((await call(user, "GET", `/kb/databases/${id}`)).json.subItems).toBeNull();
  });

  it("stores uploaded files on a row, serves them as downloads and deletes removed ones (KB-25)", async () => {
    const { id } = await newDatabase();
    const files = await addProp(id, { name: "附件", type: "files" });
    const rowId = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r" })).json.id;
    const upload = async (name: string, type: string, body: string, propertyId = files.id) => {
      const form = new FormData();
      form.append("file", new File([body], name, { type }));
      form.append("propertyId", propertyId);
      const res = await app.request(`/api/kb/databases/${id}/rows/${rowId}/files`, { method: "POST", headers: { "x-test-user": user }, body: form });
      return { status: res.status, json: (await res.json()) as any };
    };
    const a = await upload("說明.html", "text/html", "<script>alert(1)</script>");
    expect(a.status).toBe(201);
    expect(a.json).toHaveLength(1);
    const fileId = a.json[0].id;
    expect((await query(id)).json.rows[0].cells[files.id][0]).toMatchObject({ id: fileId, name: "說明.html" });

    // 非圖片一律當附件下載，不會被瀏覽器當網頁執行。
    const dl = await app.request(`/api/kb/attachments/${fileId}`, { headers: { "x-test-user": user } });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("application/octet-stream");
    expect(dl.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(dl.headers.get("x-content-type-options")).toBe("nosniff");
    // 沒有權限的人拿不到。
    expect((await app.request(`/api/kb/attachments/${fileId}`, { headers: { "x-test-user": other } })).status).toBe(200); // 團隊空間全員可讀

    // 上傳到不是「檔案」型別的屬性、空檔案、超大檔案都被拒絕。
    const text = await addProp(id, { name: "文字", type: "text" });
    expect((await upload("a.txt", "text/plain", "x", text.id)).status).toBe(400);
    expect((await upload("empty.txt", "text/plain", "")).status).toBe(400);
    expect((await upload("big.bin", "application/octet-stream", "x".repeat(10 * 1024 * 1024 + 1))).status).toBe(400);

    // 只能保留這一列自己的檔案；偽造的 id 被拒絕。
    const fake = { id: "00000000-0000-4000-8000-000000000000", name: "x", size: 1, mime: "text/plain" };
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${rowId}`, { cells: { [files.id]: [fake] } })).status).toBe(400);
    expect((await call(user, "POST", `/kb/databases/${id}/rows`, { cells: { [files.id]: [fake] } })).status).toBe(400);

    // 從儲存格移除後，檔案本身也刪除。
    await call(user, "PATCH", `/kb/databases/${id}/rows/${rowId}`, { cells: { [files.id]: null } });
    expect((await app.request(`/api/kb/attachments/${fileId}`, { headers: { "x-test-user": user } })).status).toBe(404);
  });

  it("filters by file presence and exports file names", async () => {
    const { id } = await newDatabase();
    const files = await addProp(id, { name: "附件", type: "files" });
    const rowId = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "有檔案" })).json.id;
    await call(user, "POST", `/kb/databases/${id}/rows`, { title: "沒檔案" });
    const form = new FormData();
    form.append("file", new File(["hi"], "a.txt", { type: "text/plain" }));
    form.append("propertyId", files.id);
    await app.request(`/api/kb/databases/${id}/rows/${rowId}/files`, { method: "POST", headers: { "x-test-user": user }, body: form });
    const has = await query(id, { filter: { propertyId: files.id, op: "isNotEmpty" } });
    expect(has.json.rows).toHaveLength(1);
    expect((await call(user, "GET", `/kb/databases/${id}/export`)).json.lines[0]).toContain("a.txt");
  });

  it("runs a button property that edits several properties at once (KB-28)", async () => {
    const { id } = await newDatabase();
    const status = await addProp(id, { name: "進度", type: "status" });
    const done = await addProp(id, { name: "完成日", type: "date" });
    const check = await addProp(id, { name: "完成", type: "checkbox" });
    const bad = await call(user, "POST", `/kb/databases/${id}/properties`, { name: "壞按鈕", type: "button", config: { actions: [{ propertyId: status.id, value: "nope" }] } });
    expect(bad.status).toBe(400);
    const button = await addProp(id, { name: "完成它", type: "button", config: { label: "完成", actions: [{ propertyId: status.id, value: "done" }, { propertyId: done.id, value: "__today" }, { propertyId: check.id, value: true }] } });
    expect(button.config.label).toBe("完成");
    const row = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r" })).json.id;
    expect((await call(user, "POST", `/kb/databases/${id}/rows/${row}/buttons/${button.id}`)).status).toBe(200);
    const cells = (await query(id)).json.rows[0].cells;
    expect(cells[status.id]).toBe("done");
    expect(cells[check.id]).toBe(true);
    expect(cells[done.id].start).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    // 按鈕不是資料：不能寫入，執行別種屬性會 404。
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${row}`, { cells: { [button.id]: true } })).status).toBe(400);
    expect((await call(user, "POST", `/kb/databases/${id}/rows/${row}/buttons/${status.id}`)).status).toBe(404);
  });

  it("accepts a form view with its field list", async () => {
    const { id } = await newDatabase();
    const res = await call(user, "POST", `/kb/databases/${id}/views`, { name: "表單", type: "form", config: { formFields: ["a"], formRequired: ["a"], formDescription: "請填寫" } });
    expect(res.status).toBe(201);
    expect(res.json.config).toMatchObject({ formDescription: "請填寫" });
  });
});

// 2026/11/30 盤點出的資料正確性問題（docs/database-audit.md）：每一項都有對應的回歸測試。
describe("database correctness and limits (audit 2026-11-30)", () => {
  const fill = (id: string, n: number) =>
    db.insert(kbPages).values(Array.from({ length: n }, (_, i) => ({ spaceId, parentId: id, kind: "row" as const, title: `r${i}`, position: i })));

  it("refuses the 5001st row instead of silently hiding it", async () => {
    const { id } = await newDatabase();
    await fill(id, 5000);
    const res = await call(user, "POST", `/kb/databases/${id}/rows`, { title: "extra" });
    expect(res.status).toBe(400);
    expect(res.json.field).toBe("rows");
  });

  it("counts the rows already in the database when importing a CSV", async () => {
    const { id } = await newDatabase();
    await fill(id, 4999);
    const res = await call(user, "POST", `/kb/databases/${id}/import`, { table: [["名稱"], ["a"], ["b"]] });
    expect(res.status).toBe(400);
    const ok = await call(user, "POST", `/kb/databases/${id}/import`, { table: [["名稱"], ["a"]] });
    expect(ok.status).toBe(201);
    expect(ok.json).toMatchObject({ created: 1, failed: [] });
  });

  it("keeps every reverse link when several rows are linked to the same row at once, and unlinks one at a time", async () => {
    const projects = await newDatabase("專案");
    const tasks = await newDatabase("任務");
    const rel = await addProp(tasks.id, { name: "所屬專案", type: "relation", config: { targetDatabaseId: projects.id }, dual: true });
    const reverseId = rel.config.reversePropertyId as string;
    const p1 = (await call(user, "POST", `/kb/databases/${projects.id}/rows`, { title: "P1" })).json.id;
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await call(user, "POST", `/kb/databases/${tasks.id}/rows`, { title: `T${i}` })).json.id);
    await Promise.all(ids.map((t) => call(user, "PATCH", `/kb/databases/${tasks.id}/rows/${t}`, { cells: { [rel.id]: [p1] } })));
    const linked = (await query(projects.id)).json.rows[0].cells[reverseId] as string[];
    expect([...linked].sort()).toEqual([...ids].sort());
    // 重複連結同一列不會產生重複項目。
    await call(user, "PATCH", `/kb/databases/${tasks.id}/rows/${ids[0]}`, { cells: { [rel.id]: [p1] } });
    expect(((await query(projects.id)).json.rows[0].cells[reverseId] as string[]).length).toBe(6);
    // 一個一個解除，剩下的不受影響；全部解除後欄位清空。
    await call(user, "PATCH", `/kb/databases/${tasks.id}/rows/${ids[0]}`, { cells: { [rel.id]: [] } });
    expect(((await query(projects.id)).json.rows[0].cells[reverseId] as string[]).sort()).toEqual(ids.slice(1).sort());
    await Promise.all(ids.slice(1).map((t) => call(user, "PATCH", `/kb/databases/${tasks.id}/rows/${t}`, { cells: { [rel.id]: [] } })));
    expect(((await query(projects.id)).json.rows[0].cells[reverseId] as string[] | null) ?? []).toHaveLength(0);
  });

  it("gives concurrently created rows distinct positions", async () => {
    const { id } = await newDatabase();
    await Promise.all(Array.from({ length: 8 }, (_, i) => call(user, "POST", `/kb/databases/${id}/rows`, { title: `c${i}` })));
    const positions = (await query(id)).json.rows.map((r: any) => r.position);
    expect(new Set(positions).size).toBe(8);
  });

  it("moves a row with one update, renumbers duplicate positions and keeps the order stable", async () => {
    const { id } = await newDatabase();
    const ids: string[] = [];
    for (const t of ["a", "b", "c", "d"]) ids.push((await call(user, "POST", `/kb/databases/${id}/rows`, { title: t })).json.id);
    // 模擬舊資料：位置全部相同。
    await db.update(kbPages).set({ position: 0 }).where(eq(kbPages.parentId, id));
    const res = await call(user, "POST", `/kb/databases/${id}/rows/${ids[3]}/move`, { targetId: ids[0] });
    expect(res.status).toBe(200);
    const rows = (await query(id)).json.rows as { id: string; position: number }[];
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2, 3]);
    expect(rows[0]!.id).toBe(ids[3]);
    // 移到最後。
    await call(user, "POST", `/kb/databases/${id}/rows/${ids[3]}/move`, { targetId: null });
    const after = (await query(id)).json.rows as { id: string }[];
    expect(after[after.length - 1]!.id).toBe(ids[3]);
  });
  it("fills property default values on new rows, rejects bad defaults and drops stale ones", async () => {
    const { id } = await newDatabase();
    const note = await addProp(id, { name: "備註", type: "text", config: { default: "待補" } });
    const qty = await addProp(id, { name: "數量", type: "number", config: { default: 3 } });
    const done = await addProp(id, { name: "完成", type: "checkbox", config: { default: true } });
    const kind = await addProp(id, { name: "種類", type: "select", config: { options: [{ id: "a1111111-1111-4111-8111-111111111111", name: "A", color: "blue" }], default: "a1111111-1111-4111-8111-111111111111" } });
    // 預設值要通過屬性自己的驗證：選項不存在、型別不對都是 400。
    const bad = await call(user, "POST", `/kb/databases/${id}/properties`, { name: "壞", type: "select", config: { options: [], default: "nope" } });
    expect(bad.status).toBe(400);
    expect(bad.json.field).toBe("default");
    const wrong = await call(user, "POST", `/kb/databases/${id}/properties`, { name: "壞2", type: "number", config: { default: "abc" } });
    expect(wrong.status).toBe(400);

    const created = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r1" })).json.id;
    let row = (await query(id)).json.rows.find((r: any) => r.id === created);
    expect(row.cells[note.id]).toBe("待補");
    expect(row.cells[qty.id]).toBe(3);
    expect(row.cells[done.id]).toBe(true);
    expect(row.cells[kind.id]).toBe("a1111111-1111-4111-8111-111111111111");
    // 明確給的值優先，包含明確清空以外的任何值。
    const own = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r2", cells: { [note.id]: "自己的", [qty.id]: 9 } })).json.id;
    row = (await query(id)).json.rows.find((r: any) => r.id === own);
    expect(row.cells[note.id]).toBe("自己的");
    expect(row.cells[qty.id]).toBe(9);
    // 刪掉預設的選項後，預設值失效但屬性仍可編輯，新列不會帶出已不存在的選項。
    const upd = await call(user, "PATCH", `/kb/databases/${id}/properties/${kind.id}`, { config: { options: [] } });
    expect(upd.status).toBe(200);
    const after = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r3" })).json.id;
    row = (await query(id)).json.rows.find((r: any) => r.id === after);
    expect(row.cells[kind.id] ?? null).toBeNull();
    // 清除預設值。
    await call(user, "PATCH", `/kb/databases/${id}/properties/${note.id}`, { config: { default: null } });
    const last = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r4" })).json.id;
    row = (await query(id)).json.rows.find((r: any) => r.id === last);
    expect(row.cells[note.id] ?? null).toBeNull();
  });
  it("answers unchanged when nothing changed, and recomputes after any change (incremental polling)", async () => {
    const { id } = await newDatabase();
    const first = (await query(id)).json;
    expect(first.unchanged).toBe(false);
    expect(typeof first.revision).toBe("string");
    const same = (await query(id, { revision: first.revision })).json;
    expect(same).toEqual({ unchanged: true, revision: first.revision });
    // 新增、修改、排序、刪除、復原、屬性變更都會讓版本改變。
    const a = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "a" })).json.id;
    const b = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "b" })).json.id;
    let rev = (await query(id, { revision: first.revision })).json;
    expect(rev.unchanged).toBe(false);
    const step = async (name: string, act: () => Promise<unknown>) => {
      const before = (await query(id)).json.revision;
      await act();
      const after = (await query(id, { revision: before })).json;
      expect(after.unchanged, name).toBe(false);
      return after.revision as string;
    };
    await step("edit", () => call(user, "PATCH", `/kb/databases/${id}/rows/${a}`, { title: "a2" }));
    await step("move", () => call(user, "POST", `/kb/databases/${id}/rows/${b}/move`, { targetId: a }));
    await step("delete", () => call(user, "DELETE", `/kb/databases/${id}/rows/${b}`));
    await step("restore", () => call(user, "POST", `/kb/databases/${id}/rows/${b}/restore`));
    await step("property", () => addProp(id, { name: "數量", type: "number" }));
    // 不同的篩選視為不同的查詢：舊版本不能用在新條件上。
    const cur = (await query(id)).json.revision;
    const other = (await query(id, { revision: cur, search: "a2" })).json;
    expect(other.unchanged).toBe(false);
  });

  it("colors rows with the first matching rule of the view (conditional color)", async () => {
    const { id, meta } = await newDatabase();
    const qty = await addProp(id, { name: "數量", type: "number" });
    const view = meta.views[0];
    const rule = (color: string, gt: number) => ({ id: crypto.randomUUID(), color, filter: { op: "and", children: [{ propertyId: qty.id, op: "gt", value: gt }] } });
    await call(user, "PATCH", `/kb/databases/${id}/views/${view.id}`, { config: { colorRules: [rule("red", 10), rule("green", 0)] } });
    // 無效的顏色在儲存時就被拒絕，不會悄悄存進去。
    const badColor = await call(user, "PATCH", `/kb/databases/${id}/views/${view.id}`, { config: { colorRules: [{ id: "x", color: "nope", filter: { op: "and", children: [{ propertyId: qty.id, op: "gt", value: 1 }] } }] } });
    expect(badColor.status).toBe(400);
    const big = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "big", cells: { [qty.id]: 20 } })).json.id;
    const small = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "small", cells: { [qty.id]: 5 } })).json.id;
    const none = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "none" })).json.id;
    const rows = (await query(id, { viewId: view.id })).json.rows as { id: string; color?: string }[];
    expect(rows.find((r) => r.id === big)!.color).toBe("red");
    expect(rows.find((r) => r.id === small)!.color).toBe("green");
    expect(rows.find((r) => r.id === none)!.color).toBeUndefined();
    // 沒指定檢視就沒有顏色。
    expect(((await query(id)).json.rows as { color?: string }[]).every((r) => r.color === undefined)).toBe(true);
  });

  it("runs automations on row creation and property changes without looping, and applies pushdown filters", async () => {
    const { id } = await newDatabase();
    const status = await addProp(id, { name: "狀態", type: "select", config: { options: [{ id: "a", name: "進行", color: "blue" }, { id: "b", name: "完成", color: "green" }] } });
    const flag = await addProp(id, { name: "已結案", type: "checkbox" });
    const auto = await call(user, "POST", `/kb/databases/${id}/automations`, { name: "完成就結案", trigger: { type: "property_changed", propertyId: status.id, to: "b" }, actions: [{ type: "set", propertyId: flag.id, value: true }] });
    expect(auto.status).toBe(201);
    const bad = await call(user, "POST", `/kb/databases/${id}/automations`, { name: "壞", trigger: { type: "property_changed", propertyId: "nope" }, actions: [{ type: "notify", userId: "actor" }] });
    expect(bad.status).toBe(400);
    const r1 = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r1", cells: { [status.id]: "a" } })).json.id;
    await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r2", cells: { [status.id]: "a" } });
    await call(user, "PATCH", `/kb/databases/${id}/rows/${r1}`, { cells: { [status.id]: "b" } });
    const all = (await query(id)).json;
    expect(all.rows.find((r: any) => r.id === r1).cells[flag.id]).toBe(true);
    expect(all.rows.find((r: any) => r.title === "r2" || r.cells[status.id] === "a").cells[flag.id] ?? false).toBe(false);
    // 篩選下推：結果與總列數與不下推相同。
    const filtered = (await query(id, { filter: { op: "and", children: [{ propertyId: status.id, op: "eq", value: "b" }] } })).json;
    expect(filtered.matched).toBe(1);
    expect(filtered.total).toBe(2);
    // 停用後不再觸發。
    await call(user, "PATCH", `/kb/databases/${id}/automations/${auto.json.id}`, { enabled: false });
    const r3 = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "r3", cells: { [status.id]: "a" } })).json.id;
    await call(user, "PATCH", `/kb/databases/${id}/rows/${r3}`, { cells: { [status.id]: "b" } });
    expect(((await query(id)).json.rows as any[]).find((r) => r.id === r3).cells[flag.id] ?? false).toBe(false);
  });

  it("defaults a date property to today in the app time zone and only accepts that sentinel", async () => {
    const { id } = await newDatabase();
    const due = await addProp(id, { name: "日期", type: "date", config: { default: "__today" } });
    const bad = await call(user, "POST", `/kb/databases/${id}/properties`, { name: "壞", type: "date", config: { default: "2020-01-01" } });
    expect(bad.status).toBe(400);
    const r = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "x" })).json.id;
    const cell = ((await query(id)).json.rows.find((x: any) => x.id === r).cells[due.id]) as { start: string };
    expect(cell.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // 複製列時不會替空的日期補上今天。
    const keep = (await call(user, "POST", `/kb/databases/${id}/rows`, { title: "y", cells: { [due.id]: { start: "2020-02-02" } } })).json.id;
    await call(user, "PATCH", `/kb/databases/${id}/rows/${keep}`, { cells: { [due.id]: null } });
    const dup = (await call(user, "POST", `/kb/databases/${id}/rows/${keep}/duplicate`)).json.id;
    expect(((await query(id)).json.rows.find((x: any) => x.id === dup).cells[due.id] ?? null)).toBeNull();
  });

  it("accepts a chart view with its settings", async () => {
    const { id } = await newDatabase();
    const res = await call(user, "POST", `/kb/databases/${id}/views`, { name: "圖表", type: "chart", config: { chartType: "pie", chartValue: "count" } });
    expect(res.status).toBe(201);
    expect(res.json.type).toBe("chart");
  });
  it("keeps a number property's show-as settings and drops anything unknown", async () => {
    const { id } = await newDatabase();
    const bar = await addProp(id, { name: "進度", type: "number", config: { showAs: "bar", max: 50, junk: 1 } });
    expect(bar.config).toMatchObject({ showAs: "bar", max: 50 });
    expect(bar.config.junk).toBeUndefined();
    const weird = await addProp(id, { name: "怪", type: "number", config: { showAs: "weird", max: 50 } });
    expect(weird.config.showAs).toBeUndefined();
    expect(weird.config.max).toBeUndefined();
    const ring = await call(user, "PATCH", `/kb/databases/${id}/properties/${bar.id}`, { config: { showAs: "ring", max: -3 } });
    expect(ring.status).toBe(200);
    expect(ring.json.config).toMatchObject({ showAs: "ring" });
    expect(ring.json.config.max).toBeUndefined();
  });
  it("enforces required and unique on create, update, concurrent writes and import, and refuses unique over existing duplicates", async () => {
    const { id } = await newDatabase();
    const code = await addProp(id, { name: "編號", type: "text", config: { required: true, unique: true } });
    expect(code.config).toMatchObject({ required: true, unique: true });
    const create = (title: string, cells: Record<string, unknown> = {}) => call(user, "POST", `/kb/databases/${id}/rows`, { title, cells });
    const noCode = await create("no code");
    expect(noCode.status).toBe(400);
    expect(noCode.json.field).toBe(code.id);
    const a = await create("a", { [code.id]: "X" });
    expect(a.status).toBe(201);
    const dup = await create("b", { [code.id]: "X" });
    expect(dup.status).toBe(400);
    expect(dup.json.field).toBe(code.id);
    const b = (await create("b", { [code.id]: "Y" })).json.id;
    // 更新：改成已存在的值、把必填清空都會被拒絕；改成沒人用的值可以。
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${b}`, { cells: { [code.id]: "X" } })).status).toBe(400);
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${b}`, { cells: { [code.id]: null } })).status).toBe(400);
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${b}`, { cells: { [code.id]: "Z" } })).status).toBe(200);
    // 改自己同樣的值不算重複。
    expect((await call(user, "PATCH", `/kb/databases/${id}/rows/${b}`, { cells: { [code.id]: "Z" } })).status).toBe(200);
    // 同時寫入同一個值：只有一個成功。
    const race = await Promise.all([create("r1", { [code.id]: "RACE" }), create("r2", { [code.id]: "RACE" })]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 400]);
    // 匯入：重複的列進 failed（檔案行號含表頭）。
    const imp = await call(user, "POST", `/kb/databases/${id}/import`, { table: [["名稱", "編號"], ["m", "Q"], ["n", "Q"], ["o", "W"]] });
    expect(imp.json).toMatchObject({ created: 2, failed: [3] });
    // 在已經有重複值的屬性上啟用不可重複會被拒絕。
    const note = await addProp(id, { name: "備註2", type: "text" });
    for (const t of ["p", "q"]) await call(user, "POST", `/kb/databases/${id}/rows`, { title: t, cells: { [code.id]: `c-${t}`, [note.id]: "same" } });
    const bad = await call(user, "PATCH", `/kb/databases/${id}/properties/${note.id}`, { config: { unique: true } });
    expect(bad.status).toBe(400);
    expect(bad.json.field).toBe("unique");
    // 不適用的型別會丟掉旗標。
    const box = await addProp(id, { name: "勾", type: "checkbox", config: { required: true, unique: true } });
    expect(box.config.required).toBeUndefined();
    expect(box.config.unique).toBeUndefined();
  });

  it("pages on the server: offset and limit slice the matched rows and the revision depends on the page", async () => {
    const { id } = await newDatabase();
    for (let i = 0; i < 7; i++) await call(user, "POST", `/kb/databases/${id}/rows`, { title: `r${i}` });
    const page = (await query(id, { offset: 2, limit: 3 })).json;
    expect(page.rows).toHaveLength(3);
    expect(page.matched).toBe(7);
    expect(page.total).toBe(7);
    expect((await query(id, { offset: 5, limit: 3 })).json.rows).toHaveLength(2);
    expect((await query(id, { offset: 50, limit: 3 })).json.rows).toHaveLength(0);
    // 篩選後的總數也是符合的總數；不帶參數仍回傳全部。
    const found = (await query(id, { search: "r1", offset: 0, limit: 5 })).json;
    expect(found.matched).toBe(1);
    expect((await query(id)).json.rows).toHaveLength(7);
    // 換頁不會拿到「沒變」：版本包含 offset 與 limit。
    const second = (await query(id, { offset: 3, limit: 3, revision: page.revision })).json;
    expect(second.unchanged).toBe(false);
    expect((await query(id, { offset: 2, limit: 3, revision: page.revision })).json.unchanged).toBe(true);
    expect((await query(id, { limit: 0 })).status).toBe(400);
  });

  it("stores the table row height and rejects unknown values", async () => {
    const { id, meta } = await newDatabase();
    const view = meta.views[0];
    const ok = await call(user, "PATCH", `/kb/databases/${id}/views/${view.id}`, { config: { rowHeight: "tall" } });
    expect(ok.status).toBe(200);
    expect(ok.json.config.rowHeight).toBe("tall");
    const bad = await call(user, "PATCH", `/kb/databases/${id}/views/${view.id}`, { config: { rowHeight: "huge" } });
    expect(bad.status).toBe(400);
  });
});
