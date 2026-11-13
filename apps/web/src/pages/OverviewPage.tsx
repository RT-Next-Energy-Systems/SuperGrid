// 總覽（OVR-1、OVR-2）：我的任務、即將到期、近期活動。
import { t, tx } from "../i18n";
import { daysUntil, formatDate, formatRelative } from "../lib/format";
import { useApi } from "../lib/use-api";
import { Avatar } from "../components/app/Avatar";
import { button } from "../components/app/styles";
import { Badge, Link, LoadError, Skeleton } from "../components/app/ui";
import type { WorkItem } from "./project/types";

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

function ItemRow({ item }: { item: WorkItem & { projectName: string } }) {
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={itemHref(item)}
        className="flex min-h-11 items-center gap-3 px-4 py-1.5 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{item.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {item.projectName}
            {item.repo && (
              <span className="font-mono">
                {" "}
                {item.repo.displayName}#{item.number}
              </span>
            )}
          </span>
        </div>
        <Badge>{item.source === "github" ? t("overview.sourceGithub") : t("overview.sourceNative")}</Badge>
        <DueBadge date={item.dueDate} />
      </Link>
    </li>
  );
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

export function OverviewPage() {
  const { state } = useApi<Overview>("/overview");

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-6">
      <h1 className="text-xl font-medium">{t("overview.title")}</h1>
      {state.status === "error" && <LoadError error={state.error} />}
      {state.status === "loading" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton rows={6} height="h-12" />
          <Skeleton rows={6} height="h-12" />
        </div>
      )}
      {state.status === "ready" && (
        <>
          {state.data.myTasks.length === 0 && state.data.upcoming.length === 0 && state.data.activity.length === 0 && (
            <div>
              <Link href="/projects" className={button.primary}>
                {t("nav.projects")}
              </Link>
            </div>
          )}
          {(state.data.myTasks.length > 0 || state.data.upcoming.length > 0) && (
            <div className="grid gap-6 lg:grid-cols-2">
              {state.data.myTasks.length > 0 && (
                <section aria-labelledby="my-tasks" className="flex flex-col gap-2">
                  <h2 id="my-tasks" className="text-sm font-medium">
                    {t("overview.myTasks")} <span className="text-muted-foreground tabular-nums">{state.data.myTasks.length}</span>
                  </h2>
                  <ul className="overflow-hidden rounded-md border bg-card">
                    {state.data.myTasks.map((item) => (
                      <ItemRow key={item.id} item={item} />
                    ))}
                  </ul>
                </section>
              )}
              {state.data.upcoming.length > 0 && (
                <section aria-labelledby="upcoming" className="flex flex-col gap-2">
                  <h2 id="upcoming" className="text-sm font-medium">
                    {t("overview.upcoming")} <span className="text-muted-foreground tabular-nums">{state.data.upcoming.length}</span>
                  </h2>
                  <ul className="overflow-hidden rounded-md border bg-card">
                    {state.data.upcoming.map((item) => (
                      <ItemRow key={item.id} item={item} />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
          {state.data.activity.length > 0 && (
            <section aria-labelledby="activity" className="flex flex-col gap-2">
              <h2 id="activity" className="text-sm font-medium">
                {t("overview.activity")}
              </h2>
              <div className="overflow-hidden rounded-md border bg-card">
                <ActivityList items={state.data.activity} />
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
