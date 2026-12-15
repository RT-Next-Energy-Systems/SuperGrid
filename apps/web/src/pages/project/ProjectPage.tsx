// 專案詳情（PRJ-1）：專案標題 + 分頁列 + 分頁內容。被隱藏的分頁不顯示，設定分頁固定顯示（design.md 第 7 節）。
import { BackButton, Landmark } from "@kit/UI";
import { G } from "../../components/app/glyphs";
import { lazy, Suspense, useEffect, useState } from "react";
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { button } from "../../components/app/styles";
import { Badge, Link, LoadError, PROJECT_STATUS_TONE, Skeleton, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { formatFullDate } from "../../lib/format";
import { navigate, useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { ActivityList } from "../OverviewPage";
import { ProjectInfoDrawer } from "./ProjectInfo";
import { RepoTab } from "./RepoTab";
import { EmptyState } from "../../components/app/StateView";
import { Tabs } from "../../components/app/Tabs";
import { SettingsTab } from "./SettingsTab";
import type { ProjectDetail, Tab } from "./types";
import { WorkItemsPanel } from "./WorkItems";

type DetailTab = Tab | "settings";

const ProjectKb = lazy(() => import("./ProjectKb").then((m) => ({ default: m.ProjectKb })));
const NotesPanel = lazy(() => import("../notes/NotesPanel").then((m) => ({ default: m.NotesPanel })));

function GeneralTab({ project }: { project: ProjectDetail }) {
  const { state, reload } = useApi<{ activity: Parameters<typeof ActivityList>[0]["items"] }>(`/projects/${project.id}/activity`);
  return (
    <div className="grid gap-6 @5xl:grid-cols-[minmax(0,1fr)_360px]">
      <WorkItemsPanel project={project} tab="general" repos={[]} onListChanged={() => void reload()} />
      <Landmark as="aside" label={t("overview.activity")} className="flex flex-col gap-2">
        <h2 className="text-base font-medium">{t("overview.activity")}</h2>
        {state.status === "loading" && <Skeleton rows={4} height="h-12" />}
        {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
        {state.status === "ready" && state.data.activity.length === 0 && <EmptyState>{t("overview.noActivity")}</EmptyState>}
        {state.status === "ready" && state.data.activity.length > 0 && (
          <div className="rounded-card border border-border bg-card">
            <ActivityList items={state.data.activity.slice(0, 15)} />
          </div>
        )}
      </Landmark>
    </div>
  );
}

export function ProjectPage({ me, projectId, tab }: { me: Me; projectId: string; tab: string | undefined }) {
  const { state, reload } = useApi<ProjectDetail>(`/projects/${projectId}`);
  const search = useSearch();
  const [infoOpen, setInfoOpen] = useState(false);
  // 分頁可以用路徑（/projects/:id/kb）或查詢參數（/projects/:id?tab=kb&item=…）指定；總覽與指令面板用後者。
  const wantedTab = tab ?? search.get("tab") ?? undefined;
  // 網址指到這個專案沒有的分頁（例如被隱藏的 /mechanical）時，把網址改成實際顯示的分頁，重新整理與分享連結才會一致。
  const shownTabs = state.status === "ready" ? [...state.data.tabs, "settings"] : null;
  const fallbackTab = shownTabs && tab && !shownTabs.includes(tab) ? shownTabs[0] : null;
  useEffect(() => {
    if (fallbackTab) navigate(`/projects/${projectId}/${fallbackTab}${window.location.search}`, { replace: true });
  }, [fallbackTab, projectId]);

  if (state.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-page px-4 py-6">
        <Skeleton rows={8} />
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className="mx-auto w-full max-w-page px-4 py-6">
        <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />
      </main>
    );
  }

  const project = state.data;
  document.title = `${project.name} · ${t("app.name")}`;
  const tabs: DetailTab[] = [...project.tabs, "settings"];
  const current: DetailTab = tabs.includes(wantedTab as DetailTab) ? (wantedTab as DetailTab) : (tabs[0] ?? "settings");

  return (
    // 知識庫分頁不限版心：頁面樹貼著左側導覽列，內容吃滿剩下的寬度（與 /kb 一致）。
    <main className={`@container mx-auto flex w-full flex-col gap-3 px-4 pb-6 ${current === "kb" ? "" : "max-w-page"}`}>
      <PageBar wrap>
        {/* 手機與平板：名稱、狀態、標章留在同一列不換行（名稱過長就截斷），近況按鈕在手機靠右對齊，分頁自成一列（display-modes.md M12）。 */}
        <div className="flex min-w-0 max-w-full items-center gap-x-3 max-md:w-full max-md:flex-nowrap">
          <BackButton label={t("nav.projects")} onClick={() => navigate("/projects")} />
          <PageTitle>
            <Link href={`/projects/${project.id}`} className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              {project.name}
            </Link>
          </PageTitle>
          {project.visibility === "private" && <G.lock size={16} strokeWidth={1.5} aria-label={t("project.private")} className="shrink-0 text-muted-foreground" />}
          <span className="shrink-0"><StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{t(`project.status.${project.status}`)}</StatusDot></span>
          {project.archivedAt && <span className="shrink-0"><Badge tone="warn">{t("project.archived")}</Badge></span>}
          {project.kind !== "standard" && <span className="shrink-0 max-md:hidden"><Badge>{t(`project.kind.${project.kind}`)}</Badge></span>}
          {/* 近況與里程碑（OVR-9、OVR-10）：所有專案都有，不受分頁隱藏與特殊專案的設定鎖定影響。 */}
          <button type="button" className={`${button.sm.ghost} shrink-0 max-md:ml-auto`} onClick={() => setInfoOpen(true)} aria-label={t("projectInfo.title")}>
            <G.milestone size={16} aria-hidden />
            <span className="phone-sr-only">{t("projectInfo.title")}</span>
          </button>
        </div>
        <Tabs
          label={project.name}
          value={current}
          className="basis-full md:ml-2 md:basis-auto"
          items={tabs.map((tb) => ({ value: tb, label: t(`tab.${tb}`), href: `/projects/${project.id}/${tb}` }))}
        />
        {(project.startDate || project.dueDate) && (
          <span className="ml-auto hidden whitespace-nowrap text-xs text-muted-foreground xl:inline">
            {project.startDate && `${formatFullDate(project.startDate)} – `}
            {project.dueDate && formatFullDate(project.dueDate)}
          </span>
        )}
      </PageBar>
      <ProjectInfoDrawer project={project} meId={me.id} open={infoOpen} onClose={() => setInfoOpen(false)} onChanged={() => void reload()} />
      {current === "general" && <GeneralTab project={project} />}
      {current === "circuit" && <RepoTab project={project} category="circuit" onChanged={() => void reload()} />}
      {current === "code" && <RepoTab project={project} category="code" onChanged={() => void reload()} />}
      {current === "mechanical" && <p className="text-sm text-muted-foreground">{t("mechanical.placeholder")}</p>}
      {current === "library" && (
        <RepoTab project={project} category="library" onChanged={() => void reload()} />
      )}
      {current === "kb" && (
        <Suspense fallback={<Skeleton rows={6} />}>
          <ProjectKb project={project} me={me} />
        </Suspense>
      )}
      {current === "notes" && (
        <Suspense fallback={<Skeleton rows={6} />}>
          <NotesPanel scope={{ kind: "project", projectId: project.id, editable: project.access.editableTabs.includes("notes"), members: project.members }} />
        </Suspense>
      )}
      {current === "settings" && <SettingsTab project={project} canDelete={me.permissions.includes("project.manage")} onSaved={reload} />}
    </main>
  );
}
