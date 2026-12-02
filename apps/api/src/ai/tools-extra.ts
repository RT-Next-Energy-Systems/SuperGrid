// 專案動態/里程碑與知識庫進階操作（範本、版本、改名）的 MCP 工具。
import { z } from "zod";
import { kbPage, kbSpaces, need, requireProject, type ToolDef, ToolError, uuid } from "./tools-shared.js";

export const EXTRA_TOOLS: ToolDef<any>[] = [
  {
    name: "list_task_pages",
    title: "讀取任務連結的頁面",
    level: 1,
    kb: true,
    description: "讀取連結到任務的知識庫頁面（手動綁定的規格頁與頁面內提及任務的頁面，TSK-8）；只回成員看得到的頁面。",
    input: z.object({ projectId: uuid, taskId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/work-items/${args.taskId}/pages`));
      return { data: { pages: r.pages ?? [] }, summary: `讀取 ${(r.pages ?? []).length} 個連結頁面` };
    },
  },
  {
    name: "link_task_page",
    title: "把知識庫頁面綁到任務",
    level: 2,
    mode: "write",
    kb: true,
    description: "把一個知識庫頁面手動綁定為任務的規格頁。復原：解除綁定。",
    input: z.object({ projectId: uuid, taskId: uuid, pageId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      await kbPage(ctx, args.pageId);
      const base = `/projects/${args.projectId}/work-items/${args.taskId}/pages`;
      const had = ((need(await ctx.call("GET", base)).pages ?? []) as any[]).some((p) => p.id === args.pageId && p.manual);
      need(await ctx.call("PUT", `${base}/${args.pageId}`));
      return { data: { taskId: args.taskId, pageId: args.pageId }, summary: "綁定任務與知識庫頁面", undo: had ? null : [{ method: "DELETE", path: `${base}/${args.pageId}` }] };
    },
  },
  {
    name: "list_project_activity",
    title: "讀取專案動態",
    level: 1,
    description: "讀取專案最近的活動紀錄（任務變更、近況、里程碑、GitHub 事件等，含操作者與 via 標記）。",
    input: z.object({ projectId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/activity`));
      return { data: { activity: r.activity ?? [] }, summary: `讀取 ${(r.activity ?? []).length} 筆專案動態` };
    },
  },
  {
    name: "list_project_updates",
    title: "讀取專案近況",
    level: 1,
    description: "讀取專案已發布的歷史近況（health 與摘要）。",
    input: z.object({ projectId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/updates`));
      return { data: { updates: r.updates ?? [] }, summary: `讀取 ${(r.updates ?? []).length} 則專案近況` };
    },
  },
  {
    name: "create_milestone",
    title: "新增專案里程碑",
    level: 2,
    mode: "write",
    description: "在專案新增一個里程碑（標題與到期日 YYYY-MM-DD）。復原：刪除這個里程碑。",
    input: z.object({
      projectId: uuid,
      title: z.string().trim().min(1).max(200),
      dueDate: z.iso.date(),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const { projectId, ...body } = args;
      const m = need(await ctx.call("POST", `/projects/${projectId}/milestones`, body));
      return {
        data: { milestone: m },
        summary: `新增里程碑「${args.title}」`,
        undo: m?.id ? [{ method: "DELETE", path: `/projects/${projectId}/milestones/${m.id}` }] : null,
      };
    },
  },
  {
    name: "update_milestone",
    title: "修改專案里程碑",
    level: 2,
    mode: "write",
    description: "修改專案里程碑的標題、到期日或狀態（open／done，或 completed 布林值）。復原：改回原本的值。",
    input: z.object({
      projectId: uuid,
      milestoneId: uuid,
      title: z.string().trim().min(1).max(200).optional(),
      dueDate: z.iso.date().optional(),
      status: z.enum(["open", "done"]).optional(),
      completed: z.boolean().optional(),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const { milestones } = need(await ctx.call("GET", `/projects/${args.projectId}/milestones`));
      const before = (milestones as any[]).find((m) => m.id === args.milestoneId);
      if (!before) throw new ToolError("not_found", { milestoneId: args.milestoneId });
      const patch: Record<string, unknown> = {};
      if (args.title !== undefined) patch.title = args.title;
      if (args.dueDate !== undefined) patch.dueDate = args.dueDate;
      if (args.status !== undefined) patch.status = args.status;
      else if (args.completed !== undefined) patch.status = args.completed ? "done" : "open";
      if (Object.keys(patch).length === 0) throw new ToolError("invalid_input", { field: "title" });
      need(await ctx.call("PATCH", `/projects/${args.projectId}/milestones/${args.milestoneId}`, patch));
      const restore: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) restore[k] = before[k];
      return {
        data: { milestoneId: args.milestoneId, updated: Object.keys(patch) },
        summary: `修改里程碑「${args.title ?? before.title}」`,
        undo: [{ method: "PATCH", path: `/projects/${args.projectId}/milestones/${args.milestoneId}`, body: restore }],
      };
    },
  },
  {
    name: "list_kb_templates",
    title: "列出知識庫範本",
    level: 1,
    kb: true,
    description: "列出可用的知識庫頁面範本。",
    input: z.object({}),
    async run(ctx) {
      const spaces = await kbSpaces(ctx);
      const seen = new Map<string, any>();
      for (const s of spaces) {
        const res = await ctx.call("GET", `/kb/spaces/${s.id}/page-templates`);
        if (res.status >= 400) continue;
        for (const tpl of (res.data?.templates ?? []) as any[]) {
          if (!seen.has(tpl.id)) seen.set(tpl.id, tpl);
        }
      }
      const list = [...seen.values()];
      return { data: { templates: list }, summary: `列出 ${list.length} 個知識庫範本` };
    },
  },
  {
    name: "apply_kb_template",
    title: "套用知識庫範本",
    level: 2,
    mode: "write",
    kb: true,
    description: "把知識庫範本套用到指定頁面（通常用於剛建立的空白頁）。套用前會先檢查頁面版本。",
    input: z.object({ pageId: uuid, templateId: uuid }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      const { versions } = need(await ctx.call("GET", `/kb/pages/${args.pageId}/versions`));
      const prevVersionId = (versions as any[])[0]?.id;
      need(await ctx.call("POST", `/kb/pages/${args.pageId}/apply-template`, { templateId: args.templateId }));
      return {
        data: { pageId: args.pageId, templateId: args.templateId },
        summary: `套用範本到「${page.title}」`,
        undo: prevVersionId ? [{ method: "POST", path: `/kb/pages/${args.pageId}/versions/${prevVersionId}/restore` }] : null,
      };
    },
  },
  {
    name: "list_kb_versions",
    title: "列出知識庫頁面版本",
    level: 1,
    kb: true,
    description: "列出知識庫頁面的歷史版本紀錄（versionId、標題、時間）。",
    input: z.object({ pageId: uuid }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      const r = need(await ctx.call("GET", `/kb/pages/${args.pageId}/versions`));
      return { data: { pageId: page.id, title: page.title, versions: r.versions ?? [] }, summary: `列出「${page.title}」的 ${(r.versions ?? []).length} 個版本` };
    },
  },
  {
    name: "get_kb_version",
    title: "讀取知識庫歷史版本",
    level: 1,
    kb: true,
    description: "讀取知識庫頁面某個歷史版本的純文字內容與目前內容對照。",
    input: z.object({ pageId: uuid, versionId: uuid }),
    async run(ctx, args) {
      await kbPage(ctx, args.pageId);
      const r = need(await ctx.call("GET", `/kb/pages/${args.pageId}/versions/${args.versionId}`));
      return { data: r, summary: `讀取版本「${r.title}」` };
    },
  },
  {
    name: "rename_kb_page",
    title: "重新命名知識庫頁面",
    level: 2,
    mode: "write",
    kb: true,
    description: "修改知識庫頁面的標題或圖示。復原：改回原本的標題與圖示。",
    input: z.object({
      pageId: uuid,
      title: z.string().trim().min(1).max(200).optional(),
      icon: z.string().max(16).nullable().optional(),
    }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      const patch: Record<string, unknown> = {};
      const restore: Record<string, unknown> = {};
      if (args.title !== undefined) {
        patch.title = args.title;
        restore.title = page.title;
      }
      if (args.icon !== undefined) {
        patch.icon = args.icon;
        restore.icon = page.icon ?? null;
      }
      if (Object.keys(patch).length === 0) throw new ToolError("invalid_input", { field: "title" });
      need(await ctx.call("PATCH", `/kb/pages/${args.pageId}`, patch));
      return {
        data: { pageId: args.pageId, ...patch },
        summary: `修改頁面名稱為「${args.title ?? page.title}」`,
        undo: [{ method: "PATCH", path: `/kb/pages/${args.pageId}`, body: restore }],
      };
    },
  },
];
