import { lazy, Suspense, useEffect, useState } from "react";
import { Shell } from "./components/app/Shell";
import { button } from "./components/app/styles";
import { Link, Skeleton } from "./components/app/ui";
import { t } from "./i18n";
import { fetchMe, type MeResult, safeNext } from "./lib/auth-client";
import { match, navigate, pageKey, usePath } from "./lib/router";
import { LoginPage } from "./pages/LoginPage";
import { InboxPage } from "./pages/InboxPage";
import { OverviewPage } from "./pages/OverviewPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { AccountPage } from "./pages/settings/AccountPage";
import { AiAccessPage } from "./pages/settings/AiAccessPage";
import { AiActivityPage } from "./pages/settings/AiActivityPage";
import { OAuthConsentPage } from "./pages/OAuthConsentPage";
import { DepartmentsPage } from "./pages/settings/DepartmentsPage";
import { IntegrationsPage } from "./pages/settings/IntegrationsPage";
import { ServerStatusPage } from "./pages/settings/ServerStatusPage";
import { InvitationsPage } from "./pages/settings/InvitationsPage";
import { ErrorBoundary } from "./components/app/ErrorBoundary";
import { InvitePage } from "./pages/InvitePage";
import { MembersRolesPage } from "./pages/settings/MembersRolesPage";

// 重元件延遲載入（design.md 第 12 節）：專案詳情含 Git 樹狀圖、KiCanvas、編輯器；知識庫含 Tiptap。
const ProjectPage = lazy(() => import("./pages/project/ProjectPage").then((m) => ({ default: m.ProjectPage })));
const KbPage = lazy(() => import("./pages/kb/KbPage").then((m) => ({ default: m.KbPage })));
// 日曆頁與 date-fns 動態載入（NFR-6）。
const CalendarPage = lazy(() => import("./pages/calendar/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const NotesPage = lazy(() => import("./pages/notes/NotesPage").then((m) => ({ default: m.NotesPage })));

function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col items-start gap-4 px-4 py-6">
      <p className="text-sm text-muted-foreground">{t("error.pageNotFound")}</p>
      <Link href="/" className={button.primary}>
        {t("nav.backHome")}
      </Link>
    </main>
  );
}

export function App() {
  const [result, setResult] = useState<MeResult | null>(null);
  const path = usePath();

  useEffect(() => {
    void fetchMe().then(setResult);
  }, []);

  // 未登入者一律導向登入頁（AUTH-1）。
  useEffect(() => {
    // 登入後回到原本要去的頁面（深層連結不會掉回首頁）。
    if (result?.status === "signed-out" && path !== "/login") {
      const here = path + window.location.search;
      navigate(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`, { replace: true });
    }
    if (result?.status === "signed-in" && path === "/login") navigate(safeNext(new URLSearchParams(window.location.search).get("next")), { replace: true });
  }, [result, path]);

  // 分頁標題跟著頁面走，瀏覽器的分頁列與歷史紀錄才看得出在哪一頁。
  useEffect(() => {
    const names: [string, string][] = [["/inbox", t("nav.inbox")], ["/projects", t("nav.projects")], ["/kb", t("nav.kb")], ["/calendar", t("nav.calendar")], ["/notes", t("nav.notes")], ["/settings", t("nav.settings")]];
    const hit = path === "/" ? t("nav.home") : names.find(([p]) => path.startsWith(p))?.[1];
    if (!path.startsWith("/projects/")) document.title = hit ? `${hit} · ${t("app.name")}` : t("app.name");
  }, [path]);

  if (!result) {
    // 載入中：與頂列同尺寸的骨架（design.md 第 9 節）。
    return <div aria-hidden className="h-12 border-b border-border bg-card" />;
  }
  if (result.status !== "signed-in") {
    return <LoginPage unavailable={result.status === "error"} />;
  }

  const { me } = result;
  // OAuth 同意頁（ADR 0042）：從 AI 客戶端開啟的獨立頁面，不套外框。
  if (path === "/oauth/authorize") return <OAuthConsentPage me={me} />;
  let page: React.ReactNode = null;
  let params: Record<string, string> | null;

  if (path === "/") page = <OverviewPage me={me} />;
  else if (path === "/inbox") page = <InboxPage />;
  else if (path === "/calendar") page = <CalendarPage me={me} />;
  else if (path === "/notes") page = <NotesPage />;
  else if (path === "/projects") page = <ProjectsPage me={me} />;
  else if ((params = match("/projects/:id/:tab?", path))) page = <ProjectPage key={params.id} me={me} projectId={params.id!} tab={params.tab} />;
  else if (path === "/kb") page = <KbPage me={me} pageId={null} />;
  else if ((params = match("/kb/:pageId", path))) page = <KbPage me={me} pageId={params.pageId!} />;
  else if (path === "/settings/members") page = <MembersRolesPage me={me} tab="members" />;
  else if (path === "/settings/roles") page = <MembersRolesPage me={me} tab="roles" />;
  else if (path === "/settings/departments") page = <DepartmentsPage me={me} />;
  else if (path === "/settings/integrations") page = <IntegrationsPage me={me} />;
  else if (path === "/settings/server") page = <ServerStatusPage me={me} />;
  else if (path === "/settings/invitations") page = <InvitationsPage me={me} />;
  else if ((params = match("/invite/:token", path))) page = <InvitePage key={params.token} token={params.token!} />;
  else if (path === "/settings/account") page = <AccountPage me={me} />;
  else if (path === "/settings/ai") page = <AiAccessPage me={me} />;
  else if (path === "/settings/ai/activity") page = <AiActivityPage me={me} />;
  else page = <NotFound />;

  return (
    <Shell me={me} path={path}>
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-page px-4 py-6">
            <Skeleton rows={8} />
          </div>
        }
      >
        <ErrorBoundary key={pageKey(path)}>
          {/* 日曆頁自己管理捲動（月格、時間軸在內容區內捲動，頂列與日期導覽不跟著捲走），需要確定的高度。 */}
          <div className={path === "/calendar" ? "h-full" : undefined}>{page}</div>
        </ErrorBoundary>
      </Suspense>
    </Shell>
  );
}
