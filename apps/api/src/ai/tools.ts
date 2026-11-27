// MCP 工具（ADR 0041、docs/ai-access.md 第 6 節的能力登記表）。
// 每個工具宣告級別（AI-4）：L1 讀、L2 可復原的寫（附復原步驟）、L3 需人工核准（必須提供 preview）。
// 工具只透過 ctx.call 呼叫既有的 route，權限檢查與介面完全相同；不直接寫資料表。
import { z } from "zod";
import { NATIVE_STATUSES, PRIORITIES } from "../db/schema.js";
import type { AiScope } from "./principal.js";

export type Level = 1 | 2 | 3;

export interface CallResult {
  status: number;
  data: any;
}

export interface UndoStep {
  method: "POST" | "PATCH" | "DELETE" | "PUT";
  path: string;
  body?: unknown;
}

export interface ToolCtx {
  scope: AiScope;
  userId: string;
  bulkThreshold: number;
  /** 以 AI 身分呼叫內部 route（path 不含 /api）。 */
  call(method: string, path: string, body?: unknown): Promise<CallResult>;
}

export interface ToolOutput {
  data: unknown;
  summary: string;
  /** L2 的復原步驟；null 表示這個操作不需要復原（例如標記已讀）。 */
  undo?: UndoStep[] | null;
}

export interface Preview {
  summary: string;
  items: unknown[];
}

export class ToolError extends Error {
  constructor(
    public code: string,
    public detail?: unknown,
  ) {
    super(code);
  }
}

export interface ToolDef<S extends z.ZodType = z.ZodType> {
  name: string;
  /** 給人看的名稱（Claude 的工具清單與權限設定會顯示，ADR 0042）。 */
  title: string;
  level: Level;
  description: string;
  input: S;
  /** token 至少要有的動作範圍（AI-3）。 */
  mode?: "write" | "delete";
  /** 依參數提高級別（例如一次超過 N 筆，AI-8）。 */
  levelFor?(args: z.infer<S>, ctx: ToolCtx): Level;
  /** L3 必須提供：由伺服器讀取目前資料算出的實際差異（AI-5）。 */
  preview?(ctx: ToolCtx, args: z.infer<S>): Promise<Preview>;
  run(ctx: ToolCtx, args: z.infer<S>): Promise<ToolOutput>;
}

/** 註冊工具：沒有宣告級別、L3 沒有 preview、名稱重複，都無法註冊（AI-4）。 */
export function defineTools(list: ToolDef<any>[]): Map<string, ToolDef<any>> {
  const map = new Map<string, ToolDef<any>>();
  for (const t of list) {
    if (![1, 2, 3].includes(t.level)) throw new Error(`AI tool ${t.name} has no level`);
    if (!t.title) throw new Error(`AI tool ${t.name} has no title`);
    if ((t.level === 3 || t.levelFor) && !t.preview) throw new Error(`AI tool ${t.name} can be L3 but has no preview`);
    if (t.level > 1 && !t.mode) throw new Error(`AI tool ${t.name} writes but declares no mode`);
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(t.name)) throw new Error(`AI tool name ${t.name} is invalid`);
    if (map.has(t.name)) throw new Error(`AI tool ${t.name} is registered twice`);
    map.set(t.name, t);
  }
  return map;
}

const need = (r: CallResult) => {
  if (r.status >= 400) throw new ToolError(r.data?.error ?? `http_${r.status}`, { status: r.status, ...r.data });
  return r.data;
};

const uuid = z.uuid();
const tab = z.enum(["general", "circuit", "code"]);
const fields = z
  .object({
    title: z.string().trim().min(1).max(256),
    body: z.string().max(65536),
    status: z.enum(["todo", "in_progress", "done", "open", "closed"]),
    priority: z.enum(PRIORITIES).nullable(),
    dueDate: z.iso.date().nullable(),
    assigneeIds: z.array(uuid).max(20),
  })
  .partial();
type Fields = z.infer<typeof fields>;

function inScope(scope: AiScope, projectId: string | null | undefined) {
  return !projectId || scope.projectIds.includes(projectId.toLowerCase());
}

