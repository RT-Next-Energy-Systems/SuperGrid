// 資料庫 API（KB-14、ADR 0015）。權限：看得到空間即可讀；可編輯空間才可寫（KB-5）。
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../../auth/middleware.js";
import type { Db } from "../../db/client.js";
import { attachments, kbSpaces } from "../../db/schema-kb.js";
import { type SQL, eq, sql } from "drizzle-orm";
import { localDate } from "../../dates.js";
import { parseBody, respond, uuidParam } from "../../http.js";
import { createAttachmentStore, isFileUpload } from "../../storage.js";
import { pageWithAccess, spaceAccess } from "../service.js";
import { createAutomation, deleteAutomation, listAutomations, setAutomationEnabled, setTemplateRecurrence } from "./automations.js";
import type { FilterNode } from "./query.js";
import {
  addFileToRow,
  runButton,
  convertPageToDatabase,
  createDatabase,
  createTemplate,
  deleteTemplate,
  enableSubItems,
  listTemplates,
  subItemsOf,
  createProperty,
  createRow,
  createView,
  databaseWithAccess,
  deleteProperty,
  deleteRows,
  deleteView,
  duplicateRow,
  duplicateView,
  exportTable,
  importTable,
  listDatabases,
  listViews,
  loadProps,
  moveRow,
  queryDatabase,
  reorderProperties,
  reorderViews,
  restoreRows,
  rowDetail,
  rowWithAccess,
  updateProperty,
  updateRow,
  updateView,
  viewOf,
} from "./service.js";
import { ROLLUP_FUNCTIONS } from "./types.js";
import { kbPages } from "../../db/schema-kb.js";

const FILTER_OPS = [
  "eq", "neq", "gt", "gte", "lt", "lte", "contains", "ncontains", "startsWith", "endsWith",
  "isEmpty", "isNotEmpty", "before", "after", "onOrBefore", "onOrAfter", "any", "none", "isWithin",
] as const;

const filterNode: z.ZodType<FilterNode> = z.lazy(() =>
  z.union([
    z.object({ op: z.enum(["and", "or"]), children: z.array(filterNode).max(50) }),
    z.object({ propertyId: z.string().max(64), op: z.enum(FILTER_OPS), value: z.unknown().optional() }),
  ]),
);
const sortSpec = z.object({ propertyId: z.string().max(64), direction: z.enum(["asc", "desc"]) });

