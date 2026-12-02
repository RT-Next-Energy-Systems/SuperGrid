// 團隊視角（OVR-6）：工作負載、待分派、趨勢與風險。資料來自 GET /overview?scope=team，全部已依成員看得到的專案過濾。
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { LineChart } from "../../components/app/LineChart";
import { Pager, usePage } from "../../components/app/Pager";
import { Segmented } from "../../components/app/Segmented";
import { EmptyState } from "../../components/app/StateView";
import { Tabs } from "../../components/app/Tabs";
import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { formatDate } from "../../lib/format";
import { HealthDot, Panel, TaskRow } from "./shared";
import type { OverviewItem, TeamData } from "./types";

export type TeamTab = "workload" | "triage" | "risk";
export const TEAM_TABS = ["workload", "triage", "risk"] as const;

function Workload({ rows }: { rows: TeamData["workload"] }) {
  const pg = usePage(rows.length, 20, "triagePage");
  if (rows.length === 0) return <div className="px-4"><EmptyState>{t("overview.team.noMembers")}</EmptyState></div>;
  return (
    <>
      <div role="table" aria-label={t("overview.team.workload")} className="flex flex-col">
        <div role="row" className="flex h-8 items-center gap-3 bg-muted/50 px-4 text-xs text-muted-foreground">
          <span role="columnheader" className="min-w-0 flex-1">{t("overview.team.member")}</span>
          <span role="columnheader" className="w-12 shrink-0 text-right">{t("overview.team.open")}</span>
          <span role="columnheader" className="hidden w-12 shrink-0 text-right @lg:block">{t("overview.team.inProgress")}</span>
          <span role="columnheader" className="w-12 shrink-0 text-right">{t("overview.team.overdue")}</span>
          <span role="columnheader" className="hidden w-12 shrink-0 text-right @lg:block">{t("overview.team.done7d")}</span>
        </div>
        {rows.slice(pg.from, pg.to).map((r) => (
          <div key={r.userId} role="row" className="flex min-h-12 items-center gap-3 border-b border-border px-4 py-1.5 text-sm last:border-b-0">
            <span role="cell" className="flex min-w-0 flex-1 items-center gap-2.5">
              <Avatar name={r.name} src={r.avatarUrl} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{r.name}</span>
                <span className="truncate text-xs text-muted-foreground tabular-nums @lg:hidden">
                  {t("overview.team.workloadSummary", { inProgress: r.inProgressCount, done: r.completedLast7dCount })}
                </span>
              </span>
            </span>
            <span role="cell" className="w-12 shrink-0 text-right font-medium tabular-nums">{r.openCount}</span>
            <span role="cell" className="hidden w-12 shrink-0 text-right tabular-nums @lg:block">{r.inProgressCount}</span>
            <span role="cell" className="flex w-12 shrink-0 justify-end tabular-nums">
              {r.overdueCount > 0 ? (
                <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">{r.overdueCount}</span>
              ) : (
                <span className="text-muted-foreground">0</span>
              )}
            </span>
            <span role="cell" className="hidden w-12 shrink-0 text-right tabular-nums text-muted-foreground @lg:block">{r.completedLast7dCount}</span>
          </div>
        ))}
      </div>
      <div className="px-4"><Pager {...pg} total={rows.length} /></div>
    </>
  );
}

function Triage({ items, total, today, onChanged, onOpen }: { items: OverviewItem[]; total: number; today: string; onChanged: () => Promise<void> | void; onOpen: (i: OverviewItem) => void }) {
  const pg = usePage(items.length, 20, "triagePage");
  if (items.length === 0) return <div className="px-4"><EmptyState>{t("overview.team.noTriage")}</EmptyState></div>;
  return (
    <>
      {total > items.length && <p className="px-4 pt-2 text-xs text-muted-foreground">{t("overview.team.triageMore", { shown: items.length, total })}</p>}
      <ul>
        {items.slice(pg.from, pg.to).map((i) => (
          <TaskRow key={i.id} item={i} today={today} onChanged={onChanged} onOpen={onOpen} showAssignees />
        ))}
      </ul>
      <div className="px-4"><Pager {...pg} total={items.length} /></div>
    </>
  );
}