/** 一定屬於某個專案的資料（任務、PR、專案本身）：缺 projectId 就拒絕，不像 inScope 把空值當成「不屬於專案」。 */
function inProject(scope: AiScope, projectId: unknown) {
  return typeof projectId === "string" && projectId.length > 0 && scope.projectIds.includes(projectId.toLowerCase());
}

function requireProject(scope: AiScope, projectId: string) {
  if (!inScope(scope, projectId)) throw new ToolError("ai_project_out_of_scope", { projectId });
}

/** 知識庫頁面：除了 kb 範圍，專案空間的頁面還要專案在範圍內。 */
async function kbPage(ctx: ToolCtx, pageId: string) {
  const page = need(await ctx.call("GET", `/kb/pages/${pageId}`));
  // projectId 缺欄位時也拒絕；只有明確為 null（團隊空間）才算不屬於任何專案。
  if (page.projectId === undefined || !inScope(ctx.scope, page.projectId)) throw new ToolError("ai_project_out_of_scope", { projectId: page.projectId });
  return page;
}

async function kbSpaces(ctx: ToolCtx) {
  const { spaces } = need(await ctx.call("GET", "/kb/spaces"));
  return (spaces as { id: string; kind: string; projectId: string | null; name: string | null }[]).filter((s) => inScope(ctx.scope, s.projectId));
}

const APPROVAL_KIND = "ai.approval_requested";

type Notice = { id: string; kind: string; href: string; projectId: string | null; read: boolean };

/** 收件匣：只留不屬於專案、或專案在 token 範圍內的通知（範圍外專案的標題不給 AI）。最近 100 則。 */
async function scopedNotifications(ctx: ToolCtx, filter: "unread" | "all"): Promise<Notice[]> {
  const r = need(await ctx.call("GET", `/me/notifications?filter=${filter}&limit=100`));
  return (r.items as Notice[]).filter((n) => {
    // 知識庫頁面的通知（提及）在 token 沒有知識庫範圍時不給。
    if (!ctx.scope.kb && n.href.startsWith("/kb/")) return false;
    return n.projectId === null || (typeof n.projectId === "string" && inScope(ctx.scope, n.projectId));
  });
}

async function findTask(ctx: ToolCtx, projectId: string, taskId: string) {
  for (const t of ["general", "circuit", "code"] as const) {
    const res = await ctx.call("GET", `/projects/${projectId}/work-items?tab=${t}&state=all`);
    if (res.status >= 400) continue;
    const item = (res.data.items as any[]).find((i) => i.id === taskId);
    if (item) return item;
  }
  throw new ToolError("not_found", { taskId });
}

const taskView = (i: any) => ({
  id: i.id,
  projectId: i.projectId,
  tab: i.tab,
  source: i.source,
  number: i.number,
  url: i.url,
  title: i.title,
  body: i.body,
  status: i.status,
  priority: i.priority,
  dueDate: i.dueDate,
  assignees: (i.assignees ?? []).map((a: any) => ({ userId: a.userId, name: a.name })),
  labels: (i.labels ?? []).map((l: any) => l.name),
  updatedAt: i.updatedAt,
});

/** 復原用：只記被改到的欄位的舊值。 */
function previousFields(item: any, change: Fields): Fields {
  const prev: Record<string, unknown> = {};
  for (const key of Object.keys(change) as (keyof Fields)[]) {
    prev[key] = key === "assigneeIds" ? (item.assignees ?? []).map((a: any) => a.userId).filter(Boolean) : item[key];
  }
  return prev as Fields;
}

function diff(item: any, change: Fields) {
  const before = previousFields(item, change);
  return Object.keys(change).map((k) => ({ field: k, from: (before as any)[k] ?? null, to: (change as any)[k] ?? null }));
}

const updateManyInput = z.object({
  projectId: uuid,
  updates: z.array(z.object({ taskId: uuid, fields })).min(1).max(100),
});