// 檢視設定：只保留已知欄位，避免任意 JSON 塞進資料庫。
const viewConfig = z.object({
  filter: filterNode.optional(),
  sorts: z.array(sortSpec).max(10).optional(),
  group: z
    .object({
      propertyId: z.string().max(64),
      sort: z.enum(["manual", "asc", "desc"]).default("manual"),
      hideEmpty: z.boolean().default(false),
      hiddenGroups: z.array(z.string().max(64)).max(200).default([]),
    })
    .nullish(),
  hidden: z.array(z.string().max(64)).max(200).optional(),
  order: z.array(z.string().max(64)).max(200).optional(),
  widths: z.record(z.string().max(64), z.number().min(40).max(1200)).optional(),
  wrap: z.boolean().optional(),
  frozen: z.number().int().min(0).max(3).optional(),
  calcs: z.record(z.string().max(64), z.string().max(30)).optional(),
  dateProperty: z.string().max(64).nullish(),
  cardPreview: z.string().max(64).nullish(),
  cardSize: z.enum(["small", "medium", "large"]).optional(),
  showRowNumbers: z.boolean().optional(),
  subItems: z.boolean().optional(),
  formFields: z.array(z.string().max(64)).max(100).optional(),
  formRequired: z.array(z.string().max(64)).max(100).optional(),
  formDescription: z.string().max(2000).optional(),
  calendarMode: z.enum(["month", "week"]).optional(),
  dependencyProperty: z.string().max(64).nullish(),
  timelineZoom: z.enum(["day", "week", "month", "quarter", "year"]).optional(),
  endProperty: z.string().max(64).nullish(),
  // 條件式列色彩：由上而下第一條符合的規則決定顏色（最多 10 條）；顏色不含 default（沒有顏色就是沒有規則）。
  colorRules: z
    .array(
      z.object({
        id: z.string().max(64),
        propertyId: z.string().max(64).nullish(),
        color: z.enum(["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]),
        filter: z.object({ op: z.enum(["and", "or"]), children: z.array(filterNode).min(1).max(50) }),
      }),
    )
    .max(10)
    .optional(),
  subGroup: z.string().max(64).nullish(),
  chartType: z.enum(["bar", "line", "pie"]).optional(),
  chartValue: z.string().max(100).optional(),
  rowHeight: z.enum(["compact", "normal", "tall"]).optional(),
  openAs: z.enum(["side", "center", "page"]).optional(),
  locked: z.boolean().optional(),
  ownerId: z.uuid().optional(),
});

const rowInput = z.object({ title: z.string().max(500).optional(), cells: z.record(z.string(), z.unknown()).optional(), icon: z.string().max(16).nullable().optional() });
const ids = z.array(z.uuid()).min(1).max(500);

export function databaseRoutes(db: Db, timezone: string, dataDir = "./data") {
  const store = createAttachmentStore(dataDir);
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }) => ({ id: c.get("user").id as string, access: c.get("access") });
  const notFound = (c: any) => c.json({ error: "not_found" }, 404);
  const forbidden = (c: any) => c.json({ error: "tab_forbidden", tab: "kb" }, 403);

  async function load(c: any, edit: boolean) {
    const id = uuidParam.safeParse(c.req.param("databaseId"));
    if (!id.success) return { res: notFound(c) };
    const found = await databaseWithAccess(db, id.data, actor(c));
    if (!found) return { res: notFound(c) };
    if (edit && !found.access.canEdit) return { res: forbidden(c) };
    return { found };
  }

  app.post("/kb/spaces/:spaceId/databases", async (c) => {
    const id = uuidParam.safeParse(c.req.param("spaceId"));
    const [space] = id.success ? await db.select().from(kbSpaces).where(eq(kbSpaces.id, id.data)) : [];
    if (!space || !(await spaceAccess(db, space, actor(c))).canView) return notFound(c);
    if (!(await spaceAccess(db, space, actor(c))).canEdit) return forbidden(c);
    const input = await parseBody(c, z.object({ title: z.string().trim().max(200).default(""), parentId: z.uuid().nullable().default(null) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createDatabase(db, actor(c), space, input), 201);
  });

  // KB-37：空白頁轉成資料庫。
  app.post("/kb/pages/:pageId/to-database", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return notFound(c);
    if (!p.access.canEdit) return forbidden(c);
    const input = await parseBody(c, z.object({ type: z.enum(["table", "board", "list", "gallery", "calendar", "timeline", "form"]).default("table") }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await convertPageToDatabase(db, p.page, input.type));
  });

  app.get("/kb/databases", async (c) => c.json({ databases: await listDatabases(db, actor(c)) }));

  app.get("/kb/databases/:databaseId", async (c) => {
    const { found, res } = await load(c, false);
    if (!found) return res;
    const [properties, views, templates] = await Promise.all([loadProps(db, found.page.id), listViews(db, found.page.id), listTemplates(db, found.page.id)]);
    return c.json({
      id: found.page.id,
      title: found.page.title,
      icon: found.page.icon,
      // 資料庫說明（Notion 的 description）：存在資料庫頁面的 cells，與 subItems 同處。
      description: (found.page.cells as { description?: string }).description ?? "",
      spaceId: found.space.id,
      projectId: found.space.projectId,
      canEdit: found.access.canEdit,
      properties,
      templates,
      subItems: subItemsOf(found.page),
      // 個人檢視只給建立的人看。
      views: views.filter((v) => !(v.config as { ownerId?: string }).ownerId || (v.config as { ownerId?: string }).ownerId === actor(c).id).map((v) => ({ id: v.id, name: v.name, type: v.type, config: v.config })),
    });
  });

  app.patch("/kb/databases/:databaseId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ title: z.string().trim().max(200), icon: z.string().max(16).nullable(), description: z.string().trim().max(2000) }).partial());
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const set: { title?: string; icon?: string | null; cells?: SQL } = {};
    if (input.title !== undefined) set.title = input.title;
    if (input.icon !== undefined) set.icon = input.icon;
    // 用 jsonb 合併，不覆蓋同一欄的 subItems。
    if (input.description !== undefined) set.cells = sql`${kbPages.cells} || ${JSON.stringify({ description: input.description })}::jsonb`;
    if (Object.keys(set).length) await db.update(kbPages).set(set).where(eq(kbPages.id, found.page.id));
    return c.json({ ok: true });
  });

  // 查詢：篩選、排序與搜尋可由請求覆寫檢視的設定（唯讀成員也能暫時調整，不會存起來）。
  app.post("/kb/databases/:databaseId/query", async (c) => {
    const { found, res } = await load(c, false);
    if (!found) return res;
    const input = await parseBody(
      c,
      z.object({ viewId: z.uuid().optional(), filter: filterNode.optional(), sorts: z.array(sortSpec).max(10).optional(), search: z.string().max(200).optional(), revision: z.string().max(100).optional(), offset: z.number().int().min(0).max(1_000_000).optional(), limit: z.number().int().min(1).max(500).optional() }),
    );
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return c.json(await queryDatabase(db, actor(c), found.page, input, timezone));
  });

  // ----- 屬性 -----
  const propertyInput = z.object({ name: z.string().max(100), type: z.string(), config: z.record(z.string(), z.any()).optional(), dual: z.boolean().optional() });

  app.post("/kb/databases/:databaseId/properties", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, propertyInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createProperty(db, actor(c), found.page, input), 201);
  });

  app.put("/kb/databases/:databaseId/properties-order", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ ids: z.array(z.uuid()).max(200) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await reorderProperties(db, found.page, input.ids));
  });

  app.patch("/kb/databases/:databaseId/properties/:propertyId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const pid = uuidParam.safeParse(c.req.param("propertyId"));
    const input = await parseBody(c, propertyInput.partial().omit({ dual: true }));
    if (!pid.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateProperty(db, actor(c), found.page, pid.data, input));
  });

  app.delete("/kb/databases/:databaseId/properties/:propertyId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const pid = uuidParam.safeParse(c.req.param("propertyId"));
    if (!pid.success) return notFound(c);
    return respond(c, await deleteProperty(db, found.page, pid.data));
  });

  // ----- 檢視 -----
  const viewInput = z.object({ name: z.string().trim().min(1).max(100), type: z.string(), config: viewConfig.optional() });

  app.post("/kb/databases/:databaseId/views", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, viewInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.config?.ownerId && input.config.ownerId !== actor(c).id) return c.json({ error: "invalid_input", field: "ownerId" }, 400);
    return respond(c, await createView(db, found.page, input), 201);
  });

  app.put("/kb/databases/:databaseId/views-order", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ ids: z.array(z.uuid()).max(100) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await reorderViews(db, found.page, input.ids));
  });

  async function loadView(c: any, found: NonNullable<Awaited<ReturnType<typeof databaseWithAccess>>>) {
    const vid = uuidParam.safeParse(c.req.param("viewId"));
    return vid.success ? viewOf(db, found.page, vid.data) : null;
  }

  app.patch("/kb/databases/:databaseId/views/:viewId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const view = await loadView(c, found);
    if (!view) return notFound(c);
    const owner = (view.config as { ownerId?: string }).ownerId;
    if (owner && owner !== actor(c).id) return notFound(c);
    const input = await parseBody(c, viewInput.partial());
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.config?.ownerId && input.config.ownerId !== actor(c).id) return c.json({ error: "invalid_input", field: "ownerId" }, 400);
    return respond(c, await updateView(db, view, input));
  });

  app.delete("/kb/databases/:databaseId/views/:viewId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const view = await loadView(c, found);
    if (!view) return notFound(c);
    return respond(c, await deleteView(db, found.page, view));
  });

  app.post("/kb/databases/:databaseId/views/:viewId/duplicate", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const view = await loadView(c, found);
    if (!view) return notFound(c);
    return respond(c, await duplicateView(db, found.page, view), 201);
  });

  // ----- 列 -----
  app.post("/kb/databases/:databaseId/rows", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, rowInput.omit({ icon: true }).extend({ templateId: z.uuid().optional() }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createRow(db, actor(c), found.page, input, { today: localDate(new Date(), timezone) }), 201);
  });

  // 一個請求建立多列（試算表式貼上與匯入共用）：依序建立，遇到第一個錯誤就停下並回報已建立的列。
  app.post("/kb/databases/:databaseId/rows/batch", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ rows: z.array(rowInput.omit({ icon: true })).min(1).max(200) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const ids: string[] = [];
    for (const row of input.rows) {
      const result = await createRow(db, actor(c), found.page, row, { today: localDate(new Date(), timezone) });
      if (!result.ok) return respond(c, result);
      ids.push(result.value.id);
    }
    return c.json({ ids }, 201);
  });

  app.post("/kb/databases/:databaseId/rows/bulk", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ action: z.enum(["update", "delete", "restore"]), ids, cells: z.record(z.string(), z.unknown()).optional() }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.action === "delete") await deleteRows(db, found.page, input.ids);
    else if (input.action === "restore") await restoreRows(db, found.page, input.ids);
    else {
      for (const id of input.ids) {
        const target = await rowWithAccess(db, id, actor(c));
        if (!target || target.database.id !== found.page.id) continue;
        const result = await updateRow(db, actor(c), found.page, target.row, { cells: input.cells ?? {} });
        if (!result.ok) return respond(c, result);
      }
    }
    return c.json({ ok: true });
  });

  async function loadRow(c: any, found: NonNullable<Awaited<ReturnType<typeof databaseWithAccess>>>) {
    const rid = uuidParam.safeParse(c.req.param("rowId"));
    if (!rid.success) return null;
    const row = await rowWithAccess(db, rid.data, actor(c));
    return row && row.database.id === found.page.id ? row : null;
  }

  app.get("/kb/databases/:databaseId/rows/:rowId", async (c) => {
    const { found, res } = await load(c, false);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    const detail = await rowDetail(db, actor(c), found.page, row.row.id, timezone);
    return detail ? c.json({ id: row.row.id, title: row.row.title, icon: row.row.icon, canEdit: found.access.canEdit, databaseTitle: found.page.title, ...detail }) : notFound(c);
  });

  app.patch("/kb/databases/:databaseId/rows/:rowId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    const input = await parseBody(c, rowInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateRow(db, actor(c), found.page, row.row, input));
  });

  app.delete("/kb/databases/:databaseId/rows/:rowId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    await deleteRows(db, found.page, [row.row.id]);
    return c.json({ ok: true });
  });

  app.post("/kb/databases/:databaseId/rows/:rowId/restore", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const rid = uuidParam.safeParse(c.req.param("rowId"));
    if (!rid.success) return notFound(c);
    await restoreRows(db, found.page, [rid.data]);
    return c.json({ ok: true });
  });

  app.post("/kb/databases/:databaseId/rows/:rowId/duplicate", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    return respond(c, await duplicateRow(db, actor(c), found.page, row.row), 201);
  });

  app.post("/kb/databases/:databaseId/rows/:rowId/move", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    const input = await parseBody(c, z.object({ targetId: z.uuid().nullable(), after: z.boolean().default(false) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return (await moveRow(db, found.page, row.row.id, input.targetId, input.after)) ? c.json({ ok: true }) : c.json({ error: "invalid_input", field: "targetId" }, 400);
  });

  // ----- 檔案屬性：上傳到這一列，存到磁碟，檔名只存在資料庫（磁碟上用隨機檔名） -----
  app.post("/kb/databases/:databaseId/rows/:rowId/files", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    if (!row) return notFound(c);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    const propertyId = typeof form?.propertyId === "string" ? form.propertyId : "";
    if (!isFileUpload(file) || !uuidParam.safeParse(propertyId).success) return c.json({ error: "invalid_input", field: "file" }, 400);
    const props = await loadProps(db, found.page.id);
    if (!props.some((p) => p.id === propertyId && p.type === "files")) return c.json({ error: "invalid_input", field: "propertyId" }, 400);
    const saved = await store.saveFile(file);
    await db.insert(attachments).values({ ...saved, pageId: row.row.id, uploadedBy: c.get("user").id });
    const result = await addFileToRow(db, actor(c), found.page, row.row, propertyId, { id: saved.id, name: saved.fileName, size: saved.sizeBytes, mime: saved.mimeType });
    if (!result.ok) {
      await db.delete(attachments).where(eq(attachments.id, saved.id)).catch(() => {});
      await import("node:fs/promises").then(({ rm }) => rm(saved.storagePath, { force: true })).catch(() => {});
    }
    return respond(c, result, 201);
  });

  // ----- 按鈕屬性 -----
  app.post("/kb/databases/:databaseId/rows/:rowId/buttons/:propertyId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const row = await loadRow(c, found);
    const pid = uuidParam.safeParse(c.req.param("propertyId"));
    if (!row || !pid.success) return notFound(c);
    const today = localDate(new Date(), timezone);
    return respond(c, await runButton(db, actor(c), found.page, row.row, pid.data, today));
  });

  // ----- 自動化與週期性範本（automations.ts） -----
  app.get("/kb/databases/:databaseId/automations", async (c) => {
    const { found, res } = await load(c, false);
    if (!found) return res;
    return c.json({ automations: (await listAutomations(db, found.page.id)).map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, trigger: a.trigger, actions: a.actions })) });
  });

  const automationInput = z.object({
    name: z.string().trim().min(1).max(100),
    trigger: z.object({ type: z.enum(["row_created", "property_changed"]), propertyId: z.string().max(64).optional(), to: z.union([z.string().max(200), z.number(), z.boolean()]).optional() }),
    actions: z
      .array(z.discriminatedUnion("type", [z.object({ type: z.literal("set"), propertyId: z.string().max(64), value: z.union([z.string().max(2000), z.number(), z.boolean(), z.array(z.string().max(64)).max(50), z.null()]) }), z.object({ type: z.literal("notify"), userId: z.union([z.literal("actor"), z.uuid()]) })]))
      .min(1)
      .max(5),
  });

  app.post("/kb/databases/:databaseId/automations", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, automationInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createAutomation(db, actor(c), found.page, input), 201);
  });

  app.patch("/kb/databases/:databaseId/automations/:automationId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const aid = uuidParam.safeParse(c.req.param("automationId"));
    const input = await parseBody(c, z.object({ enabled: z.boolean() }));
    if (!aid.success || !input) return c.json({ error: "invalid_input" }, 400);
    return (await setAutomationEnabled(db, found.page, aid.data, input.enabled)) ? c.json({ ok: true }) : notFound(c);
  });

  app.delete("/kb/databases/:databaseId/automations/:automationId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const aid = uuidParam.safeParse(c.req.param("automationId"));
    if (!aid.success || !(await deleteAutomation(db, found.page, aid.data))) return notFound(c);
    return c.json({ ok: true });
  });

  app.put("/kb/databases/:databaseId/templates/:templateId/recurrence", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const tid = uuidParam.safeParse(c.req.param("templateId"));
    const input = await parseBody(c, z.object({ recurrence: z.object({ every: z.enum(["day", "week", "month"]), weekday: z.number().int().min(0).max(6).optional() }).nullable() }));
    if (!tid.success || !input) return c.json({ error: "invalid_input" }, 400);
    return (await setTemplateRecurrence(db, found.page, tid.data, input.recurrence)) ? c.json({ ok: true }) : notFound(c);
  });

  // ----- 範本 -----
  app.post("/kb/databases/:databaseId/templates", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ rowId: z.uuid(), name: z.string().trim().min(1).max(100) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const target = await rowWithAccess(db, input.rowId, actor(c));
    if (!target || target.database.id !== found.page.id) return notFound(c);
    return respond(c, await createTemplate(db, found.page, target.row, input.name), 201);
  });

  app.delete("/kb/databases/:databaseId/templates/:templateId", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const tid = uuidParam.safeParse(c.req.param("templateId"));
    if (!tid.success || !(await deleteTemplate(db, found.page, tid.data))) return notFound(c);
    return c.json({ ok: true });
  });

  // ----- 子項目 -----
  app.post("/kb/databases/:databaseId/sub-items", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    return respond(c, await enableSubItems(db, actor(c), found.page), 201);
  });

  // ----- 匯入、匯出 -----
  app.get("/kb/databases/:databaseId/export", async (c) => {
    const { found, res } = await load(c, false);
    if (!found) return res;
    return c.json(await exportTable(db, actor(c), found.page, timezone));
  });

  app.post("/kb/databases/:databaseId/import", async (c) => {
    const { found, res } = await load(c, true);
    if (!found) return res;
    const input = await parseBody(c, z.object({ table: z.array(z.array(z.string().max(20_000)).max(100)).max(5001) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await importTable(db, actor(c), found.page, input.table, localDate(new Date(), timezone)), 201);
  });

  app.get("/kb/database-meta", (c) => c.json({ rollupFunctions: ROLLUP_FUNCTIONS }));

  return app;
}
