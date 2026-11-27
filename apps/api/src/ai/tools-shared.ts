// MCP 工具共用型別與輔助函式（ADR 0041）。
import { z } from "zod";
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
  /** 需要 token 勾選知識庫權限（AI-3）。 */
  kb?: boolean;
  /** 依參數提高級別（例如一次超過 N 筆，AI-8）。 */
  levelFor?(args: z.infer<S>, ctx: ToolCtx): Level;
  /** L3 必須提供：由伺服器讀取目前資料算出的實際差異（AI-5）。 */
  preview?(ctx: ToolCtx, args: z.infer<S>): Promise<Preview>;
  run(ctx: ToolCtx, args: z.infer<S>): Promise<ToolOutput>;
}

export const uuid = z.uuid();

export const need = (r: CallResult) => {
  if (r.status >= 400) throw new ToolError(r.data?.error ?? `http_${r.status}`, { status: r.status, ...r.data });
  return r.data;
};

export function inScope(scope: AiScope, projectId: string | null | undefined) {
  return !projectId || scope.projectIds.includes(projectId.toLowerCase());
}

/** 一定屬於某個專案的資料（任務、PR、專案本身）：缺 projectId 就拒絕，不像 inScope 把空值當成「不屬於專案」。 */
export function inProject(scope: AiScope, projectId: unknown) {
  return typeof projectId === "string" && projectId.length > 0 && scope.projectIds.includes(projectId.toLowerCase());
}

export function requireProject(scope: AiScope, projectId: string) {
  if (!inScope(scope, projectId)) throw new ToolError("ai_project_out_of_scope", { projectId });
}

/** 知識庫頁面：除了 kb 範圍，專案空間的頁面還要專案在範圍內。 */
export async function kbPage(ctx: ToolCtx, pageId: string) {
  const page = need(await ctx.call("GET", `/kb/pages/${pageId}`));
  // projectId 缺欄位時也拒絕；只有明確為 null（團隊空間）才算不屬於任何專案。
  if (page.projectId === undefined || !inScope(ctx.scope, page.projectId)) throw new ToolError("ai_project_out_of_scope", { projectId: page.projectId });
  return page;
}

export async function kbSpaces(ctx: ToolCtx) {
  const { spaces } = need(await ctx.call("GET", "/kb/spaces"));
  return (spaces as { id: string; kind: string; projectId: string | null; name: string | null }[]).filter((s) => inScope(ctx.scope, s.projectId));
}
