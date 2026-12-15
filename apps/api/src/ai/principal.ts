// AI 的身分（AI-2、AI-3、AI-7，ADR 0041）：AI 是成員的受限分身。
// MCP 工具以「內部請求」呼叫既有的 route，requireUser 認得這個身分，權限檢查與介面完全相同；
// 這裡再加一層 token 範圍的限制（只減不增）。內部請求只能由同一個行程發出（Hono 的 env），HTTP 無法偽造。
import { AsyncLocalStorage } from "node:async_hooks";
import type { CurrentUser } from "../auth/auth.js";

export type AiMode = "read" | "write" | "delete";

export interface AiScope {
  tokenId: string;
  tokenName: string;
  mode: AiMode;
  projectIds: readonly string[];
  kb: boolean;
}

/** 內部請求的身分。ai 為空表示以成員本人身分執行（例如成員在介面按「復原」）。 */
export interface InternalPrincipal {
  user: CurrentUser;
  ai?: AiScope;
}

export type InternalEnv = { principal?: InternalPrincipal };

/** 目前這次請求是否由 AI 發起；事件會帶上 via（AI-6）。 */
export const aiContext = new AsyncLocalStorage<{ via: string }>();

const UUID = "[0-9a-f-]{36}";
const PROJECT_PATH = new RegExp(`^/projects/(${UUID})(/.*)?$`, "i");

// AI 永遠碰不到的部分（AI-7）：成員與權限、整合、token 本身、專案的成員與 repo 設定、頁面權限與鎖定。
const DENIED = [
  /^\/ai(\/|$)/,
  /^\/oauth(\/|$)/,
  /^\/permissions?/,
  /^\/roles/,
  /^\/members/,
  /^\/member-fields/,
  // 共用範本庫（TSK-9）是全員共用的設定，AI 不改也不讀（建立任務時由成員自己套用）。
  /^\/templates/,
  /^\/invitations/,
  /^\/integrations/,
  /^\/server/,
  /^\/devices/,
  /^\/me\/devices/,
  /^\/me\/calendar/,
  /^\/me\/github/,
  /^\/kb\/settings/,
  /^\/kb\/departments/,
  // 總覽（OVR-11、OVR-12，ADR 0049）：公告由成員管理；日程含成員的 Google 日曆（CAL-9）、警示含伺服器狀態，AI 都不碰。
  /^\/overview\/(notices|agenda|alerts)(\/|$)/,
  // 推送（#65）寫到外部 repo，不能在 SuperGrid 復原。
  new RegExp(`^/kb/pages/${UUID}/(access|lock|permanent|push)$`, "i"),
];
const PROJECT_DENIED = /^\/(members|groups|convert|integrations|notification-rules|pin)(\/|$)/;
const REPO_VIEW_GET = new RegExp(`^/repos/${UUID}/(pulls|ci|releases|graph|kicad)$`, "i");

/** 唯讀 token 可用的 POST（只查詢、不改資料）。 */
const READ_POSTS = [new RegExp(`^/kb/databases/${UUID}/query$`, "i")];

export type GuardResult = { ok: true } | { ok: false; reason: string };

/**
 * token 範圍的檢查（AI-3、AI-7）。成員本人的權限仍由各 route 檢查；這裡只會「再拒絕」，不會放行成員做不到的事。
 * path 不含 /api 前綴。
 */
export function aiRouteAllowed(scope: AiScope, method: string, path: string): GuardResult {
  const m = method.toUpperCase();
  if (DENIED.some((re) => re.test(path))) return { ok: false, reason: "ai_route_denied" };

  if (m !== "GET" && m !== "HEAD") {
    if (scope.mode === "read" && !READ_POSTS.some((re) => re.test(path))) return { ok: false, reason: "ai_read_only" };
    // 可寫的 token 只能把知識庫頁面、資料庫列、日曆事件移到垃圾桶（可復原）；其餘刪除需要「完整」。
    if (m === "DELETE" && scope.mode !== "delete" && !new RegExp(`^/(kb/pages|calendar/events|kb/databases/${UUID}/rows|notes|projects/${UUID}/notes)/${UUID}$`, "i").test(path)) {
      return { ok: false, reason: "ai_delete_not_allowed" };
    }
  }

  const project = PROJECT_PATH.exec(path);
  if (project) {
    if (!scope.projectIds.includes(project[1]!.toLowerCase())) return { ok: false, reason: "ai_project_out_of_scope" };
    const rest = project[2] ?? "";
    if (PROJECT_DENIED.test(rest)) return { ok: false, reason: "ai_route_denied" };
    // repo 管理（新增、改名、移除）不開放；唯讀檢視（PR、CI、Release、Git 圖、KiCad）只允許 GET。
    if (/^\/repos(\/|$)/.test(rest) && !(m === "GET" && REPO_VIEW_GET.test(rest))) return { ok: false, reason: "ai_route_denied" };
    // 專案本身的設定（改名、刪除）不開放；任務、知識庫空間、活動可以。
    if (rest === "" && m !== "GET") return { ok: false, reason: "ai_route_denied" };
    if (rest.startsWith("/kb-space") && !scope.kb) return { ok: false, reason: "ai_kb_out_of_scope" };
    return { ok: true };
  }
  if (path === "/projects") return m === "GET" ? { ok: true } : { ok: false, reason: "ai_route_denied" };
  if (path.startsWith("/kb/")) return scope.kb ? { ok: true } : { ok: false, reason: "ai_kb_out_of_scope" };
  if (path === "/me" || path === "/users" || path === "/search" || path === "/overview") return m === "GET" ? { ok: true } : { ok: false, reason: "ai_route_denied" };
  if (path.startsWith("/me/notifications")) return { ok: true };
  // 日曆（CAL-9）：feed 與事件；專案事件的專案範圍由工具檢查（route 的 projectId 在 body 裡）。
  if (path === "/calendar/feed") return m === "GET" ? { ok: true } : { ok: false, reason: "ai_route_denied" };
  if (path === "/calendar/events" || new RegExp(`^/calendar/events/${UUID}(/restore)?$`, "i").test(path)) return { ok: true };
  // 個人便利貼（NOTE-4）：route 只回登入者自己的，所以不需要專案範圍。
  if (path === "/notes" || new RegExp(`^/notes/${UUID}(/restore)?$`, "i").test(path)) return { ok: true };
  return { ok: false, reason: "ai_route_denied" };
}