function Distribution({ title, counts, order }: { title: string; counts: Record<string, number>; order: { key: string; label: string }[] }) {
  const total = order.reduce((n, o) => n + (counts[o.key] ?? 0), 0);
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {order.map((o) => {
        const n = counts[o.key] ?? 0;
        return (
          <div key={o.key} className="flex items-center gap-2 text-xs">
            <span className="w-14 shrink-0">{o.label}</span>
            <span role="progressbar" aria-label={o.label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n} className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
              <span className="block h-full rounded-full bg-primary" style={{ width: `${total === 0 ? 0 : Math.round((n / total) * 100)}%` }} />
            </span>
            <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{n}</span>
          </div>
        );
      })}
    </div>
  );
}

function Risk({ team, today, onChanged, onOpen }: { team: TeamData; today: string; onChanged: () => Promise<void> | void; onOpen: (i: OverviewItem) => void }) {
  const { trends, distribution, insights } = team;
  const created = trends.map((d) => d.created);
  const completed = trends.map((d) => d.completed);
  return (
    <div className="flex flex-col gap-4 p-4">
      <LineChart
        label={t("overview.team.trend")}
        capacity={trends.length}
        height="h-24"
        format={(v) => String(Math.round(v))}
        series={[
          { label: t("overview.team.created"), values: created, color: "var(--primary)" },
          { label: t("overview.team.completed"), values: completed, color: "var(--ok)" },
        ]}
      />
      <div className="grid gap-4 @xl:grid-cols-2">
        <Distribution
          title={t("task.status")}
          counts={distribution.status}
          order={[
            { key: "todo", label: t("task.status.todo") },
            { key: "open", label: t("task.status.open") },
            { key: "in_progress", label: t("task.status.in_progress") },
            { key: "in_review", label: t("task.status.in_review") },
          ]}
        />
        <Distribution
          title={t("task.priority")}
          counts={distribution.priority}
          order={[
            { key: "urgent", label: t("task.priority.urgent") },
            { key: "high", label: t("task.priority.high") },
            { key: "medium", label: t("task.priority.medium") },
            { key: "low", label: t("task.priority.low") },
            { key: "none", label: t("task.priority.none") },
          ]}
        />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground">{t("overview.team.atRisk")}</h3>
        {insights.atRiskProjects.length === 0 ? (
          <EmptyState compact>{t("overview.team.noRisk")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {insights.atRiskProjects.map((p) => (
              <li key={p.id} className="border-b border-border last:border-b-0">
                <Link href={`/projects/${p.id}`} className="flex min-h-12 items-center gap-3 px-2 py-1.5 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{p.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{p.reasons.map((r) => t(`overview.team.reason.${r}`)).join("、")}</span>
                  </span>
                  {p.health && <HealthDot health={p.health} />}
                  <span className={`w-14 shrink-0 text-right text-xs tabular-nums ${p.dueDate && p.dueDate < today ? "text-danger" : "text-muted-foreground"}`}>{p.dueDate ? formatDate(p.dueDate) : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-xs font-medium text-muted-foreground">{t("overview.team.stale")}</h3>
        {insights.staleInProgress.length === 0 ? (
          <EmptyState compact>{t("overview.team.noStale")}</EmptyState>
        ) : (
          <ul className="-mx-3">
            {insights.staleInProgress.map((i) => (
              <TaskRow key={i.id} item={i} today={today} onChanged={onChanged} onOpen={onOpen} showAssignees />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function TeamCard({ team, today, tab, setTab, onChanged, onOpen }: { team: TeamData; today: string; tab: TeamTab; setTab: (v: TeamTab) => void; onChanged: () => Promise<void> | void; onOpen: (i: OverviewItem) => void }) {
  const { isDesktop } = useDevice();
  const options = [
    { value: "workload" as const, label: t("overview.team.workload") },
    { value: "triage" as const, label: `${t("overview.team.triage")} ${team.triageCount}` },
    { value: "risk" as const, label: t("overview.team.riskTab") },
  ];
  return (
    <Panel
      id="team"
      title={t("overview.team")}
      icon={<G.members size={16} aria-hidden />}
      action={isDesktop ? <Tabs label={t("overview.team")} value={tab} onChange={setTab} items={options} /> : undefined}
    >
      {!isDesktop && (
        <div className="border-b px-3.5 py-2">
          <Segmented label={t("overview.team")} value={tab} onChange={setTab} options={options} />
        </div>
      )}
      {tab === "workload" && <Workload rows={team.workload} />}
      {tab === "triage" && <Triage items={team.triage} total={team.triageCount} today={today} onChanged={onChanged} onOpen={onOpen} />}
      {tab === "risk" && <Risk team={team} today={today} onChanged={onChanged} onOpen={onOpen} />}
    </Panel>
  );
}
