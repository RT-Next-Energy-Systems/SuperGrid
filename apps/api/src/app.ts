import { Hono } from "hono";
import type { AuthService } from "./auth/auth.js";
import { type AccessLoader, type AuthEnv, requireUser } from "./auth/middleware.js";
import type { Config } from "./config.js";
import type { Cipher } from "./crypto.js";
import type { Db } from "./db/client.js";
import { clearAllCaches } from "./maintenance/memory.js";
import { githubAccountRoutes, repoViewRoutes, webhookRoutes } from "./github/routes.js";
import type { GitHubService } from "./github/service.js";
import { calendarAccountRoutes } from "./calendar/routes.js";
import { calendarEventRoutes } from "./calendar/events.js";
import { deviceRoutes, touchSession } from "./devices/routes.js";
import { inboxRoutes } from "./inbox/routes.js";
import { invitationRoutes } from "./invitations/routes.js";
import { integrationRoutes, projectIntegrationRoutes } from "./integrations/routes.js";
import { databaseRoutes } from "./kb/database/routes.js";
import { kbRoutes } from "./kb/routes.js";
import { kbSyncedRoutes } from "./kb/synced.js";
import { kbImportRoutes } from "./kb/import.js";
import { kicadLibraryRoutes } from "./kicad/routes.js";
import { kbTaskLinkRoutes } from "./kb/task-links.js";
import { kbTemplateRoutes } from "./kb/templates.js";
import { kbTreeRoutes } from "./kb/tree.js";
import type { KbService } from "./kb/service.js";
import { projectExtrasRoutes } from "./overview/project-extras-routes.js";
import { overviewRoutes, projectActivityRoutes } from "./overview/routes.js";
import { searchRoutes } from "./search/routes.js";
import { loadAccess } from "./permissions/access.js";
import { permissionRoutes } from "./permissions/routes.js";
import { personalNoteRoutes, projectNoteRoutes } from "./notes/routes.js";
import { templateRoutes } from "./templates/routes.js";
import { projectRoutes } from "./projects/routes.js";
import { createBuildService, type BuildService } from "./server-status/build.js";
import { serverStatusRoutes } from "./server-status/routes.js";
import { createFanService, type FanService } from "./server-status/fan.js";
import { createMemoryService, type MemoryService } from "./server-status/memory.js";
import { createServerStatusService, type ServerStatusService } from "./server-status/service.js";
import { publicWorkItemAttachmentRoute, workItemRoutes } from "./work-items/routes.js";
import { mcpRoutes } from "./ai/mcp.js";
import { aiRoutes } from "./ai/routes.js";
import { createAiRuntime } from "./ai/runtime.js";
import type { createRateLimiter } from "./ai/tokens.js";
import { createClientResolver, type FetchJson, oauthUrls } from "./ai/oauth.js";
import { oauthPublicRoutes, oauthSessionRoutes } from "./ai/oauth-routes.js";
import { externalAdminRoutes } from "./external/admin-routes.js";
import { externalPublicRoutes } from "./external/routes.js";

export interface AppDeps {
  auth: AuthService;
  db: Db;
  /** 測試時可替換；預設從資料庫計算。 */
  loadAccess?: AccessLoader;
  config?: Config;
  cipher?: Cipher;
  github?: GitHubService;
  kb?: KbService;
  /** 知識庫選項（測試用：假的書籤連線層、嵌入網域）。 */
  kbOptions?: { embedHosts?: readonly string[]; bookmark?: import("./kb/bookmark.js").BookmarkDeps };
  /** 外部服務（Zulip 驗證與測試訊息）用的 fetch；測試時以假的取代。 */
  fetch?: typeof fetch;
  /** 風扇（SYS-5）；測試時可替換。 */
  fan?: FanService;
  /** 釋放記憶體（SYS-6）；測試時可替換。 */
  memory?: MemoryService;
  /** 版本與建置狀態（SYS-2）；測試時可替換。 */
  build?: BuildService;
  /** 伺服器狀態（SYS-2）；測試時可替換。預設依 GLANCES_URL、PI_METRICS_FILE 建立。 */
  serverStatus?: ServerStatusService;
  /** 日曆頁讀取本人 Google 日曆用的 access token（CAL-7）；沒有時 Google 分類停用。 */
  calendarTokens?: import("./calendar/google.js").TokenProvider;
  /** AI 的限流（AI-8）；測試時可替換。 */
  aiLimiter?: ReturnType<typeof createRateLimiter>;
  /** OAuth 抓 CIMD 文件用（ADR 0042）；測試時以假的取代。 */
  oauthFetch?: FetchJson;
}

/** 站台網址（OAuth 的 issuer 與 MCP 的 resource）；測試與未設定時用開發網址。 */
export function appOauthUrls(config?: Config) {
  return oauthUrls(config?.BETTER_AUTH_URL ?? "http://localhost:5173");
}

