// 總覽（OVR-1 至 OVR-12，ADR 0049；版型參考 Linear、Plane、Jira、Notion Home、Lark、Basecamp）：
// 團隊公告、待我處理、統計卡、我的任務或團隊工作負載、專案進度與健康度、知識庫捷徑；右側是今日日程、即將到期與里程碑、近期活動。
// 各區塊拆在 pages/overview/；ActivityList、DueBadge、itemHref 維持由這個檔案匯出（專案頁與任務列表引用）。
import { Checkbox } from "@/components/ui/checkbox";
import { lazy, Suspense, useRef, useState } from "react";
import { G } from "../components/app/glyphs";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { PageBarFilters } from "../components/app/PageBarFilters";
import { ExpandChevron, Reveal } from "../components/app/Reveal";
import { Segmented } from "../components/app/Segmented";
import { Select } from "../components/app/Select";
import { button } from "../components/app/styles";
import { Link, LoadError, Skeleton } from "../components/app/ui";
import { t } from "../i18n";
import type { Me } from "../lib/auth-client";
import { navigate } from "../lib/router";
import { useApi } from "../lib/use-api";
import { ActivityCard, AgendaCard, UpcomingCard } from "./overview/Aside";
import { QuickTaskDrawer } from "./overview/QuickTask";
import { ActivityList, DueBadge, itemHref, Stat, useOverviewPrefs, useUrlParam } from "./overview/shared";
import { MyTasksCard, TASK_FILTERS, TASK_TABS, type TaskFilter, type TaskTab } from "./overview/Tasks";
import { TEAM_TABS, TeamCard, type TeamTab } from "./overview/Team";
import { ActionRequired, KbShortcutsCard, Noticeboard } from "./overview/Top";
import { ProjectsCard } from "./overview/Projects";
import { type ActivityFilter, type Overview, type OverviewItem, SECTIONS, type Scope } from "./overview/types";
import type { ProjectSummary } from "./project/types";

export { ActivityList, DueBadge, itemHref };

// 任務詳情抽屜與專案頁共用；點任務才載入（含 Markdown 編輯器，不拖慢總覽）。
const WorkItemDrawer = lazy(() => import("./project/WorkItems").then((m) => ({ default: m.WorkItemDrawer })));