async function applyUpdates(ctx: ToolCtx, args: z.infer<typeof updateManyInput>): Promise<ToolOutput> {
  requireProject(ctx.scope, args.projectId);
  const undo: UndoStep[] = [];
  const results = [];
  for (const u of args.updates) {
    const item = await findTask(ctx, args.projectId, u.taskId);
    const res = await ctx.call("PATCH", `/projects/${args.projectId}/work-items/${u.taskId}`, u.fields);
    if (res.status >= 400) {
      results.push({ taskId: u.taskId, ok: false, error: res.data?.error ?? `http_${res.status}` });
      continue;
    }
    undo.unshift({ method: "PATCH", path: `/projects/${args.projectId}/work-items/${u.taskId}`, body: previousFields(item, u.fields) });
    results.push({ taskId: u.taskId, ok: true, title: u.fields.title ?? item.title });
  }
  const done = results.filter((r) => r.ok).length;
  if (done === 0) throw new ToolError("update_failed", { results });
  return { data: { results }, summary: `更新 ${done} 個任務`, undo };
}

export const TOOLS = defineTools([
  // ---------- L1 讀 ----------
  {
    name: "whoami",
    title: "查看身分與範圍",
    level: 1,
    description: "目前代表的成員與這個 token 的範圍（可操作的專案、知識庫、動作）。",
    input: z.object({}),
    async run(ctx) {
      const me = need(await ctx.call("GET", "/me"));
      return { data: { user: { id: me.id, name: me.name }, scope: { mode: ctx.scope.mode, projectIds: ctx.scope.projectIds, kb: ctx.scope.kb } }, summary: "查看身分" };
    },
  },
  {
    name: "list_projects",
    title: "列出專案",
    level: 1,
    description: "列出這個 token 範圍內、成員看得到的專案。",
    input: z.object({ archived: z.boolean().default(false) }),
    async run(ctx, args) {
      const { projects } = need(await ctx.call("GET", `/projects?archived=${args.archived}`));
      const list = (projects as any[])
        .filter((p) => inProject(ctx.scope, p.id))
        .map((p) => ({ id: p.id, name: p.name, description: p.description ?? "", status: p.status ?? null, dueDate: p.dueDate ?? null }));
      return { data: { projects: list }, summary: `列出 ${list.length} 個專案` };
    },
  },
  {
    name: "list_members",
    title: "列出成員",
    level: 1,
    description: "列出成員的 id 與名字（指派任務時用）。",
    input: z.object({}),
    async run(ctx) {
      const { users } = need(await ctx.call("GET", "/users"));
      return { data: { members: (users as any[]).map((u) => ({ id: u.id, name: u.name })) }, summary: "列出成員" };
    },
  },
  {
    name: "list_tasks",
    title: "列出任務",
    level: 1,
    description: "列出專案的任務。tab：general 是一般任務，circuit、code 是 GitHub Issue。",
    input: z.object({ projectId: uuid, tab: tab.default("general"), state: z.enum(["open", "completed", "all"]).default("open"), assignee: z.enum(["me"]).optional() }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const q = new URLSearchParams({ tab: args.tab, state: args.state, ...(args.assignee ? { assignee: args.assignee } : {}) });
      const { items } = need(await ctx.call("GET", `/projects/${args.projectId}/work-items?${q}`));
      const list = (items as any[]).slice(0, 200).map(taskView);
      return { data: { tasks: list, truncated: (items as any[]).length > list.length }, summary: `列出 ${list.length} 個任務` };
    },
  },
  {
    name: "get_task",
    title: "讀取任務",
    level: 1,
    description: "讀取一個任務的完整內容。",
    input: z.object({ projectId: uuid, taskId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      return { data: { task: taskView(await findTask(ctx, args.projectId, args.taskId)) }, summary: "讀取任務" };
    },
  },
  {
    name: "my_agenda",
    title: "我的待辦",
    level: 1,
    description: "成員的待辦、即將到期的任務與今明兩天的日程（個人、團隊、專案、任務；不含 Google 日曆）。",
    input: z.object({}),
    async run(ctx) {
      // 只挑任務與日程，絕不原樣轉發總覽的其他區塊（待核准、收件匣、知識庫捷徑、公告是成員本人的，AI 另有專屬工具或不開放）。
      const o = need(await ctx.call("GET", "/overview"));
      const keep = (list: any[]) => list.filter((i) => inProject(ctx.scope, i.projectId)).map((i) => ({ ...taskView(i), projectName: i.projectName ?? "" }));
      // 今日日程另外讀日曆 feed，嚴守 CAL-9：不含 Google，有專案的項目只留範圍內的。
      const day = (offset: number) => new Date(new Date(`${o.today}T00:00:00Z`).getTime() + offset * 86_400_000).toISOString().slice(0, 10);
      const q = new URLSearchParams({ from: `${o.today}T00:00:00Z`, to: `${day(1)}T23:59:59Z`, layers: "personal,team,project,task", tasks: "mine" });
      const feed = await ctx.call("GET", `/calendar/feed?${q}`);
      const calendar =
        feed.status < 400
          ? (feed.data.items as any[]).filter((i) => inScope(ctx.scope, i.projectId)).map((i) => ({ layer: i.layer, title: i.title, start: i.start, end: i.end, allDay: i.allDay, location: i.location, projectId: i.projectId, projectName: i.projectName, taskId: i.workItemId, done: i.done }))
          : [];
      return { data: { today: o.today, myTasks: keep(o.myTasks ?? []), upcoming: keep(o.upcoming ?? []), calendar }, summary: "查看待辦" };
    },
  },
  {
    name: "team_overview",
    title: "團隊總覽",
    level: 1,
    description: "團隊視角的總覽（OVR）：各成員的工作負載、待分派的任務、近 14 天趨勢、狀態與優先級分佈、有風險的專案、卡住的任務、14 天內的里程碑。只含 token 範圍內的專案。",
    input: z.object({ dept: z.string().trim().min(1).max(100).optional() }),
    async run(ctx, args) {
      const q = new URLSearchParams({ scope: "team", ...(args.dept ? { dept: args.dept } : {}) });
      const o = need(await ctx.call("GET", `/overview?${q}`));
      const t = o.team ?? {};
      const keep = (list: any[]) => (list ?? []).filter((i) => inProject(ctx.scope, i.projectId));
      // 路由已依 token 範圍計算；這裡再逐項檢查一次，並且不轉發 actionQueue、kbShortcuts、notices。
      return {
        data: {
          today: o.today,
          workload: t.workload ?? [],
          triage: keep(t.triage).map((i) => ({ ...taskView(i), projectName: i.projectName ?? "" })),
          triageCount: t.triageCount ?? 0,
          trends: t.trends ?? [],
          distribution: t.distribution ?? {},
          totals: t.totals ?? {},
          atRiskProjects: ((t.insights?.atRiskProjects ?? []) as any[]).filter((p) => inProject(ctx.scope, p.id)),
          staleInProgress: keep(t.insights?.staleInProgress).map(taskView),
          milestones: keep(o.milestones),
        },
        summary: "查看團隊總覽",
      };
    },
  },
  {
    name: "list_project_milestones",
    title: "列出專案里程碑",
    level: 1,
    description: "列出專案的里程碑（標題、日期、是否完成）。",
    input: z.object({ projectId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const { milestones } = need(await ctx.call("GET", `/projects/${args.projectId}/milestones`));
      return { data: { milestones }, summary: `列出 ${(milestones as unknown[]).length} 個里程碑` };
    },
  },
  {
    name: "search",
    title: "全站搜尋",
    level: 1,
    description: "全站搜尋任務、PR、知識庫頁面（只回傳 token 範圍內的結果）。",
    input: z.object({ q: z.string().trim().min(1).max(200), limit: z.number().int().min(1).max(50).default(20) }),
    async run(ctx, args) {
      const r = need(await ctx.call("GET", `/search?${new URLSearchParams({ q: args.q, limit: String(args.limit) })}`));
      const spaces = ctx.scope.kb ? new Map((await kbSpaces(ctx)).map((s) => [s.id, s])) : new Map();
      const keep = (list: any[]) => (list ?? []).filter((i) => inProject(ctx.scope, i.projectId));
      // 沒有 spaceId 的結果一律丟掉（預設拒絕）：曾因搜尋結果不帶 spaceId，範圍外專案的頁面標題與摘要漏給 AI。
      const inKb = (list: any[]) => (ctx.scope.kb ? (list ?? []).filter((p) => typeof p.spaceId === "string" && spaces.has(p.spaceId)) : []);
      return { data: { tasks: keep(r.tasks), pulls: keep(r.pulls), pages: inKb(r.pages), rows: inKb(r.rows) }, summary: `搜尋「${args.q}」` };
    },
  },
  {
    name: "list_kb_spaces",
    title: "列出知識庫空間",
    level: 1,
    description: "列出知識庫空間（團隊空間與範圍內專案的空間）。",
    input: z.object({}),
    async run(ctx) {
      return { data: { spaces: await kbSpaces(ctx) }, summary: "列出知識庫空間" };
    },
  },
  {
    name: "list_kb_pages",
    title: "列出知識庫頁面",
    level: 1,
    description: "列出一個知識庫空間的頁面樹。",
    input: z.object({ spaceId: uuid }),
    async run(ctx, args) {
      if (!(await kbSpaces(ctx)).some((s) => s.id === args.spaceId)) throw new ToolError("not_found", { spaceId: args.spaceId });
      const r = need(await ctx.call("GET", `/kb/spaces/${args.spaceId}/pages`));
      const pages = (r.pages as any[]).map((p) => ({ id: p.id, title: p.title, parentId: p.parentId, kind: p.kind, locked: p.locked ?? false }));
      return { data: { pages }, summary: `列出 ${pages.length} 個頁面` };
    },
  },
  {
    name: "read_kb_page",
    title: "讀取知識庫頁面",
    level: 1,
    description: "讀取知識庫頁面的標題與內容（Markdown，保留標題、清單、勾選、表格與程式碼）。",
    input: z.object({ pageId: uuid }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      const text = need(await ctx.call("GET", `/kb/pages/${args.pageId}/text`));
      return {
        data: {
          page: { id: page.id, title: page.title, spaceId: page.spaceId, parentId: page.parentId, canEdit: page.canEdit, locked: page.locked, updatedAt: page.updatedAt },
          // 沒有協作內容（例如資料庫）時退回純文字。
          markdown: text.markdown || text.text,
          truncated: text.truncated,
        },
        summary: `讀取頁面「${page.title}」`,
      };
    },
  },
  {
    name: "list_notifications",
    title: "讀取收件匣",
    level: 1,
    description: "讀取成員的站內收件匣。",
    input: z.object({ filter: z.enum(["unread", "all"]).default("unread"), limit: z.number().int().min(1).max(100).default(30) }),
    async run(ctx, args) {
      const items = (await scopedNotifications(ctx, args.filter)).slice(0, args.limit);
      const unread = args.filter === "unread" ? items.length : (await scopedNotifications(ctx, "unread")).length;
      return { data: { unread, items }, summary: "讀取收件匣" };
    },
  },

  {
    name: "list_calendar",
    title: "查看日曆",
    level: 1,
    description:
      "列出一段期間的日曆（CAL-9）：個人、團隊、專案事件，任務到期日與專案的開始／截止。layer 是分類（personal、team、project、task）。不含成員的 Google 日曆。期間最長 92 天。",
    input: z.object({
      from: z.iso.date(),
      to: z.iso.date(),
      layers: z.array(z.enum(["personal", "team", "project", "task"])).min(1).default(["personal", "team", "project", "task"]),
      tasks: z.enum(["mine", "all"]).default("mine"),
    }),
    async run(ctx, args) {
      const days = (new Date(args.to).getTime() - new Date(args.from).getTime()) / 86_400_000;
      if (days < 0 || days > 92) throw new ToolError("invalid_input", { field: "to" });
      const q = new URLSearchParams({ from: `${args.from}T00:00:00Z`, to: `${args.to}T23:59:59Z`, layers: args.layers.join(","), tasks: args.tasks });
      const r = need(await ctx.call("GET", `/calendar/feed?${q}`));
      // 有專案的項目只留範圍內的；個人與團隊事件不屬於專案。
      const items = (r.items as any[]).filter((i) => inScope(ctx.scope, i.projectId)).map((i) => ({
        eventId: i.eventId, layer: i.layer, title: i.title, start: i.start, end: i.end, allDay: i.allDay, location: i.location, description: i.description,
        projectId: i.projectId, projectName: i.projectName, taskId: i.workItemId, done: i.done, editable: i.editable,
      }));
      return { data: { items }, summary: `查看 ${args.from} 至 ${args.to} 的日曆` };
    },
  },
  // ---------- L2 可復原的寫 ----------
  {
    name: "create_task",
    title: "新增任務",
    level: 2,
    mode: "write",
    description: "在專案的一般任務新增一個任務。復原：刪除這個任務。",
    input: z.object({
      projectId: uuid,
      title: z.string().trim().min(1).max(256),
      body: z.string().max(65536).default(""),
      status: z.enum(NATIVE_STATUSES).default("todo"),
      priority: z.enum(PRIORITIES).nullable().default(null),
      dueDate: z.iso.date().nullable().default(null),
      assigneeIds: z.array(uuid).max(20).default([]),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const { projectId, ...body } = args;
      const item = need(await ctx.call("POST", `/projects/${projectId}/work-items`, { ...body, tab: "general" }));
      return { data: { task: { id: item.id, projectId, title: args.title } }, summary: `新增任務「${args.title}」`, undo: [{ method: "DELETE", path: `/projects/${projectId}/work-items/${item.id}` }] };
    },
  },
  {
    name: "update_task",
    title: "修改任務",
    level: 2,
    mode: "write",
    description: "修改一個任務的標題、內文、狀態、優先度、到期日或負責人。復原：改回原本的值。",
    input: z.object({ projectId: uuid, taskId: uuid, fields }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      if (Object.keys(args.fields).length === 0) throw new ToolError("invalid_input", { field: "fields" });
      const item = await findTask(ctx, args.projectId, args.taskId);
      const updated = need(await ctx.call("PATCH", `/projects/${args.projectId}/work-items/${args.taskId}`, args.fields));
      return {
        data: { taskId: args.taskId, changes: diff(item, args.fields), queuedToGitHub: updated?.queued ?? [] },
        summary: `修改任務「${item.title}」`,
        undo: [{ method: "PATCH", path: `/projects/${args.projectId}/work-items/${args.taskId}`, body: previousFields(item, args.fields) }],
      };
    },
  },
  {
    name: "update_tasks",
    title: "批次修改任務",
    level: 2,
    mode: "write",
    description: "一次修改多個任務。超過門檻（預設 10 筆）時需要成員在收件匣核准。",
    input: updateManyInput,
    levelFor: (args, ctx) => (args.updates.length > ctx.bulkThreshold ? 3 : 2),
    async preview(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const items = [];
      for (const u of args.updates) {
        const item = await findTask(ctx, args.projectId, u.taskId);
        items.push({ taskId: u.taskId, title: item.title, changes: diff(item, u.fields) });
      }
      return { summary: `修改 ${items.length} 個任務`, items };
    },
    run: applyUpdates,
  },
  {
    name: "post_project_update",
    title: "發布專案近況",
    level: 2,
    mode: "write",
    description: "在專案發布一則近況（health：on_track 順利、at_risk 有風險、off_track 落後；summary 是一段摘要）。近況是單向公告，不能留言。復原：刪除這則近況。",
    input: z.object({ projectId: uuid, health: z.enum(["on_track", "at_risk", "off_track"]), summary: z.string().trim().min(1).max(2000) }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const { projectId, ...body } = args;
      const r = need(await ctx.call("POST", `/projects/${projectId}/updates`, body));
      return { data: { update: { id: r.id, projectId, health: args.health } }, summary: `發布專案近況（${args.health}）`, undo: [{ method: "DELETE", path: `/projects/${projectId}/updates/${r.id}` }] };
    },
  },
  {
    name: "create_kb_page",
    title: "新增知識庫頁面",
    level: 2,
    mode: "write",
    description: "在知識庫空間新增頁面，內容以 Markdown 撰寫。團隊空間的頁面必須放在部門頁底下（parentId 填部門頁的 id，可用 list_kb_pages 查）；專案空間可以放最上層。復原：移到垃圾桶。",
    input: z.object({ spaceId: uuid, parentId: uuid.nullable().default(null), title: z.string().trim().min(1).max(200), markdown: z.string().max(200_000).default("") }),
    async run(ctx, args) {
      if (!(await kbSpaces(ctx)).some((s) => s.id === args.spaceId)) throw new ToolError("not_found", { spaceId: args.spaceId });
      const content = `# ${args.title.replace(/\n/g, " ")}\n\n${args.markdown}`;
      const r = need(await ctx.call("POST", `/kb/spaces/${args.spaceId}/import`, { parentId: args.parentId, files: [{ name: `${args.title}.md`, content }] }));
      const page = r.pages[0];
      return { data: { page }, summary: `新增頁面「${page.title}」`, undo: [{ method: "DELETE", path: `/kb/pages/${page.id}` }] };
    },
  },
  {
    name: "append_kb_page",
    title: "追加知識庫內容",
    level: 2,
    mode: "write",
    description: "在知識庫頁面最後追加 Markdown 內容。復原：還原到追加前的版本。",
    input: z.object({ pageId: uuid, markdown: z.string().min(1).max(200_000) }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      const r = need(await ctx.call("POST", `/kb/pages/${args.pageId}/append`, { markdown: args.markdown }));
      return {
        data: { pageId: args.pageId, appendedBlocks: r.blocks },
        summary: `追加內容到「${page.title}」`,
        undo: r.versionId ? [{ method: "POST", path: `/kb/pages/${args.pageId}/versions/${r.versionId}/restore` }] : null,
      };
    },
  },
  {
    name: "trash_kb_page",
    title: "把頁面移到垃圾桶",
    level: 2,
    mode: "write",
    description: "把知識庫頁面移到垃圾桶（可從垃圾桶還原）。復原：從垃圾桶還原。",
    input: z.object({ pageId: uuid }),
    async run(ctx, args) {
      const page = await kbPage(ctx, args.pageId);
      need(await ctx.call("DELETE", `/kb/pages/${args.pageId}`));
      return { data: { pageId: args.pageId }, summary: `把「${page.title}」移到垃圾桶`, undo: [{ method: "POST", path: `/kb/pages/${args.pageId}/restore` }] };
    },
  },
  {
    name: "create_calendar_event",
    title: "新增日曆事件",
    level: 2,
    mode: "write",
    description:
      "在日曆新增事件（CAL-9）。scope：personal 只有本人看得到、team 全組織、project 專案（需要 projectId）。時間用含時區的 ISO（例如 2026-12-01T14:00:00+08:00）；全天事件 allDay=true，start／end 用當天 00:00。復原：刪除這個事件。",
    input: z.object({
      scope: z.enum(["personal", "team", "project"]),
      title: z.string().trim().min(1).max(200),
      start: z.iso.datetime({ offset: true }),
      end: z.iso.datetime({ offset: true }),
      allDay: z.boolean().default(false),
      description: z.string().max(10_000).default(""),
      location: z.string().max(200).default(""),
      projectId: uuid.nullable().default(null),
      taskId: uuid.nullable().default(null),
    }),
    async run(ctx, args) {
      if (args.projectId) requireProject(ctx.scope, args.projectId);
      if (args.taskId && !args.projectId) throw new ToolError("invalid_input", { field: "projectId", hint: "掛在任務上的事件要一併給 projectId" });
      const { taskId, ...rest } = args;
      const e = need(await ctx.call("POST", "/calendar/events", { ...rest, workItemId: taskId }));
      return { data: { event: { id: e.eventId, title: args.title, start: e.start, end: e.end } }, summary: `新增日曆事件「${args.title}」`, undo: [{ method: "DELETE", path: `/calendar/events/${e.eventId}` }] };
    },
  },
  {
    name: "update_calendar_event",
    title: "修改日曆事件",
    level: 2,
    mode: "write",
    description: "修改日曆事件的標題、時間、地點或說明（只有 SuperGrid 的事件，eventId 來自 list_calendar）。復原：改回原本的值。",
    input: z.object({
      eventId: uuid,
      title: z.string().trim().min(1).max(200).optional(),
      start: z.iso.datetime({ offset: true }).optional(),
      end: z.iso.datetime({ offset: true }).optional(),
      allDay: z.boolean().optional(),
      description: z.string().max(10_000).optional(),
      location: z.string().max(200).optional(),
    }),
    async run(ctx, args) {
      const before = need(await ctx.call("GET", `/calendar/events/${args.eventId}`));
      if (before.projectId) requireProject(ctx.scope, before.projectId);
      const { eventId, ...patch } = args;
      need(await ctx.call("PATCH", `/calendar/events/${eventId}`, patch));
      const restore: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) restore[k] = before[k];
      return { data: { eventId }, summary: `修改日曆事件「${before.title}」`, undo: [{ method: "PATCH", path: `/calendar/events/${eventId}`, body: restore }] };
    },
  },
  {
    name: "delete_calendar_event",
    title: "刪除日曆事件",
    level: 2,
    mode: "write",
    description: "刪除 SuperGrid 的日曆事件（可復原）。復原：還原這個事件。",
    input: z.object({ eventId: uuid }),
    async run(ctx, args) {
      const before = need(await ctx.call("GET", `/calendar/events/${args.eventId}`));
      if (before.projectId) requireProject(ctx.scope, before.projectId);
      need(await ctx.call("DELETE", `/calendar/events/${args.eventId}`));
      return { data: { eventId: args.eventId }, summary: `刪除日曆事件「${before.title}」`, undo: [{ method: "POST", path: `/calendar/events/${args.eventId}/restore` }] };
    },
  },
  {
    name: "mark_notifications_read",
    title: "標記通知已讀",
    level: 2,
    mode: "write",
    description: "把收件匣的通知標成已讀（不給 id 則全部）。核准請求的通知只能由成員本人處理，不會被標記。不需要復原。",
    input: z.object({ notificationId: uuid.optional() }),
    async run(ctx, args) {
      // 只碰範圍內的通知；「要求核准」的通知留給成員本人，AI 不能把它藏起來（AI-5）。
      const markable = (await scopedNotifications(ctx, args.notificationId ? "all" : "unread")).filter((n) => n.kind !== APPROVAL_KIND);
      const targets = args.notificationId ? markable.filter((n) => n.id === args.notificationId) : markable.filter((n) => !n.read);
      if (args.notificationId && targets.length === 0) throw new ToolError("not_found", { notificationId: args.notificationId });
      for (const n of targets) need(await ctx.call("POST", `/me/notifications/${n.id}/read`));
      return { data: { marked: targets.length }, summary: `標記 ${targets.length} 則通知已讀`, undo: null };
    },
  },

  // ---------- L3 需人工核准 ----------
  {
    name: "delete_task",
    title: "刪除任務",
    level: 3,
    mode: "delete",
    description: "刪除任務（不可復原，需要成員在收件匣核准）。",
    input: z.object({ projectId: uuid, taskId: uuid }),
    async preview(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const item = await findTask(ctx, args.projectId, args.taskId);
      return { summary: `刪除任務「${item.title}」`, items: [{ taskId: item.id, title: item.title, status: item.status, source: item.source }] };
    },
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      need(await ctx.call("DELETE", `/projects/${args.projectId}/work-items/${args.taskId}`));
      return { data: { deleted: args.taskId }, summary: "刪除任務" };
    },
  },
]);

export function effectiveLevel(tool: ToolDef<any>, args: unknown, ctx: ToolCtx): Level {
  return tool.levelFor ? (Math.max(tool.level, tool.levelFor(args, ctx)) as Level) : tool.level;
}
