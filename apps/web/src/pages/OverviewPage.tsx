// 總覽（OVR-1、OVR-2，版型參考 Linear、Plane、Jira）：問候與摘要數字、我的任務、專案進度、依日期分組的即將到期、近期活動。
import { lazy, Suspense, useState } from "react";
import { EmptyState } from "../components/app/StateView";
import { G } from "../components/app/glyphs";
import { PickerMenu } from "../components/app/PickerMenu";
import { type ApiError, api } from "../lib/api";
import { optimisticPatch } from "./project/optimistic";
import { errorMessage } from "../i18n";
import { navigate } from "../lib/router";
import { showToast } from "../lib/toast";
import { t, tx } from "../i18n";
import { daysUntil, formatDate, formatRelative } from "../lib/format";
import { useApi } from "../lib/use-api";
import { Avatar } from "../components/app/Avatar";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { PriorityIcon, StatusIcon } from "../components/app/icons";
import { Segmented } from "../components/app/Segmented";
import { button } from "../components/app/styles";
import { Badge, Link, LoadError, PROJECT_STATUS_TONE, Skeleton, StatusDot } from "../components/app/ui";
import type { ProjectSummary, WorkItem } from "./project/types";

// 任務詳情抽屜與專案頁共用；點任務才載入（含 Markdown 編輯器，不拖慢總覽）。
const WorkItemDrawer = lazy(() => import("./project/WorkItems").then((m) => ({ default: m.WorkItemDrawer })));
type OverviewItem = WorkItem & { projectName: string };

interface Activity {
  id: number;
  type: string;
  projectId: string;
  projectName: string | null;
  actor: { name: string; avatarUrl: string | null } | null;
  title: string | null;
  subjectUser: string | null;
  to: string | null;
  login: string | null;
  /** AI 代成員執行（AI-6）：例如 "ai:Claude Code"。 */
  via?: string | null;
  /** 事件的目標頁面（任務開抽屜、PR 到 GitHub、知識庫頁面）。 */
  href: string;
  external: boolean;
  createdAt: string;
}

interface Overview {
  today: string;
  myTasks: (WorkItem & { projectName: string })[];
  upcoming: (WorkItem & { projectName: string })[];
  activity: Activity[];
}

export function itemHref(item: { projectId: string; tab: string; id: string }) {
  return `/projects/${item.projectId}?tab=${item.tab}&item=${item.id}`;
}

export function DueBadge({ date }: { date: string | null }) {
  const days = daysUntil(date);
  if (days === null) return null;
  if (days < 0) return <Badge tone="danger">{t("project.overdue", { days: -days })}</Badge>;
  if (days === 0) return <Badge tone="warn">{t("project.dueToday")}</Badge>;
  return <span className="text-xs text-muted-foreground tabular-nums">{formatDate(date)}</span>;
}

function activityText(a: Activity) {
  const params = {
    title: a.title ?? "",
    user: a.subjectUser ?? a.login ?? "",
    status: `「${tx(`task.status.${a.to}`, a.to ?? "")}」`,
    login: a.login ?? "",
  };
  return tx(`activity.${a.type}`, a.type, params);
}

