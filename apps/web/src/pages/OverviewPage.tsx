// 總覽（OVR-1 至 OVR-12，ADR 0049、display-modes.md ADR 0050）：
// 三種顯示模式各自針對版面結構最佳化：
// - 手機：精簡優先提示＋2×2 統計卡＋4 個焦點分區（任務／團隊、日程、專案、動態），避免 9 張卡片無限垂直堆疊。
// - 平板直式：雙欄優先提示＋4 格統計卡＋3 個工作區分頁（工作［任務＋雙欄日程與到期］、專案、動態）。
// - 平板橫式（isTabletLandscape）：Supporting Pane 雙欄（左欄焦點分頁：任務／專案／知識庫，右欄：日程／動態），兼顧雙欄脈絡與低捲動負擔。
// - 電腦：完整雙欄高密度總控台（左：任務／專案／知識庫；右：今日日程／即將到期／近期活動）。
// 各區塊拆在 pages/overview/；ActivityList、DueBadge、itemHref 維持由這個檔案匯出（專案頁與任務列表引用）。
import { Checkbox } from "@/components/ui/checkbox";
import { lazy, Suspense, useRef, useState } from "react";
import { G } from "../components/app/glyphs";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { PageBarFilters } from "../components/app/PageBarFilters";
import { Popover } from "../components/app/Popover";
import { Segmented } from "../components/app/Segmented";
import { Select } from "../components/app/Select";
import { Tabs, type TabItem } from "../components/app/Tabs";
import { button } from "../components/app/styles";
import { Link, LoadError, Skeleton } from "../components/app/ui";
import { t } from "../i18n";
import type { Me } from "../lib/auth-client";
import { useDevice } from "../lib/device";
import { navigate } from "../lib/router";
import { useApi } from "../lib/use-api";
import { ActivityCard, AgendaCard, UpcomingCard } from "./overview/Aside";
import { ProjectsCard } from "./overview/Projects";
import { QuickTaskDrawer } from "./overview/QuickTask";
import { ActivityList, DueBadge, itemHref, Stat, useOverviewPrefs, useUrlParam } from "./overview/shared";
import { MyTasksCard, TASK_FILTERS, TASK_TABS, type TaskFilter, type TaskTab } from "./overview/Tasks";
import { TEAM_TABS, TeamCard, type TeamTab } from "./overview/Team";
import { ActionRequired, KbShortcutsCard, Noticeboard } from "./overview/Top";
import { type ActivityFilter, type Overview, type OverviewItem, SECTIONS, type Scope } from "./overview/types";
import type { ProjectSummary } from "./project/types";

export { ActivityList, DueBadge, itemHref };

// 任務詳情抽屜與專案頁共用；點任務才載入（含 Markdown 編輯器，不拖慢總覽）。
const WorkItemDrawer = lazy(() => import("./project/WorkItems").then((m) => ({ default: m.WorkItemDrawer })));

type PhoneHubTab = "tasks" | "schedule" | "projects" | "activity";
type PortraitHubTab = "work" | "projects" | "activity";
type LandscapeMainTab = "tasks" | "projects" | "kb";
type LandscapeSideTab = "schedule" | "activity";

function HubTabLabel({ icon, label, count }: { icon?: React.ReactNode; label: string; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      <span>{label}</span>
      {count !== undefined && count > 0 && <span className="text-xs opacity-75 tabular-nums">{count}</span>}
    </span>
  );
}