export function OverviewPage({ me }: { me: Me }) {
  const [scope, setScope] = useUrlParam<Scope>("scope", "me", ["me", "team"]);
  const [dept, setDept] = useUrlParam<string>("dept", "");
  const [activityFilter, setActivityFilter] = useUrlParam<ActivityFilter>("activity", "all", ["all", "mine", "ai"]);
  const [taskTab, setTaskTab] = useUrlParam<TaskTab>("tasks", "assigned", TASK_TABS);
  const [filter, setFilter] = useUrlParam<TaskFilter>("filter", "all", TASK_FILTERS);
  const [teamTab, setTeamTab] = useUrlParam<TeamTab>("teamTab", "workload", TEAM_TABS);
  const prefs = useOverviewPrefs();
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [openItem, setOpenItem] = useState<OverviewItem | null>(null);

  const query = new URLSearchParams({ scope, activityFilter });
  if (dept) query.set("dept", dept);
  const { state, reload } = useApi<Overview>(`/overview?${query}`);
  const { state: projectState, reload: reloadProjects } = useApi<{ projects: ProjectSummary[] }>("/projects");
  const departments = useApi<{ departments: { id: string; name: string }[] }>("/kb/departments");
  // 切換篩選時先留著上一份資料，不整頁閃回骨架。
  const last = useRef<Overview | null>(null);
  if (state.status === "ready") last.current = state.data;
  const data = state.status === "ready" ? state.data : state.status === "loading" ? last.current : null;

  const projects = (projectState.status === "ready" ? projectState.data.projects : []).filter((p) => !p.archivedAt);
  const reloadAll = async () => {
    await Promise.all([reload(), reloadProjects()]);
  };
  const canManageNotices = me.permissions.includes("overview.notices.manage");
  const quickProjects = projects.filter((p) => p.status !== "done" && p.kind === "standard" && p.access.editableTabs.some((tb) => tb === "general" || tb === "circuit" || tb === "code"));
  const deptNames = departments.state.status === "ready" ? departments.state.data.departments.map((d) => d.name) : [];
  const activeFilters = (scope === "team" ? 1 : 0) + (dept ? 1 : 0);

  return (
    <main className="@container mx-auto flex w-full max-w-page flex-col gap-4 px-4 pb-6">
      <PageBar>
        <PageTitle>{t("overview.title")}</PageTitle>
        <PageBarFilters activeCount={activeFilters}>
          <Segmented
            label={t("overview.scope")}
            value={scope}
            onChange={setScope}
            options={[
              { value: "me", label: t("overview.scope.me") },
              { value: "team", label: t("overview.scope.team") },
            ]}
          />
          <Select size="sm" aria-label={t("task.departments")} value={dept} onChange={(e) => setDept(e.target.value)}>
            <option value="">{t("overview.allDepartments")}</option>
            {deptNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </PageBarFilters>
        <button type="button" className={`${button.sm.primary} ml-auto`} onClick={() => setQuickOpen(true)} disabled={quickProjects.length === 0} aria-label={t("task.new")}>
          <G.add size={16} aria-hidden />
          <span className="max-md:sr-only">{t("task.new")}</span>
        </button>
      </PageBar>

      <div className="flex flex-col gap-2">
        <button type="button" aria-expanded={prefsOpen} onClick={() => setPrefsOpen((v) => !v)} className={`${button.sm.ghost} self-start`}>
          <ExpandChevron open={prefsOpen} size={14} />
          {t("overview.sections")}
        </button>
        <Reveal open={prefsOpen}>
          <div role="group" aria-label={t("overview.sections")} className="flex flex-wrap gap-x-4 gap-y-1">
            {SECTIONS.map((s) => (
              <label key={s} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={prefs.shown(s)} onCheckedChange={() => prefs.toggle(s)} />
                {t(`overview.section.${s}`)}
              </label>
            ))}
          </div>
        </Reveal>
      </div>

      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
      {!data && state.status === "loading" && (
        <div className="grid gap-4">
          <Skeleton rows={2} height="h-16" />
          <Skeleton rows={6} height="h-10" />
        </div>
      )}
      {data &&
        (() => {
          const { today, myTasks } = data;
          const activeProjects = projects.filter((p) => p.status === "active");
          const team = data.team;
          const overdue = myTasks.filter((i) => i.dueDate && i.dueDate < today).length;
          const dueToday = myTasks.filter((i) => i.dueDate === today).length;
          const empty = myTasks.length === 0 && data.upcoming.length === 0 && data.activity.length === 0 && projects.length === 0;
          const pickedTab = (tab: TaskTab, next: TaskFilter) => {
            setTaskTab(tab);
            setFilter(next);
          };
          const pages = [...data.kbShortcuts.favorites, ...data.kbShortcuts.recent].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);

          return (
            <>
              {prefs.shown("notices") && <Noticeboard notices={data.notices} pages={pages} canManage={canManageNotices} reload={reloadAll} />}
              {prefs.shown("actions") && <ActionRequired queue={data.actionQueue} reload={reloadAll} />}

              <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
                {scope === "me" || !team ? (
                  <>
                    <Stat label={t("overview.stat.open")} value={myTasks.length} active={taskTab === "assigned" && filter === "all"} onClick={() => pickedTab("assigned", "all")} />
                    <Stat label={t("overview.stat.today")} value={dueToday} tone="warn" active={filter === "today"} onClick={() => pickedTab("assigned", filter === "today" ? "all" : "today")} />
                    <Stat label={t("overview.stat.overdue")} value={overdue} tone="danger" active={filter === "overdue"} onClick={() => pickedTab("assigned", filter === "overdue" ? "all" : "overdue")} />
                    <Stat label={t("overview.stat.projects")} value={activeProjects.length} onClick={() => navigate("/projects")} />
                  </>
                ) : (
                  <>
                    <Stat label={t("overview.stat.teamOpen")} value={team.totals.open} active={teamTab === "workload"} onClick={() => setTeamTab("workload")} />
                    <Stat label={t("overview.stat.triage")} value={team.triageCount} tone="warn" active={teamTab === "triage"} onClick={() => setTeamTab("triage")} />
                    <Stat label={t("overview.stat.teamOverdue")} value={team.totals.overdue} tone="danger" active={false} onClick={() => setTeamTab("workload")} />
                    <Stat label={t("overview.stat.atRisk")} value={team.insights.atRiskProjects.length} tone="warn" active={teamTab === "risk"} onClick={() => setTeamTab("risk")} />
                  </>
                )}
              </div>

              {empty && (
                <div>
                  <Link href="/projects" className={button.primary}>
                    {t("nav.projects")}
                  </Link>
                </div>
              )}

              <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex min-w-0 flex-col gap-4">
                  {prefs.shown("tasks") &&
                    (scope === "team" && team ? (
                      <TeamCard team={team} today={today} tab={teamTab} setTab={setTeamTab} onChanged={reloadAll} onOpen={setOpenItem} />
                    ) : (
                      <MyTasksCard data={data} tab={taskTab} setTab={setTaskTab} filter={filter} setFilter={setFilter} onChanged={reloadAll} onOpen={setOpenItem} />
                    ))}
                  {prefs.shown("projects") && <ProjectsCard projects={projects} today={today} reload={reloadProjects} />}
                  {prefs.shown("kb") && <KbShortcutsCard favorites={data.kbShortcuts.favorites} recent={data.kbShortcuts.recent} />}
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                  {prefs.shown("agenda") && <AgendaCard />}
                  {prefs.shown("upcoming") && <UpcomingCard key={scope} initial={scope} upcoming={data.upcoming} milestones={data.milestones} meId={me.id} onOpen={setOpenItem} />}
                  {prefs.shown("activity") && <ActivityCard items={data.activity} filter={activityFilter} setFilter={setActivityFilter} />}
                </div>
              </div>
            </>
          );
        })()}

      <QuickTaskDrawer open={quickOpen} projects={quickProjects} onClose={() => setQuickOpen(false)} onCreated={reloadAll} />
      {openItem && (
        <Suspense fallback={null}>
          <WorkItemDrawer
            item={openItem}
            projectId={openItem.projectId}
            onClose={() => setOpenItem(null)}
            onChanged={reloadAll}
            headerAction={
              <Link href={itemHref(openItem)} className={`${button.sm.secondary} pointer-coarse:min-h-11`}>
                {t("task.openProject")}
              </Link>
            }
          />
        </Suspense>
      )}
    </main>
  );
}
