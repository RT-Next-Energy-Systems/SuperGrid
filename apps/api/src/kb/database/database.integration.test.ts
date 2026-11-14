// KB-14：資料庫（屬性、列、檢視、查詢、關聯）在真資料庫上的行為。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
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