export function createApp(deps: AppDeps) {
  const { auth, db, config, cipher, github } = deps;
  const load = deps.loadAccess ?? ((userId: string) => loadAccess(db, userId));
  const app = new Hono().basePath("/api");

  // 請瀏覽器附上裝置型號與系統版本（Client Hints），登入裝置清單才能顯示得更準確（AUTH-8）。
  app.use("*", async (c, next) => {
    await next();
    c.header("accept-ch", "Sec-CH-UA-Platform-Version, Sec-CH-UA-Model");
  });

  // 公開的 route：健康檢查、登入流程、GitHub webhook（以簽章驗證）。
  app.get("/health", (c) => c.json({ status: "ok" }));
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/", webhookRoutes(db, config, github));

  // MCP（AI-1，ADR 0041）：以 AI token 驗證，工具以內部請求呼叫下面的 route（權限檢查與介面相同）。
  const ai = createAiRuntime(db, (request, env) => app.fetch(request, env), { limiter: deps.aiLimiter });
  const urls = appOauthUrls(config);
  const resolveClient = createClientResolver(db, deps.oauthFetch);
  app.route("/", mcpRoutes(db, ai, urls));
  // OAuth（ADR 0042）：token、動態註冊、撤銷不需要登入；同意頁的 API 在下面需要登入的區塊。
  app.route("/", oauthPublicRoutes(db, urls));

  // 外部自架系統整合 API（ADR 0051）：以 sg_svc_ Bearer token 驗證，獨立於瀏覽器 session。
  app.route("/", externalPublicRoutes(db, { github }));

  // 任務附件（GitHub Issue 圖片）：帶有效 HMAC 簽章時不需 session cookie，供 GitHub Camo 代理讀取。
  const attachmentSecret = config?.BETTER_AUTH_SECRET ?? "test-attachment-signing-secret";
  app.route("/", publicWorkItemAttachmentRoute(db, attachmentSecret));

  // 其餘 route 都需要登入（AUTH-1、ADR 0008）。
  const protectedRoutes = new Hono<AuthEnv>();
  protectedRoutes.use("*", requireUser(auth, load));
  protectedRoutes.use("*", touchSession(db));

  protectedRoutes.get("/me", (c) => {
    const { id, name, email, image } = c.get("user");
    const { level, permissions } = c.get("access");
    return c.json({ id, name, email, avatarUrl: image ?? null, level, permissions: [...permissions].sort() });
  });

  protectedRoutes.route("/", deviceRoutes(db));
  protectedRoutes.route("/", aiRoutes(db, ai));
  protectedRoutes.route("/", oauthSessionRoutes(db, urls, resolveClient));
  protectedRoutes.route("/", inboxRoutes(db));
  protectedRoutes.route("/", searchRoutes(db));
  protectedRoutes.route("/", permissionRoutes(db));
  protectedRoutes.route("/", invitationRoutes({ db, config, cipher }));
  protectedRoutes.route("/", projectRoutes(db, config?.APP_TIMEZONE ?? "Asia/Taipei"));
  protectedRoutes.route("/projects/:projectId/work-items", workItemRoutes(db, config?.DATA_DIR, attachmentSecret));
  protectedRoutes.route("/projects/:projectId/repos", repoViewRoutes(db, github));
  protectedRoutes.route("/projects/:projectId/kicad-library", kicadLibraryRoutes(db, github));
  protectedRoutes.route("/projects/:projectId", projectIntegrationRoutes(db));
  protectedRoutes.route("/projects/:projectId", projectActivityRoutes(db));
  protectedRoutes.route("/projects/:projectId", projectExtrasRoutes(db));
  protectedRoutes.route("/projects/:projectId", projectNoteRoutes(db));
  protectedRoutes.route("/", personalNoteRoutes(db));
  protectedRoutes.route("/", templateRoutes(db));
  protectedRoutes.route("/", integrationRoutes({ db, config, cipher, fetch: deps.fetch }));
  protectedRoutes.route("/", externalAdminRoutes(db, cipher));
  protectedRoutes.route("/", calendarAccountRoutes(db));
  protectedRoutes.route("/", calendarEventRoutes(db, { tokenFor: deps.calendarTokens ?? null, fetch: deps.fetch }));
  protectedRoutes.route("/", githubAccountRoutes(db, config));
  const serverStatus = deps.serverStatus ?? createServerStatusService({ glancesUrl: config?.GLANCES_URL, piMetricsFile: config?.PI_METRICS_FILE, fetch: deps.fetch });
  protectedRoutes.route(
    "/",
    serverStatusRoutes(
      serverStatus,
      deps.fan ?? createFanService({ controlFile: config?.FAN_CONTROL_FILE, statusFile: config?.FAN_STATUS_FILE }),
      deps.build ??
        createBuildService({
          version: config?.SG_VERSION,
          commit: config?.SG_COMMIT,
          builtAt: config?.SG_BUILT_AT,
          repo: config?.BUILD_REPO,
          token: config?.BUILD_STATUS_TOKEN,
          updateStatusFile: config?.UPDATE_STATUS_FILE,
          fetch: deps.fetch,
        }),
      deps.memory ?? createMemoryService({ controlFile: config?.MEMORY_CONTROL_FILE, statusFile: config?.MEMORY_STATUS_FILE, onRelease: clearAllCaches }),
    ),
  );
  protectedRoutes.route("/", overviewRoutes(db, config?.APP_TIMEZONE ?? "Asia/Taipei", { serverStatus }));
  protectedRoutes.route("/", kbRoutes(db, deps.kb, config?.DATA_DIR, { embedHosts: deps.kbOptions?.embedHosts ?? config?.EMBED_ALLOWED_HOSTS, bookmark: deps.kbOptions?.bookmark }));
  protectedRoutes.route("/", kbTreeRoutes(db));
  protectedRoutes.route("/", kbTemplateRoutes(db, deps.kb));
  protectedRoutes.route("/", kbTaskLinkRoutes(db));
  protectedRoutes.route("/", kbSyncedRoutes(db));
  protectedRoutes.route("/", kbImportRoutes(db, deps.kb, github));
  protectedRoutes.route("/", databaseRoutes(db, config?.APP_TIMEZONE ?? "Asia/Taipei", config?.DATA_DIR));

  // 未定義的 route 也要先通過登入檢查，避免洩漏 route 是否存在，並避免落入前端 SPA fallback。
  protectedRoutes.all("*", (c) => c.json({ error: "not_found" }, 404));
  app.route("/", protectedRoutes);

  return app;
}
