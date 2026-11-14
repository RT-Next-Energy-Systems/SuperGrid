// 總覽（OVR-1、OVR-2，版型參考 Linear、Plane、Jira）：問候與摘要數字、我的任務、專案進度、依日期分組的即將到期、近期活動。
import { useState } from "react";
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
  createdAt: string;
}

interface Overview {
  today: string;
  myTasks: (WorkItem & { projectName: string })[];
  upcoming: (WorkItem & { projectName: string })[];
  activity: Activity[];
}

export function itemHref(item: { projectId: string; tab: string; id: string }) {
  return `/projects/${item.projectId}/${item.tab}?item=${item.id}`;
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
      {items.map((a) => (
        <li key={a.id} className="flex min-h-12 items-start gap-3 border-b border-border px-4 py-2 last:border-b-0">
          <span className="pt-0.5">
            <Avatar name={a.actor?.name ?? "?"} src={a.actor?.avatarUrl ?? null} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">
              <span className="font-medium">{a.actor?.name ?? t("activity.someone")}</span> {activityText(a)}
            </span>
            <span className="text-xs text-muted-foreground">
              {a.projectName && <Link href={`/projects/${a.projectId}`} className="hover:underline">{a.projectName}</Link>}
              <span className="text-muted-foreground"> {formatRelative(a.createdAt)}</span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value, tone = "default" }: { label: string; value: number; tone?: "default" | "danger" | "warn" }) {
  const color = tone === "danger" && value > 0 ? "text-danger" : tone === "warn" && value > 0 ? "text-warn" : "text-foreground";
  return (
    <div className="flex flex-col gap-1 rounded-md border bg-card px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`text-2xl font-medium leading-none tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

function Panel({ id, title, count, action, children }: { id: string; title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col overflow-hidden rounded-md border bg-card">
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

function TaskRow({ item, today }: { item: WorkItem & { projectName: string }; today: string }) {
  const overdue = item.dueDate !== null && item.dueDate < today;
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={itemHref(item)}
        className="flex h-10 items-center gap-3 px-4 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <PriorityIcon priority={item.priority} />
        <StatusIcon status={item.status} />
        <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
        <span className="hidden max-w-[160px] shrink-0 truncate text-xs text-muted-foreground @lg:inline">
          {item.projectName}
          {item.repo && <span className="font-mono"> {item.repo.displayName}#{item.number}</span>}
        </span>
        <span className={`w-16 shrink-0 text-right text-xs tabular-nums ${overdue ? "text-danger" : "text-muted-foreground"}`}>{item.dueDate ? formatDate(item.dueDate) : ""}</span>
      </Link>
    </li>
  );
}

function projectProgress(p: ProjectSummary) {
  const parts = Object.values(p.progress).filter((x): x is { done: number; total: number } => Boolean(x));
  return { done: parts.reduce((n, x) => n + x.done, 0), total: parts.reduce((n, x) => n + x.total, 0) };
}

export function OverviewPage() {
  const { state } = useApi<Overview>("/overview");
  const { state: projectState } = useApi<{ projects: ProjectSummary[] }>("/projects");
  const [filter, setFilter] = useState<"all" | "in_progress" | "todo">("all");
  const [showAll, setShowAll] = useState(false);
  const today = state.status === "ready" ? state.data.today : "";
  const projects = (projectState.status === "ready" ? projectState.data.projects : []).filter((p) => !p.archivedAt);

  return (
    <main className="@container mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 pb-6">
      <PageBar>
        <PageTitle>{t("overview.title")}</PageTitle>
      </PageBar>
      {state.status === "error" && <LoadError error={state.error} />}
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
          const active = projects.filter((p) => p.status === "active").length;
          const shown = myTasks.filter((i) => filter === "all" || i.status === filter);
          const list = showAll ? shown : shown.slice(0, 8);
          const empty = myTasks.length === 0 && upcoming.length === 0 && activity.length === 0 && projects.length === 0;
          const days = new Map<string, typeof upcoming>();
          for (const i of upcoming) if (i.dueDate) (days.get(i.dueDate) ?? days.set(i.dueDate, []).get(i.dueDate)!).push(i);

          return (
            <>
              <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
                <Stat label={t("overview.stat.open")} value={myTasks.length} />
                <Stat label={t("overview.stat.today")} value={dueToday} tone="warn" />
                <Stat label={t("overview.stat.overdue")} value={overdue} tone="danger" />
                <Stat label={t("overview.stat.projects")} value={active} />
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
                      <Segmented
                        label={t("overview.myTasks")}
                        value={filter}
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
                    }
                  >
                    {list.length === 0 ? (
                      <p className="px-4 py-6 text-sm text-muted-foreground">{t("overview.noTasks")}</p>
                    ) : (
                      <ul>
                        {list.map((item) => (
                          <TaskRow key={item.id} item={item} today={today} />
                        ))}
                      </ul>
                    )}
                    {shown.length > 8 && (
                      <button type="button" onClick={() => setShowAll((v) => !v)} className="h-9 border-t text-sm text-muted-foreground transition-colors duration-120 ease-out hover:bg-muted hover:text-foreground">
                        {showAll ? t("overview.showLess") : t("overview.showAll", { count: shown.length })}
                      </button>
                    )}
                  </Panel>

                  <Panel id="projects" title={t("nav.projects")} count={projects.length} action={<Link href="/projects" className="text-xs text-muted-foreground hover:text-foreground">{t("overview.viewAll")}</Link>}>
                    {projects.length === 0 ? (
                      <p className="px-4 py-6 text-sm text-muted-foreground">{t("overview.noProjects")}</p>
                    ) : (
                      <ul>
                        {projects.slice(0, 6).map((p) => {
                          const pr = projectProgress(p);
                          const late = p.dueDate !== null && p.dueDate < today && p.status !== "done";
                          return (
                            <li key={p.id} className="border-b border-border last:border-b-0">
                              <Link href={`/projects/${p.id}`} className="flex h-12 items-center gap-3 px-4 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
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
                      <p className="px-4 py-6 text-sm text-muted-foreground">{t("overview.noUpcoming")}</p>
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
                                    <Link href={itemHref(i)} className="flex min-h-10 flex-col justify-center px-4 py-1.5 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                                      <span className="truncate text-sm">{i.title}</span>
                                      <span className="truncate text-xs text-muted-foreground">{i.projectName}</span>
                                    </Link>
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
                    {activity.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">{t("overview.noActivity")}</p> : <ActivityList items={activity.slice(0, 10)} />}
                  </Panel>
                </div>
              </div>
            </>
          );
        })()}
    </main>
  );
}
