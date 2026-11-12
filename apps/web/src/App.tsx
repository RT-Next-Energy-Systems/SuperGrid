import { lazy, Suspense, useEffect, useState } from "react";
import { Shell } from "./components/app/Shell";
import { Skeleton } from "./components/app/ui";
import { fetchMe, type MeResult } from "./lib/auth-client";
import { match, navigate, usePath } from "./lib/router";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { AccountPage } from "./pages/settings/AccountPage";
import { IntegrationsPage } from "./pages/settings/IntegrationsPage";
import { MembersRolesPage } from "./pages/settings/MembersRolesPage";

// 重元件延遲載入（design.md 第 12 節）：專案詳情含 Git 樹狀圖、KiCanvas、編輯器；知識庫含 Tiptap。
const ProjectPage = lazy(() => import("./pages/project/ProjectPage").then((m) => ({ default: m.ProjectPage })));
const KbPage = lazy(() => import("./pages/kb/KbPage").then((m) => ({ default: m.KbPage })));

export function App() {
  const [result, setResult] = useState<MeResult | null>(null);
  const path = usePath();

  useEffect(() => {
    void fetchMe().then(setResult);
  }, []);

  // 未登入者一律導向登入頁（AUTH-1）。
  useEffect(() => {
    if (result?.status === "signed-out" && path !== "/login") navigate("/login", { replace: true });
    if (result?.status === "signed-in" && path === "/login") navigate("/", { replace: true });
  }, [result, path]);

  if (!result) {
    // 載入中：與頂列同尺寸的骨架（design.md 第 9 節）。
    return <div aria-hidden className="h-12 border-b border-border bg-surface" />;
  }
  if (result.status !== "signed-in") {
    return <LoginPage unavailable={result.status === "error"} />;
  }

  const { me } = result;
  let page: React.ReactNode = null;
  let params: Record<string, string> | null;

  if (path === "/") page = <OverviewPage />;
  else if (path === "/projects") page = <ProjectsPage me={me} />;
  else if ((params = match("/projects/:id/:tab?", path))) page = <ProjectPage key={params.id} me={me} projectId={params.id!} tab={params.tab} />;
  else if (path === "/kb") page = <KbPage me={me} pageId={null} />;
  else if ((params = match("/kb/:pageId", path))) page = <KbPage me={me} pageId={params.pageId!} />;
  else if (path === "/settings/members") page = <MembersRolesPage me={me} />;
  else if (path === "/settings/integrations") page = <IntegrationsPage me={me} />;
  else if (path === "/settings/account") page = <AccountPage me={me} />;
  else page = <OverviewPage />;

  return (
    <Shell me={me} path={path} onSignedOut={() => setResult({ status: "signed-out" })}>
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-[1200px] px-4 py-6">
            <Skeleton rows={8} />
          </div>
        }
      >
        {page}
      </Suspense>
    </Shell>
  );
}