export function ActivityList({ items }: { items: Activity[] }) {
  return (
    <ul className="flex flex-col">
      {items.map((a) => {
        const body = (
          <>
            <span className="pt-0.5">
              <Avatar name={a.actor?.name ?? "?"} src={a.actor?.avatarUrl ?? null} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm">
                <span className="font-medium">{a.actor?.name ?? t("activity.someone")}</span> {activityText(a)}
              </span>
              <span className="text-xs text-muted-foreground">
                {a.projectName}
                <span> {formatRelative(a.createdAt)}</span>
                {a.via?.startsWith("ai:") && <span> · {t("activity.viaAi", { name: a.via.slice(3) })}</span>}
              </span>
            </div>
            {a.external && <G.external size={14} aria-hidden className="mt-1 shrink-0 text-muted-foreground" />}
          </>
        );
        const cls = "flex min-h-12 items-start gap-3 px-4 py-2 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
        return (
          <li key={a.id} className="border-b border-border last:border-b-0">
            {a.external ? (
              <a href={a.href} target="_blank" rel="noreferrer" className={cls}>
                {body}
              </a>
            ) : (
              <Link href={a.href} className={cls}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Stat({ label, value, tone = "default", active = false, onClick }: { label: string; value: number; tone?: "default" | "danger" | "warn"; active?: boolean; onClick: () => void }) {
  const color = tone === "danger" && value > 0 ? "text-danger" : tone === "warn" && value > 0 ? "text-warn" : "text-foreground";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col gap-1 rounded-md border bg-card px-4 py-3 text-left transition-colors duration-120 ease-out hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${active ? "border-foreground/60 bg-accent/40" : ""}`}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`text-2xl font-medium leading-none tabular-nums ${color}`}>{value}</span>
    </button>
  );
}

function Panel({ id, title, count, action, children }: { id: string; title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col rounded-md border bg-card [&_li:last-child]:rounded-b-md">
      <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-1">
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        {count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
        <span className="ml-auto">{action}</span>
      </div>
      {children}
    </section>
  );
}

const NATIVE_STATUSES = ["todo", "in_progress", "done"] as const;
const GITHUB_STATUSES = ["open", "closed"] as const;
const PRIORITIES = [null, "low", "medium", "high", "urgent"] as const;

function TaskRow({ item: serverItem, today, onChanged, onOpen }: { item: OverviewItem; today: string; onChanged: () => Promise<void> | void; onOpen: (item: OverviewItem) => void }) {
  // 樂觀更新：先在畫面上生效，失敗回滾；重新載入完成後以伺服器資料為準。
  const [local, setLocal] = useState<Partial<WorkItem>>({});
  const item: OverviewItem = { ...serverItem, ...local };
  const overdue = item.dueDate !== null && item.dueDate < today;
  const statuses = item.source === "native" ? NATIVE_STATUSES : GITHUB_STATUSES;
  async function patch(changes: Record<string, unknown>) {
    const mine = optimisticPatch(changes);
    setLocal((prev) => ({ ...prev, ...mine }));
    const res = await api("PATCH", `/projects/${item.projectId}/work-items/${item.id}`, changes);
    if (!res.ok) {
      setLocal({});
      return void showToast({ tone: "error", message: errorMessage(res.error as ApiError) });
    }
    await onChanged();
    setLocal({});
  }
  return (
    <li className="flex h-10 items-center gap-1 border-b border-border px-3 last:border-b-0 hover:bg-muted">
      <PickerMenu
        label={t("task.priority")}
        value={item.priority ?? "none"}
        options={PRIORITIES.map((p) => ({ value: (p ?? "none") as string, label: t(`task.priority.${p ?? "none"}`), icon: <PriorityIcon priority={p} /> }))}
        onSelect={(v) => void patch({ priority: v === "none" ? null : v })}
      >
        <PriorityIcon priority={item.priority} />
      </PickerMenu>
      <PickerMenu
        label={t("task.status")}
        value={item.status}
        options={statuses.map((st) => ({ value: st as WorkItem["status"], label: t(`task.status.${st}`), icon: <StatusIcon status={st} /> }))}
        onSelect={(v) => void patch({ status: v })}
      >
        <StatusIcon status={item.status} />
      </PickerMenu>
      <button
        type="button"
        onClick={() => onOpen(serverItem)}
        className="flex h-10 min-w-0 flex-1 items-center gap-3 pl-1 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className={`min-w-0 flex-1 truncate text-sm ${item.isCompleted ? "text-muted-foreground line-through" : ""}`}>{item.title}</span>
        <span className="hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground @lg:inline">
          {item.projectName}
          {item.repo && <span className="font-mono"> {item.repo.displayName}#{item.number}</span>}
        </span>
        <span className={`w-16 shrink-0 text-right text-xs tabular-nums ${overdue ? "text-danger" : "text-muted-foreground"}`}>{item.dueDate ? formatDate(item.dueDate) : ""}</span>
      </button>
    </li>
  );
}

function projectProgress(p: ProjectSummary) {
  const parts = Object.values(p.progress).filter((x): x is { done: number; total: number } => Boolean(x));
  return { done: parts.reduce((n, x) => n + x.done, 0), total: parts.reduce((n, x) => n + x.total, 0) };
}

export function OverviewPage() {
  const { state, reload } = useApi<Overview>("/overview");
  const { state: projectState } = useApi<{ projects: ProjectSummary[] }>("/projects");
  type TaskFilter = "all" | "in_progress" | "todo" | "today" | "overdue";
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [openItem, setOpenItem] = useState<OverviewItem | null>(null);
  const today = state.status === "ready" ? state.data.today : "";
  const projects = (projectState.status === "ready" ? projectState.data.projects : []).filter((p) => !p.archivedAt);

  return (
    <main className="@container mx-auto flex w-full max-w-page flex-col gap-4 px-4 pb-6">
      <PageBar>
        <PageTitle>{t("overview.title")}</PageTitle>
      </PageBar>
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {state.status === "loading" && (
        <div className="grid gap-4">
          <Skeleton rows={2} height="h-16" />
          <Skeleton rows={6} height="h-10" />
        </div>
      )}
      {state.status === "ready" &&
        (() => {
          const { myTasks, upcoming, activity } = state.data;
          const overdue = myTasks.filter((i) => i.dueDate && i.dueDate < today).length;
          const dueToday = new Set([...myTasks, ...upcoming].filter((i) => i.dueDate === today).map((i) => i.id)).size;
          const activeProjects = projects.filter((p) => p.status === "active");
          const active = activeProjects.length;
          const shown = myTasks.filter((i) =>
            filter === "all" ? true : filter === "today" ? i.dueDate === today : filter === "overdue" ? Boolean(i.dueDate && i.dueDate < today) : i.status === filter,
          );
          const list = showAll ? shown : shown.slice(0, 8);
          const empty = myTasks.length === 0 && upcoming.length === 0 && activity.length === 0 && projects.length === 0;
          const days = new Map<string, typeof upcoming>();
          for (const i of upcoming) if (i.dueDate) (days.get(i.dueDate) ?? days.set(i.dueDate, []).get(i.dueDate)!).push(i);

          return (
            <>
              <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
                <Stat label={t("overview.stat.open")} value={myTasks.length} active={filter === "all"} onClick={() => (setFilter("all"), setShowAll(false))} />
                <Stat label={t("overview.stat.today")} value={dueToday} tone="warn" active={filter === "today"} onClick={() => (setFilter(filter === "today" ? "all" : "today"), setShowAll(false))} />
                <Stat label={t("overview.stat.overdue")} value={overdue} tone="danger" active={filter === "overdue"} onClick={() => (setFilter(filter === "overdue" ? "all" : "overdue"), setShowAll(false))} />
                <Stat label={t("overview.stat.projects")} value={active} onClick={() => navigate("/projects")} />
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
                  <Panel
                    id="my-tasks"
                    title={t("overview.myTasks")}
                    count={myTasks.length}
                    action={
                      <div className="flex flex-wrap items-center gap-2">
                        {(filter === "today" || filter === "overdue") && (
                          <button type="button" onClick={() => setFilter("all")} className="inline-flex h-7 items-center gap-1 rounded-full border bg-background pl-2.5 pr-1.5 text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={t("overview.clearFilter")}>
                            {t("overview.filterActive", { name: filter === "today" ? t("overview.stat.today") : t("overview.stat.overdue") })}
                            <G.close size={12} aria-hidden />
                          </button>
                        )}
                      <Segmented
                        label={t("overview.myTasks")}
                        value={(filter === "in_progress" || filter === "todo" ? filter : "all") as "all" | "in_progress" | "todo"}
                        onChange={(v) => {
                          setFilter(v);
                          setShowAll(false);
                        }}
                        options={[
                          { value: "all", label: t("kb.all") },
                          { value: "in_progress", label: t("task.status.in_progress") },
                          { value: "todo", label: t("task.status.todo") },
                        ]}
                      />
                      </div>
                    }
                  >
                    {list.length === 0 ? (
                      <div className="px-4"><EmptyState>{t("overview.noTasks")}</EmptyState></div>
                    ) : (
                      <ul>
                        {list.map((item) => (
                          <TaskRow key={item.id} item={item} today={today} onChanged={reload} onOpen={setOpenItem} />
                        ))}
                      </ul>
                    )}
                    {shown.length > 8 && (
                      <button type="button" onClick={() => setShowAll((v) => !v)} className="h-9 border-t text-sm text-muted-foreground transition-colors duration-120 ease-out hover:bg-muted hover:text-foreground">
                        {showAll ? t("overview.showLess") : t("overview.showAll", { count: shown.length })}
                      </button>
                    )}
                  </Panel>

                  <Panel id="projects" title={t("overview.myProjects")} count={activeProjects.length} action={<Link href="/projects" className="-m-2 inline-flex items-center justify-center p-2 text-xs text-muted-foreground hover:text-foreground max-md:min-h-11 max-md:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11">{t("overview.viewAll")}</Link>}>
                    {activeProjects.length === 0 ? (
                      <div className="px-4"><EmptyState>{t("overview.noProjects")}</EmptyState></div>
                    ) : (
                      <ul>
                        {activeProjects.slice(0, 6).map((p) => {
                          const pr = projectProgress(p);
                          const late = p.dueDate !== null && p.dueDate < today && p.status !== "done";
                          return (
                            <li key={p.id} className="border-b border-border last:border-b-0">
                              <Link href={`/projects/${p.id}`} className="flex h-12 items-center gap-3 px-4 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                                <span className="hidden w-20 shrink-0 @lg:block">
                                  <StatusDot tone={PROJECT_STATUS_TONE[p.status]}>{t(`project.status.${p.status}`)}</StatusDot>
                                </span>
                                <span className="flex w-32 shrink-0 items-center gap-2">
                                  <span role="progressbar" aria-label={p.name} aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.done} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                                    <span className={`block h-full rounded-full ${late ? "bg-danger" : "bg-primary"}`} style={{ width: `${pr.total === 0 ? 0 : Math.round((pr.done / pr.total) * 100)}%` }} />
                                  </span>
                                  <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{pr.done}/{pr.total}</span>
                                </span>
                                <span className={`hidden w-14 shrink-0 text-right text-xs tabular-nums @2xl:block ${late ? "text-danger" : "text-muted-foreground"}`}>{p.dueDate ? formatDate(p.dueDate) : ""}</span>
                                {p.owner && (
                                  <span className="hidden shrink-0 @2xl:block" title={p.owner.name}>
                                    <Avatar name={p.owner.name} src={p.owner.avatarUrl} />
                                  </span>
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Panel>
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                  <Panel id="upcoming" title={t("overview.upcoming")} count={upcoming.length}>
                    {upcoming.length === 0 ? (
                      <div className="px-4"><EmptyState>{t("overview.noUpcoming")}</EmptyState></div>
                    ) : (
                      <ul>
                        {[...days.entries()].map(([date, items]) => {
                          const d = daysUntil(date);
                          return (
                            <li key={date} className="border-b border-border last:border-b-0">
                              <div className="flex h-8 items-center gap-2 bg-muted/50 px-4 text-xs text-muted-foreground">
                                <span className={d === 0 ? "font-medium text-warn" : ""}>{d === 0 ? t("project.dueToday") : d === 1 ? t("overview.tomorrow") : formatDate(date)}</span>
                                <span className="tabular-nums">{items.length}</span>
                              </div>
                              <ul>
                                {items.map((i) => (
                                  <li key={i.id}>
                                    <button type="button" onClick={() => setOpenItem(i)} className="flex min-h-10 w-full flex-col justify-center px-4 py-1.5 text-left transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                      <span className="truncate text-sm">{i.title}</span>
                                      <span className="truncate text-xs text-muted-foreground">{i.projectName}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Panel>

                  <Panel id="activity" title={t("overview.activity")}>
                    {activity.length === 0 ? <div className="px-4"><EmptyState>{t("overview.noActivity")}</EmptyState></div> : <ActivityList items={activity.slice(0, 10)} />}
                  </Panel>
                </div>
              </div>
            </>
          );
        })()}
      {openItem && (
        <Suspense fallback={null}>
          <WorkItemDrawer
            item={openItem}
            projectId={openItem.projectId}
            onClose={() => setOpenItem(null)}
            onChanged={reload}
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