export function OverviewPage({ me }: { me: Me }) {
  const { isPhone, isTablet, isTabletLandscape, isDesktop } = useDevice();
  const [scope, setScope] = useUrlParam<Scope>("scope", "me", ["me", "team"]);
  const [dept, setDept] = useUrlParam<string>("dept", "");
  const [activityFilter, setActivityFilter] = useUrlParam<ActivityFilter>("activity", "all", ["all", "mine", "ai"]);
  const [taskTab, setTaskTab] = useUrlParam<TaskTab>("tasks", "assigned", TASK_TABS);
  const [filter, setFilter] = useUrlParam<TaskFilter>("filter", "all", TASK_FILTERS);
  const [teamTab, setTeamTab] = useUrlParam<TeamTab>("teamTab", "workload", TEAM_TABS);
  const prefs = useOverviewPrefs();
  const [prefsAnchor, setPrefsAnchor] = useState<HTMLElement | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [openItem, setOpenItem] = useState<OverviewItem | null>(null);

  // 手機與平板的焦點分區狀態（不寫入網址，避免跨裝置分享連結污染桌面版面）。
  const [phoneTab, setPhoneTab] = useState<PhoneHubTab>("tasks");
  const [portraitTab, setPortraitTab] = useState<PortraitHubTab>("work");
  const [landMainTab, setLandMainTab] = useState<LandscapeMainTab>("tasks");
  const [landSideTab, setLandSideTab] = useState<LandscapeSideTab>("schedule");

  const query = new URLSearchParams({ scope, activityFilter });
  if (dept) query.set("dept", dept);
  const { state, reload } = useApi<Overview>(`/overview?${query}`);
  const { state: projectState, reload: reloadProjects } = useApi<{ projects: ProjectSummary[] }>("/projects");
  const departments = useApi<{ departments: { id: string; name: string }[] }>("/kb/departments");
  // 切換篩選時先留著上一份資料，不整頁閃回骨架。
  const last = useRef<Overview | null>(null);
  if (state.status === "ready") last.current = state.data;
  const data = state.status === "ready" ? state.data : state.status === "loading" ? last.current : null;

  const projects = (projectState.status === "ready" ? projectState.data.projects : []).filter((p) => !p.archivedAt && p.status === "active");
  const reloadAll = async () => {
    await Promise.all([reload(), reloadProjects()]);
  };
  const canManageNotices = me.permissions.includes("overview.notices.manage");
  const quickProjects = projects.filter((p) => p.status !== "done" && p.kind === "standard" && p.access.editableTabs.some((tb) => tb === "general" || tb === "circuit" || tb === "code"));
  const deptNames = departments.state.status === "ready" ? departments.state.data.departments.map((d) => d.name) : [];
  const activeFilters = (scope === "team" ? 1 : 0) + (dept ? 1 : 0);
  const hiddenCount = SECTIONS.filter((s) => !prefs.shown(s)).length;

  const focusTasks = () => {
    setPhoneTab("tasks");
    setPortraitTab("work");
    setLandMainTab("tasks");
  };

  return (
    <main className="@container mx-auto flex w-full max-w-page flex-col gap-3.5 px-4 pb-6 @2xl:gap-4">
      <PageBar>
        <PageTitle>
          <Link href="/" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("overview.title")}
          </Link>
        </PageTitle>
        <PageBarFilters activeCount={activeFilters} label={t("overview.scope")} icon={G.members}>
          <Segmented
            label={t("overview.scope")}
            value={scope}
            onChange={(next) => {
              setScope(next);
              focusTasks();
            }}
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
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {!isPhone && (
            <>
              <button
                ref={setPrefsAnchor}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={prefsOpen}
                aria-label={t("overview.sections")}
                onClick={() => setPrefsOpen((v) => !v)}
                className={button.sm.ghost}
              >
                <G.properties size={16} aria-hidden />
                <span className="phone-sr-only">{t("overview.sections")}</span>
                {hiddenCount > 0 && <span className="rounded-full bg-muted px-1.5 text-2xs font-medium tabular-nums text-muted-foreground">{SECTIONS.length - hiddenCount}/{SECTIONS.length}</span>}
              </button>
              <Popover anchor={prefsAnchor} open={prefsOpen} onClose={() => setPrefsOpen(false)} label={t("overview.sections")} width={240}>
                <div role="group" aria-label={t("overview.sections")} className="flex flex-col gap-0.5 p-2">
                  <p className="pb-1 text-xs text-muted-foreground">{t("overview.sectionsHint")}</p>
                  {SECTIONS.map((s) => (
                    <label key={s} className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-1.5 text-sm hover:bg-muted">
                      <Checkbox checked={prefs.shown(s)} onCheckedChange={() => prefs.toggle(s)} />
                      <span>{t(`overview.section.${s}`)}</span>
                    </label>
                  ))}
                </div>
              </Popover>
            </>
          )}
          <button type="button" className={button.sm.primary} onClick={() => setQuickOpen(true)} disabled={quickProjects.length === 0} aria-label={t("task.new")}>
            <G.add size={16} aria-hidden />
            <span className="phone-sr-only">{t("task.new")}</span>
          </button>
        </div>
      </PageBar>

      {/* 手機與平板的篩選在收合按鈕內：套用「團隊」或特定部門時顯示清晰狀態列，隨時辨識目前視角並一鍵重設。 */}
      {!isDesktop && activeFilters > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs">
          {scope === "team" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-selected px-2.5 py-0.5 font-medium text-selected-foreground">
              <G.members size={12} aria-hidden />
              {t("overview.scope.team")}
            </span>
          )}
          {dept && (
            <span className="inline-flex items-center gap-1 rounded-full border bg-card px-2.5 py-0.5 font-medium text-foreground">
              <G.department size={12} aria-hidden />
              {dept}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setScope("me");
              setDept("");
            }}
            className={`${button.sm.ghost} ml-auto`}
          >
            <G.close size={14} aria-hidden />
            {scope === "team" && !dept ? t("overview.scope.reset") : t("overview.clearFilter")}
          </button>
        </div>
      )}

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
            focusTasks();
          };
          const pickedTeamTab = (next: TeamTab) => {
            setTeamTab(next);
            focusTasks();
          };
          const pages = [...data.kbShortcuts.favorites, ...data.kbShortcuts.recent].filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i);
          const myUpcomingCount = data.upcoming.filter((i) => scope === "team" || i.assignees.some((a) => a.userId === me.id)).length + data.milestones.length;

          const tasksEl = prefs.shown("tasks")
            ? scope === "team" && team
              ? <TeamCard team={team} today={today} tab={teamTab} setTab={setTeamTab} onChanged={reloadAll} onOpen={setOpenItem} />
              : <MyTasksCard data={data} tab={taskTab} setTab={setTaskTab} filter={filter} setFilter={setFilter} onChanged={reloadAll} onOpen={setOpenItem} />
            : null;
          const projectsEl = prefs.shown("projects") ? <ProjectsCard projects={projects} today={today} reload={reloadProjects} /> : null;
          const kbEl = prefs.shown("kb") ? <KbShortcutsCard favorites={data.kbShortcuts.favorites} recent={data.kbShortcuts.recent} /> : null;
          const agendaEl = prefs.shown("agenda") ? <AgendaCard /> : null;
          const upcomingEl = prefs.shown("upcoming") ? <UpcomingCard key={scope} initial={scope} upcoming={data.upcoming} milestones={data.milestones} meId={me.id} onOpen={setOpenItem} /> : null;
          const activityEl = prefs.shown("activity") ? <ActivityCard items={data.activity} filter={activityFilter} setFilter={setActivityFilter} /> : null;

          const hasSchedule = Boolean(agendaEl || upcomingEl);
          const hasProjectsOrKb = Boolean(projectsEl || kbEl);
          const tasksLabel = scope === "team" && team ? t("overview.team") : t("overview.section.tasks");
          const tasksCount = scope === "team" && team ? team.totals.open : myTasks.length;

          return (
            <>
              {/* 優先提示區：有公告或待我處理才呈現；寬度夠時（平板直式起）雙欄並排，單項時自動撐滿，無內容時完全收斂不佔空位。 */}
              {(prefs.shown("notices") || prefs.shown("actions")) && (
                <div className="grid grid-cols-1 items-start gap-2.5 empty:hidden @2xl:grid-cols-2 @2xl:gap-3 [&>*:only-child]:col-span-full">
                  {prefs.shown("actions") && <ActionRequired queue={data.actionQueue} reload={reloadAll} />}
                  {prefs.shown("notices") && <Noticeboard notices={data.notices} pages={pages} canManage={canManageNotices} reload={reloadAll} />}
                </div>
              )}

              {/* KPI 摘要卡：手機 2×2、平板與電腦 4 欄；附語意圖示、警示色階與清晰選取狀態，點按即切換至任務視區。 */}
              <div className="grid grid-cols-2 gap-2.5 @2xl:grid-cols-4 @2xl:gap-3">
                {scope === "me" || !team ? (
                  <>
                    <Stat
                      label={t("overview.stat.open")}
                      value={myTasks.length}
                      icon={<G.task size={16} aria-hidden />}
                      active={taskTab === "assigned" && filter === "all"}
                      onClick={() => pickedTab("assigned", "all")}
                    />
                    <Stat
                      label={t("overview.stat.today")}
                      value={dueToday}
                      icon={<G.calendar size={16} aria-hidden />}
                      tone="warn"
                      active={filter === "today"}
                      onClick={() => pickedTab("assigned", filter === "today" ? "all" : "today")}
                    />
                    <Stat
                      label={t("overview.stat.overdue")}
                      value={overdue}
                      icon={<G.warning size={16} aria-hidden />}
                      tone="danger"
                      active={filter === "overdue"}
                      onClick={() => pickedTab("assigned", filter === "overdue" ? "all" : "overdue")}
                    />
                    <Stat
                      label={t("overview.stat.projects")}
                      value={activeProjects.length}
                      icon={<G.project size={16} aria-hidden />}
                      onClick={() => navigate("/projects")}
                    />
                  </>
                ) : (
                  <>
                    <Stat
                      label={t("overview.stat.teamOpen")}
                      value={team.totals.open}
                      icon={<G.members size={16} aria-hidden />}
                      active={teamTab === "workload"}
                      onClick={() => pickedTeamTab("workload")}
                    />
                    <Stat
                      label={t("overview.stat.triage")}
                      value={team.triageCount}
                      icon={<G.inbox size={16} aria-hidden />}
                      tone="warn"
                      active={teamTab === "triage"}
                      onClick={() => pickedTeamTab("triage")}
                    />
                    <Stat
                      label={t("overview.stat.teamOverdue")}
                      value={team.totals.overdue}
                      icon={<G.warning size={16} aria-hidden />}
                      tone="danger"
                      active={false}
                      onClick={() => pickedTeamTab("workload")}
                    />
                    <Stat
                      label={t("overview.stat.atRisk")}
                      value={team.insights.atRiskProjects.length}
                      icon={<G.project size={16} aria-hidden />}
                      tone="warn"
                      active={teamTab === "risk"}
                      onClick={() => pickedTeamTab("risk")}
                    />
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

              {/* 1. 手機模式：4 個焦點分區（任務／日程／專案／動態），一次只看一個主題，首屏即見任務與關鍵數字。 */}
              {isPhone &&
                (() => {
                  const items: TabItem<PhoneHubTab>[] = [
                    ...(tasksEl
                      ? [{ value: "tasks" as const, label: <HubTabLabel label={tasksLabel} count={tasksCount} /> }]
                      : []),
                    ...(hasSchedule
                      ? [{ value: "schedule" as const, label: <HubTabLabel label={t("overview.hub.schedule")} count={myUpcomingCount} /> }]
                      : []),
                    ...(hasProjectsOrKb
                      ? [{ value: "projects" as const, label: <HubTabLabel label={t("overview.section.projects")} count={activeProjects.length} /> }]
                      : []),
                    ...(activityEl
                      ? [{ value: "activity" as const, label: <HubTabLabel label={t("overview.hub.activity")} /> }]
                      : []),
                  ];
                  if (items.length === 0) return null;
                  const active = items.some((i) => i.value === phoneTab) ? phoneTab : items[0]!.value;
                  return (
                    <div className="flex flex-col gap-3">
                      {items.length > 1 && <Tabs label={t("overview.hub.tabs")} value={active} onChange={setPhoneTab} items={items} />}
                      {active === "tasks" && tasksEl}
                      {active === "schedule" && (
                        <div className="flex flex-col gap-3.5">
                          {agendaEl}
                          {upcomingEl}
                        </div>
                      )}
                      {active === "projects" && (
                        <div className="flex flex-col gap-3.5">
                          {projectsEl}
                          {kbEl}
                        </div>
                      )}
                      {active === "activity" && activityEl}
                    </div>
                  );
                })()}

              {/* 2. 平板直式：3 個工作區分頁（工作［任務＋雙欄日程與到期］／專案［專案＋知識庫］／動態），善用 768px 寬度且消除長捲動。 */}
              {isTablet &&
                !isTabletLandscape &&
                (() => {
                  const hasWork = Boolean(tasksEl || hasSchedule);
                  const items: TabItem<PortraitHubTab>[] = [
                    ...(hasWork
                      ? [{ value: "work" as const, label: <HubTabLabel icon={scope === "team" && team ? <G.members size={14} aria-hidden /> : <G.task size={14} aria-hidden />} label={scope === "team" && team ? t("overview.team") : t("overview.hub.work")} count={tasksCount} /> }]
                      : []),
                    ...(hasProjectsOrKb
                      ? [{ value: "projects" as const, label: <HubTabLabel icon={<G.project size={14} aria-hidden />} label={t("overview.section.projects")} count={activeProjects.length} /> }]
                      : []),
                    ...(activityEl
                      ? [{ value: "activity" as const, label: <HubTabLabel icon={<G.history size={14} aria-hidden />} label={t("overview.hub.activity")} /> }]
                      : []),
                  ];
                  if (items.length === 0) return null;
                  const active = items.some((i) => i.value === portraitTab) ? portraitTab : items[0]!.value;
                  return (
                    <div className="flex flex-col gap-3.5">
                      {items.length > 1 && <Tabs label={t("overview.hub.tabs")} value={active} onChange={setPortraitTab} items={items} />}
                      {active === "work" && (
                        <div className="flex flex-col gap-4">
                          {tasksEl}
                          {hasSchedule && (
                            <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2 [&>*:only-child]:col-span-full">
                              {agendaEl}
                              {upcomingEl}
                            </div>
                          )}
                        </div>
                      )}
                      {active === "projects" && (
                        <div className="flex flex-col gap-4">
                          {projectsEl}
                          {kbEl}
                        </div>
                      )}
                      {active === "activity" && activityEl}
                    </div>
                  );
                })()}

              {/* 3. 平板橫式（Supporting Pane，M15）：左右雙欄各自獨立分頁，兼顧並行視角與 820px 矮螢幕的低捲動節奏。 */}
              {isTabletLandscape &&
                (() => {
                  const leftItems: TabItem<LandscapeMainTab>[] = [
                    ...(tasksEl
                      ? [{ value: "tasks" as const, label: <HubTabLabel icon={scope === "team" && team ? <G.members size={14} aria-hidden /> : <G.task size={14} aria-hidden />} label={tasksLabel} count={tasksCount} /> }]
                      : []),
                    ...(projectsEl
                      ? [{ value: "projects" as const, label: <HubTabLabel icon={<G.project size={14} aria-hidden />} label={t("overview.section.projects")} count={activeProjects.length} /> }]
                      : []),
                    ...(kbEl
                      ? [{ value: "kb" as const, label: <HubTabLabel icon={<G.kb size={14} aria-hidden />} label={t("overview.section.kb")} /> }]
                      : []),
                  ];
                  const rightItems: TabItem<LandscapeSideTab>[] = [
                    ...(hasSchedule
                      ? [{ value: "schedule" as const, label: <HubTabLabel icon={<G.calendarPage size={14} aria-hidden />} label={t("overview.hub.schedule")} count={myUpcomingCount} /> }]
                      : []),
                    ...(activityEl
                      ? [{ value: "activity" as const, label: <HubTabLabel icon={<G.history size={14} aria-hidden />} label={t("overview.hub.activity")} /> }]
                      : []),
                  ];
                  if (leftItems.length === 0 && rightItems.length === 0) return null;
                  const activeLeft = leftItems.some((i) => i.value === landMainTab) ? landMainTab : leftItems[0]?.value;
                  const activeRight = rightItems.some((i) => i.value === landSideTab) ? landSideTab : rightItems[0]?.value;
                  const twoCol = leftItems.length > 0 && rightItems.length > 0;
                  return (
                    <div className={`grid grid-cols-1 items-start gap-4 ${twoCol ? "@4xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
                      {leftItems.length > 0 && (
                        <div className="flex min-w-0 flex-col gap-3">
                          {leftItems.length > 1 && <Tabs label={t("overview.hub.tabs")} value={activeLeft} onChange={setLandMainTab} items={leftItems} />}
                          {activeLeft === "tasks" && tasksEl}
                          {activeLeft === "projects" && projectsEl}
                          {activeLeft === "kb" && kbEl}
                        </div>
                      )}
                      {rightItems.length > 0 && (
                        <div className="flex min-w-0 flex-col gap-3">
                          {rightItems.length > 1 && <Tabs label={t("overview.hub.schedule")} value={activeRight} onChange={setLandSideTab} items={rightItems} />}
                          {activeRight === "schedule" && (
                            <div className="flex flex-col gap-4">
                              {agendaEl}
                              {upcomingEl}
                            </div>
                          )}
                          {activeRight === "activity" && activityEl}
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* 4. 電腦模式：完整高密度雙欄工作台，所有啟用區塊同時展開。 */}
              {isDesktop && (
                <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="flex min-w-0 flex-col gap-4">
                    {tasksEl}
                    {projectsEl}
                    {kbEl}
                  </div>
                  <div className="flex min-w-0 flex-col gap-4">
                    {agendaEl}
                    {upcomingEl}
                    {activityEl}
                  </div>
                </div>
              )}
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
              <Link href={itemHref(openItem)} className={button.sm.secondary}>
                {t("task.openProject")}
              </Link>
            }
          />
        </Suspense>
      )}
    </main>
  );
}
