// MCP Resources 與 Resource Templates：讓客戶端可直接瀏覽與附加 SuperGrid 專案、知識庫頁面與資料庫。
import type { CurrentUser } from "../auth/auth.js";
import type { AiScope } from "./principal.js";
import type { AiRuntime } from "./runtime.js";
import type { TokenRow } from "./tokens.js";

const UUID_RE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PROJECT_URI = new RegExp(`^supergrid://projects/(${UUID_RE})$`, "i");
const PROJECT_TASKS_URI = new RegExp(`^supergrid://projects/(${UUID_RE})/tasks$`, "i");
const KB_SPACE_URI = new RegExp(`^supergrid://kb/spaces/(${UUID_RE})$`, "i");
const KB_PAGE_URI = new RegExp(`^supergrid://kb/pages/(${UUID_RE})$`, "i");
const KB_DB_URI = new RegExp(`^supergrid://kb/databases/(${UUID_RE})$`, "i");

export function resourceTemplates(scope: AiScope) {
  const list = [
    {
      uriTemplate: "supergrid://projects/{projectId}",
      name: "project_details",
      title: "專案詳情",
      description: "讀取專案基本資訊、Repo 清單、進度、最新近況與 CI 狀態。",
      mimeType: "application/json",
    },
    {
      uriTemplate: "supergrid://projects/{projectId}/tasks",
      name: "project_tasks",
      title: "專案進行中任務",
      description: "讀取專案目前未完成的一般任務清單。",
      mimeType: "application/json",
    },
  ];
  if (scope.kb) {
    list.push(
      {
        uriTemplate: "supergrid://kb/spaces/{spaceId}",
        name: "kb_space_pages",
        title: "知識庫空間頁面樹",
        description: "列出知識庫空間內的所有頁面與資料庫。",
        mimeType: "application/json",
      },
      {
        uriTemplate: "supergrid://kb/pages/{pageId}",
        name: "kb_page",
        title: "知識庫頁面（Markdown）",
        description: "以 Markdown 格式讀取知識庫頁面內容。",
        mimeType: "text/markdown",
      },
      {
        uriTemplate: "supergrid://kb/databases/{databaseId}",
        name: "kb_database",
        title: "知識庫資料庫",
        description: "讀取知識庫資料庫欄位結構與前 50 筆資料列。",
        mimeType: "application/json",
      },
    );
  }
  return list;
}

export async function listResources(runtime: AiRuntime, token: TokenRow, user: CurrentUser, scope: AiScope) {
  const resources: { uri: string; name: string; title?: string; description?: string; mimeType: string }[] = [];

  const projRes = await runtime.callTool(token, user, "list_projects", { archived: false });
  if (!projRes.isError && Array.isArray((projRes.payload.data as any)?.projects)) {
    for (const p of (projRes.payload.data as any).projects) {
      resources.push({
        uri: `supergrid://projects/${p.id}`,
        name: p.name,
        title: `專案：${p.name}`,
        description: p.description || `SuperGrid 專案（${p.status ?? "active"}）`,
        mimeType: "application/json",
      });
    }
  }

  if (scope.kb) {
    const [spacesRes, dbRes] = await Promise.all([
      runtime.callTool(token, user, "list_kb_spaces", {}),
      runtime.callTool(token, user, "list_databases", {}),
    ]);
    if (!spacesRes.isError && Array.isArray((spacesRes.payload.data as any)?.spaces)) {
      for (const s of (spacesRes.payload.data as any).spaces) {
        const label = s.kind === "team" ? "團隊知識庫" : `專案知識庫：${s.name ?? s.projectId}`;
        resources.push({
          uri: `supergrid://kb/spaces/${s.id}`,
          name: label,
          title: label,
          description: "知識庫空間頁面樹",
          mimeType: "application/json",
        });
      }
    }
    if (!dbRes.isError && Array.isArray((dbRes.payload.data as any)?.databases)) {
      for (const d of (dbRes.payload.data as any).databases) {
        resources.push({
          uri: `supergrid://kb/databases/${d.id}`,
          name: d.title || "未命名資料庫",
          title: `資料庫：${d.title || "未命名"}`,
          description: "SuperGrid 知識庫資料庫",
          mimeType: "application/json",
        });
      }
    }
  }

  return resources;
}

export async function readResource(
  runtime: AiRuntime,
  token: TokenRow,
  user: CurrentUser,
  uri: string,
): Promise<{ ok: true; contents: { uri: string; mimeType: string; text: string }[] } | { ok: false; code: number; message: string }> {
  let m: RegExpExecArray | null;
  if ((m = PROJECT_URI.exec(uri))) {
    const res = await runtime.callTool(token, user, "get_project_details", { projectId: m[1]! });
    if (res.isError) return { ok: false, code: -32002, message: String(res.payload.error ?? "Resource not found") };
    return { ok: true, contents: [{ uri, mimeType: "application/json", text: JSON.stringify(res.payload.data, null, 2) }] };
  }
  if ((m = PROJECT_TASKS_URI.exec(uri))) {
    const res = await runtime.callTool(token, user, "list_tasks", { projectId: m[1]!, tab: "general", state: "open" });
    if (res.isError) return { ok: false, code: -32002, message: String(res.payload.error ?? "Resource not found") };
    return { ok: true, contents: [{ uri, mimeType: "application/json", text: JSON.stringify(res.payload.data, null, 2) }] };
  }
  if ((m = KB_SPACE_URI.exec(uri))) {
    const res = await runtime.callTool(token, user, "list_kb_pages", { spaceId: m[1]! });
    if (res.isError) return { ok: false, code: -32002, message: String(res.payload.error ?? "Resource not found") };
    return { ok: true, contents: [{ uri, mimeType: "application/json", text: JSON.stringify(res.payload.data, null, 2) }] };
  }
  if ((m = KB_PAGE_URI.exec(uri))) {
    const res = await runtime.callTool(token, user, "read_kb_page", { pageId: m[1]! });
    if (res.isError) return { ok: false, code: -32002, message: String(res.payload.error ?? "Resource not found") };
    const d = res.payload.data as { page?: { title?: string }; markdown?: string };
    const text = `# ${d.page?.title ?? ""}\n\n${d.markdown ?? ""}`.trim();
    return { ok: true, contents: [{ uri, mimeType: "text/markdown", text }] };
  }
  if ((m = KB_DB_URI.exec(uri))) {
    const res = await runtime.callTool(token, user, "query_database", { databaseId: m[1]!, limit: 50 });
    if (res.isError) return { ok: false, code: -32002, message: String(res.payload.error ?? "Resource not found") };
    return { ok: true, contents: [{ uri, mimeType: "application/json", text: JSON.stringify(res.payload.data, null, 2) }] };
  }
  return { ok: false, code: -32002, message: `Unknown resource URI: ${uri}` };
}
