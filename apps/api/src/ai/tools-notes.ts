// 便利貼的 MCP 工具（#99、NOTE-4）。不帶 projectId 是成員自己的個人便利貼；帶 projectId 是專案便利貼（要在 token 範圍內）。
// 工具只呼叫 /notes 與 /projects/:id/notes，權限與介面相同。刪除是移到垃圾桶，可復原。
import { z } from "zod";
import { PRIORITIES } from "../db/schema.js";
import { NOTE_STATUSES } from "../db/schema-notes.js";
import { need, requireProject, type ToolCtx, type ToolDef, uuid } from "./tools-shared.js";

const base = (projectId: string | null | undefined) => (projectId ? `/projects/${projectId}/notes` : "/notes");
const where = (projectId: string | null | undefined) => (projectId ? "專案便利貼" : "個人便利貼");
const optionalProject = uuid.nullable().optional();
const labels = z.array(z.string().trim().min(1).max(50)).max(20);

async function findNote(ctx: ToolCtx, projectId: string | null | undefined, noteId: string) {
  return need(await ctx.call("GET", `${base(projectId)}/${noteId}`)).note as {
    id: string;
    title: string;
    body: string;
    status: string;
    priority: string | null;
    labels: { name: string }[];
  };
}

export const NOTE_TOOLS: ToolDef<any>[] = [
  {
    name: "list_notes",
    title: "讀取便利貼",
    level: 1,
    description: "讀取便利貼。不給 projectId 是自己的個人便利貼；給 projectId 是該專案的便利貼。state：open（預設）、done、all；q 搜尋標題與內文。",
    input: z.object({ projectId: optionalProject, state: z.enum(["open", "done", "all"]).default("open"), q: z.string().trim().max(100).optional() }),
    async run(ctx, args) {
      if (args.projectId) requireProject(ctx.scope, args.projectId);
      const query = new URLSearchParams({ state: args.state, ...(args.q ? { q: args.q } : {}) });
      const r = need(await ctx.call("GET", `${base(args.projectId)}?${query}`));
      const notes = ((r.notes ?? []) as any[]).map((n) => ({ id: n.id, title: n.title, body: n.body, status: n.status, priority: n.priority, labels: n.labels, owner: n.owner?.name, updatedAt: n.updatedAt }));
      return { data: { notes }, summary: `讀取 ${notes.length} 張${where(args.projectId)}` };
    },
  },
  {
    name: "create_note",
    title: "新增便利貼",
    level: 2,
    mode: "write",
    description: "新增一張便利貼（記錄不屬於任務或 Issue 的事情）。不給 projectId 是個人便利貼。復原：移到垃圾桶。",
    input: z.object({
      projectId: optionalProject,
      title: z.string().trim().min(1).max(256),
      body: z.string().max(65536).default(""),
      priority: z.enum(PRIORITIES).nullable().default(null),
      labels: labels.default([]),
    }),
    async run(ctx, args) {
      if (args.projectId) requireProject(ctx.scope, args.projectId);
      const { projectId, labels: names, ...rest } = args;
      const r = need(await ctx.call("POST", base(projectId), { ...rest, labels: names.map((name: string) => ({ name })) }));
      return {
        data: { note: { id: r.note.id, projectId: projectId ?? null, title: args.title } },
        summary: `新增${where(projectId)}「${args.title}」`,
        undo: [{ method: "DELETE", path: `${base(projectId)}/${r.note.id}` }],
      };
    },
  },
  {
    name: "update_note",
    title: "修改便利貼",
    level: 2,
    mode: "write",
    description: "修改便利貼的標題、內文、狀態（open／done）、優先度或標籤。復原：改回原本的值。",
    input: z.object({
      projectId: optionalProject,
      noteId: uuid,
      fields: z
        .object({
          title: z.string().trim().min(1).max(256),
          body: z.string().max(65536),
          status: z.enum(NOTE_STATUSES),
          priority: z.enum(PRIORITIES).nullable(),
          labels,
        })
        .partial()
        .refine((f) => Object.keys(f).length > 0, { message: "fields_empty" }),
    }),
    async run(ctx, args) {
      if (args.projectId) requireProject(ctx.scope, args.projectId);
      const before = await findNote(ctx, args.projectId, args.noteId);
      const { labels: names, ...rest } = args.fields;
      const patch = { ...rest, ...(names ? { labels: names.map((name: string) => ({ name })) } : {}) };
      need(await ctx.call("PATCH", `${base(args.projectId)}/${args.noteId}`, patch));
      const previous = Object.fromEntries(Object.keys(patch).map((k) => [k, (before as Record<string, unknown>)[k]]));
      return {
        data: { noteId: args.noteId, changes: Object.keys(patch) },
        summary: `修改${where(args.projectId)}「${before.title}」`,
        undo: [{ method: "PATCH", path: `${base(args.projectId)}/${args.noteId}`, body: previous }],
      };
    },
  },
  {
    name: "delete_note",
    title: "刪除便利貼",
    level: 2,
    mode: "write",
    description: "把便利貼移到垃圾桶（30 天內可還原）。復原：還原這張便利貼。",
    input: z.object({ projectId: optionalProject, noteId: uuid }),
    async run(ctx, args) {
      if (args.projectId) requireProject(ctx.scope, args.projectId);
      const before = await findNote(ctx, args.projectId, args.noteId);
      need(await ctx.call("DELETE", `${base(args.projectId)}/${args.noteId}`));
      return {
        data: { noteId: args.noteId },
        summary: `刪除${where(args.projectId)}「${before.title}」`,
        undo: [{ method: "POST", path: `${base(args.projectId)}/${args.noteId}/restore` }],
      };
    },
  },
];
