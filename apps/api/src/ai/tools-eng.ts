// 工程與硬體領域（GitHub PR、CI/ERC/DRC、Git commits、Release、KiCad 專案與零件庫）的唯讀 MCP 工具。
import { z } from "zod";
import { need, requireProject, type ToolDef, uuid } from "./tools-shared.js";

export const ENG_TOOLS: ToolDef<any>[] = [
  {
    name: "get_project_details",
    title: "讀取專案詳情",
    level: 1,
    description: "讀取專案的完整資訊，包含綁定的 GitHub repo 清單（repoId、category、owner、name）、分頁進度、最新近況、下個里程碑與 CI 狀態。",
    input: z.object({ projectId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const p = need(await ctx.call("GET", `/projects/${args.projectId}`));
      return {
        data: {
          project: {
            id: p.id,
            name: p.name,
            description: p.description,
            kind: p.kind,
            status: p.status,
            startDate: p.startDate,
            dueDate: p.dueDate,
            tabs: p.tabs,
            repos: p.repos,
            progress: p.progress,
            latestUpdate: p.latestUpdate,
            nextMilestone: p.nextMilestone,
            ciStatus: p.ciStatus,
            overdueCount: p.overdueCount,
          },
        },
        summary: `讀取專案「${p.name}」詳情`,
      };
    },
  },
  {
    name: "list_repo_pulls",
    title: "列出 Repo PR",
    level: 1,
    description: "列出專案 repo 的 Pull Request 與對應的 CI 結果（repoId 可由 get_project_details 取得）。",
    input: z.object({
      projectId: uuid,
      repoId: uuid,
      state: z.enum(["open", "all"]).default("open"),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/repos/${args.repoId}/pulls?state=${args.state}`));
      return { data: { pulls: r.pulls ?? [] }, summary: `列出 ${(r.pulls ?? []).length} 個 PR` };
    },
  },
  {
    name: "get_repo_ci",
    title: "讀取 Repo CI 與檢查",
    level: 1,
    description: "讀取專案 repo 最新的 CI / ERC / DRC 執行結果與最近 30 次紀錄。",
    input: z.object({ projectId: uuid, repoId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/repos/${args.repoId}/ci`));
      return { data: { latest: r.latest ?? null, runs: r.runs ?? [] }, summary: "讀取 Repo CI 狀態" };
    },
  },
  {
    name: "list_repo_releases",
    title: "列出 Repo Release 與 Tag",
    level: 1,
    description: "列出專案 repo 的發行版本（Releases）與 Git Tags。",
    input: z.object({ projectId: uuid, repoId: uuid }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/repos/${args.repoId}/releases`));
      return { data: { releases: r.releases ?? [], tags: r.tags ?? [] }, summary: `列出 ${(r.releases ?? []).length} 個 Release` };
    },
  },
  {
    name: "list_repo_commits",
    title: "列出 Repo 提交紀錄",
    level: 1,
    description: "列出專案 repo 的分支與近期 Git commits（作者、訊息、時間、SHA）。",
    input: z.object({
      projectId: uuid,
      repoId: uuid,
      branch: z.string().trim().min(1).max(200).optional(),
      limit: z.number().int().min(1).max(100).default(30),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const q = new URLSearchParams({ limit: String(args.limit), ...(args.branch ? { branch: args.branch } : {}) });
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/repos/${args.repoId}/graph?${q}`));
      return {
        data: {
          total: r.total,
          defaultBranch: r.defaultBranch,
          branches: r.branches ?? [],
          commits: (r.rows ?? []).map((cm: any) => ({
            sha: cm.sha,
            shortSha: cm.shortSha,
            message: cm.message,
            author: cm.author,
            committedAt: cm.committedAt,
            refs: cm.refs,
          })),
        },
        summary: `列出 ${(r.rows ?? []).length} 筆 commit`,
      };
    },
  },
  {
    name: "get_repo_kicad",
    title: "讀取 Repo KiCad 專案",
    level: 1,
    description: "讀取專案 repo 內的 KiCad 電路圖與 PCB 來源檔案清單。",
    input: z.object({
      projectId: uuid,
      repoId: uuid,
      sha: z.string().regex(/^[0-9a-f]{7,40}$/i).optional(),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const q = args.sha ? `?sha=${args.sha}` : "";
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/repos/${args.repoId}/kicad${q}`));
      return { data: r, summary: "讀取 Repo KiCad 來源" };
    },
  },
  {
    name: "list_kicad_components",
    title: "搜尋 KiCad 元件庫",
    level: 1,
    description: "列出或搜尋 KiCad 元件庫特殊專案（kind 為 kicad_library）內的零件（名稱、數值、說明、封裝、datasheet）。",
    input: z.object({
      projectId: uuid,
      q: z.string().trim().max(100).optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/kicad-library`));
      const all = (r.components ?? []) as { name: string; value: string; description: string; footprint: string; datasheet: string }[];
      const term = args.q?.toLowerCase();
      const filtered = term
        ? all.filter((c) => [c.name, c.value, c.description, c.footprint].some((f) => f.toLowerCase().includes(term)))
        : all;
      const list = filtered.slice(0, args.limit);
      return {
        data: { sha: r.sha, total: all.length, matched: filtered.length, truncated: filtered.length > list.length, components: list },
        summary: `搜尋 KiCad 元件庫（符合 ${filtered.length} 個，回傳 ${list.length} 個）`,
      };
    },
  },
  {
    name: "get_kicad_component",
    title: "讀取 KiCad 元件詳情",
    level: 1,
    description: "讀取 KiCad 元件庫單一元件的完整屬性、單元數、封裝路徑與 3D 模型資訊。",
    input: z.object({ projectId: uuid, name: z.string().trim().min(1).max(200) }),
    async run(ctx, args) {
      requireProject(ctx.scope, args.projectId);
      const r = need(await ctx.call("GET", `/projects/${args.projectId}/kicad-library/part?${new URLSearchParams({ name: args.name })}`));
      return { data: r, summary: `讀取 KiCad 元件「${args.name}」` };
    },
  },
];
