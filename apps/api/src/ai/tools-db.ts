// 知識庫資料庫（KB-14）的 MCP 工具：查詢、讀列、新增、修改、刪除、批次新增。
import { z } from "zod";
import { inScope, need, type ToolCtx, type ToolDef, ToolError, type UndoStep, uuid } from "./tools-shared.js";

async function kbDatabase(ctx: ToolCtx, databaseId: string) {
  const db = need(await ctx.call("GET", `/kb/databases/${databaseId}`));
  if (db.projectId === undefined || !inScope(ctx.scope, db.projectId)) throw new ToolError("ai_project_out_of_scope", { projectId: db.projectId });
  return db;
}

const cellsSchema = z.record(z.string(), z.unknown()).default({});

const bulkCreateInput = z.object({
  databaseId: uuid,
  rows: z
    .array(
      z.object({
        title: z.string().trim().max(500).default(""),
        cells: cellsSchema,
        templateId: uuid.optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const DB_TOOLS: ToolDef<any>[] = [
  {
    name: "list_databases",
    title: "列出知識庫資料庫",
    level: 1,
    kb: true,
    description: "列出 token 範圍內看得到的知識庫資料庫（id、標題、spaceId、projectId）。",
    input: z.object({}),
    async run(ctx) {
      const { databases } = need(await ctx.call("GET", "/kb/databases"));
      const list = (databases as any[]).filter((d) => d.projectId !== undefined && inScope(ctx.scope, d.projectId));
      return { data: { databases: list }, summary: `列出 ${list.length} 個資料庫` };
    },
  },
  {
    name: "get_database",
    title: "讀取資料庫結構",
    level: 1,
    kb: true,
    description: "讀取知識庫資料庫的屬性欄位（id、name、type、config 選項）、檢視與範本。",
    input: z.object({ databaseId: uuid }),
    async run(ctx, args) {
      const db = await kbDatabase(ctx, args.databaseId);
      return {
        data: {
          database: {
            id: db.id,
            title: db.title,
            spaceId: db.spaceId,
            projectId: db.projectId,
            canEdit: db.canEdit,
            properties: db.properties,
            views: db.views,
            templates: db.templates,
          },
        },
        summary: `讀取資料庫「${db.title}」結構`,
      };
    },
  },
  {
    name: "query_database",
    title: "查詢資料庫列",
    level: 1,
    kb: true,
    description: "查詢知識庫資料庫的資料列，可用 viewId、search 關鍵字、filter 條件與 sorts 排序。建議先用 get_database 取得屬性 id。",
    input: z.object({
      databaseId: uuid,
      viewId: uuid.optional(),
      search: z.string().max(200).optional(),
      filter: z.any().optional(),
      sorts: z.array(z.object({ propertyId: uuid, direction: z.enum(["asc", "desc"]) })).max(10).optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    async run(ctx, args) {
      const db = await kbDatabase(ctx, args.databaseId);
      const body: Record<string, unknown> = {};
      if (args.viewId !== undefined) body.viewId = args.viewId;
      if (args.search !== undefined) body.search = args.search;
      if (args.filter !== undefined) body.filter = args.filter;
      if (args.sorts !== undefined) body.sorts = args.sorts;
      const r = need(await ctx.call("POST", `/kb/databases/${args.databaseId}/query`, body));
      const rows = (r.rows as any[]).slice(0, args.limit);
      return {
        data: {
          databaseId: db.id,
          title: db.title,
          properties: db.properties,
          rows,
          total: r.total,
          matched: r.matched,
          truncated: r.truncated || (r.rows as any[]).length > rows.length,
          refs: r.refs,
        },
        summary: `查詢資料庫「${db.title}」（符合 ${r.matched} 列，回傳 ${rows.length} 列）`,
      };
    },
  },
  {
    name: "get_database_row",
    title: "讀取資料庫列詳情",
    level: 1,
    kb: true,
    description: "讀取知識庫資料庫單一列的屬性值與內文（Markdown）。",
    input: z.object({ databaseId: uuid, rowId: uuid }),
    async run(ctx, args) {
      await kbDatabase(ctx, args.databaseId);
      const row = need(await ctx.call("GET", `/kb/databases/${args.databaseId}/rows/${args.rowId}`));
      const text = await ctx.call("GET", `/kb/pages/${args.rowId}/text`);
      return {
        data: {
          row,
          markdown: text.status < 400 ? text.data.markdown || text.data.text || "" : "",
        },
        summary: `讀取資料庫列「${row.title}」`,
      };
    },
  },
  {
    name: "create_database_row",
    title: "新增資料庫列",
    level: 2,
    mode: "write",
    kb: true,
    description: "在知識庫資料庫新增一列（cells 的 key 為屬性 id，可用 get_database 查詢）。復原：刪除這一列。",
    input: z.object({
      databaseId: uuid,
      title: z.string().trim().max(500).default(""),
      cells: cellsSchema,
      templateId: uuid.optional(),
    }),
    async run(ctx, args) {
      const db = await kbDatabase(ctx, args.databaseId);
      const { databaseId, ...body } = args;
      const r = need(await ctx.call("POST", `/kb/databases/${databaseId}/rows`, body));
      const rowId = r.id ?? r.row?.id;
      return {
        data: { row: r },
        summary: `在「${db.title}」新增列「${args.title || "(未命名)"}」`,
        undo: rowId ? [{ method: "DELETE", path: `/kb/databases/${databaseId}/rows/${rowId}` }] : null,
      };
    },
  },
  {
    name: "update_database_row",
    title: "修改資料庫列",
    level: 2,
    mode: "write",
    kb: true,
    description: "修改知識庫資料庫一列的標題或屬性儲存格（cells 的 key 為屬性 id）。復原：改回原本的值。",
    input: z.object({
      databaseId: uuid,
      rowId: uuid,
      title: z.string().trim().max(500).optional(),
      cells: z.record(z.string(), z.unknown()).optional(),
    }),
    async run(ctx, args) {
      await kbDatabase(ctx, args.databaseId);
      if (args.title === undefined && (!args.cells || Object.keys(args.cells).length === 0)) {
        throw new ToolError("invalid_input", { field: "cells" });
      }
      const before = need(await ctx.call("GET", `/kb/databases/${args.databaseId}/rows/${args.rowId}`));
      const patch: Record<string, unknown> = {};
      const restore: Record<string, unknown> = {};
      if (args.title !== undefined) {
        patch.title = args.title;
        restore.title = before.title ?? "";
      }
      if (args.cells && Object.keys(args.cells).length > 0) {
        patch.cells = args.cells;
        const oldCells: Record<string, unknown> = {};
        for (const k of Object.keys(args.cells)) oldCells[k] = before.cells?.[k] ?? null;
        restore.cells = oldCells;
      }
      need(await ctx.call("PATCH", `/kb/databases/${args.databaseId}/rows/${args.rowId}`, patch));
      return {
        data: { databaseId: args.databaseId, rowId: args.rowId, updated: Object.keys(args.cells ?? {}) },
        summary: `修改資料庫列「${args.title ?? before.title}」`,
        undo: [{ method: "PATCH", path: `/kb/databases/${args.databaseId}/rows/${args.rowId}`, body: restore }],
      };
    },
  },
  {
    name: "delete_database_row",
    title: "刪除資料庫列",
    level: 2,
    mode: "write",
    kb: true,
    description: "刪除知識庫資料庫的一列（移到垃圾桶，可復原）。復原：還原這一列。",
    input: z.object({ databaseId: uuid, rowId: uuid }),
    async run(ctx, args) {
      await kbDatabase(ctx, args.databaseId);
      const before = need(await ctx.call("GET", `/kb/databases/${args.databaseId}/rows/${args.rowId}`));
      need(await ctx.call("DELETE", `/kb/databases/${args.databaseId}/rows/${args.rowId}`));
      return {
        data: { databaseId: args.databaseId, rowId: args.rowId },
        summary: `刪除資料庫列「${before.title}」`,
        undo: [{ method: "POST", path: `/kb/databases/${args.databaseId}/rows/${args.rowId}/restore` }],
      };
    },
  },
  {
    name: "create_database_rows",
    title: "批次新增資料庫列",
    level: 2,
    mode: "write",
    kb: true,
    description: "一次在知識庫資料庫新增多列。超過門檻（預設 10 筆）時需要成員在收件匣核准。",
    input: bulkCreateInput,
    levelFor: (args, ctx) => (args.rows.length > ctx.bulkThreshold ? 3 : 2),
    async preview(ctx, args: z.infer<typeof bulkCreateInput>) {
      const db = await kbDatabase(ctx, args.databaseId);
      return {
        summary: `在資料庫「${db.title}」新增 ${args.rows.length} 列`,
        items: args.rows.map((r) => ({ title: r.title || "(未命名)", cellKeys: Object.keys(r.cells) })),
      };
    },
    async run(ctx, args) {
      const db = await kbDatabase(ctx, args.databaseId);
      const undo: UndoStep[] = [];
      const created: unknown[] = [];
      for (const row of args.rows) {
        const res = await ctx.call("POST", `/kb/databases/${args.databaseId}/rows`, row);
        if (res.status >= 400) continue;
        const rowId = res.data?.id ?? res.data?.row?.id;
        created.push({ id: rowId, title: row.title });
        if (rowId) undo.unshift({ method: "DELETE", path: `/kb/databases/${args.databaseId}/rows/${rowId}` });
      }
      if (created.length === 0) throw new ToolError("create_failed");
      return {
        data: { created, count: created.length },
        summary: `在「${db.title}」批次新增 ${created.length} 列`,
        undo,
      };
    },
  },
];
