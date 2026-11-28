// 總覽右側的輔助欄（OVR-7）：今日日程、即將到期與里程碑、近期活動。
// 今日日程自己載入（GET /overview/agenda，Google 慢或失敗只影響這一塊，不拖慢總覽首屏）。
import { useMemo, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { ExpandChevron, Reveal } from "../../components/app/Reveal";
import { Segmented } from "../../components/app/Segmented";
import { EmptyState } from "../../components/app/StateView";
import { Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { daysUntil, formatDate } from "../../lib/format";
import { useApi } from "../../lib/use-api";
import { coversDay, type FeedItem, type GoogleStatus, itemTimeText } from "../calendar/model";
import { ActivityList, Panel, ViewAll } from "./shared";
import type { Activity, ActivityFilter, Milestone, OverviewItem } from "./types";

function dayRange() {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 2);
  to.setMilliseconds(-1);
  return { from, to };
}

function AgendaRow({ item, compact }: { item: FeedItem; compact: boolean }) {
  const href = item.eventId ? `/calendar?event=${item.eventId}` : item.href;
  const external = item.layer === "google" && href !== null;
  const body = (
    <>
      <span aria-hidden className={`cal-${item.layer} mt-1 h-8 w-1 shrink-0 rounded-full bg-(--cal-fg)`} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate text-sm font-medium ${item.done ? "font-normal text-muted-foreground line-through" : ""}`}>{item.title}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {item.allDay ? t("cal.allDay") : itemTimeText(item)}
          {item.projectName ? `・${item.projectName}` : ""}
          {compact ? `・${t(`cal.layer.${item.layer}`)}` : ""}
        </span>
      </span>
      {!compact && <span className={`cal-${item.layer} mt-0.5 shrink-0 rounded-sm bg-(--cal-bg) px-1.5 py-0.5 text-2xs font-medium text-(--cal-fg)`}>{t(`cal.layer.${item.layer}`)}</span>}
    </>
  );
  const cls = "flex min-h-12 items-start gap-3 border-b border-border px-4 py-2.5 last:border-b-0 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
  if (!href) return <div className={cls}>{body}</div>;
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {body}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {body}
    </Link>
  );
}

export function AgendaCard() {
  const { isPhone } = useDevice();
  const range = useMemo(dayRange, []);
  const q = new URLSearchParams({ from: range.from.toISOString(), to: range.to.toISOString() });
  const { state, reload } = useApi<{ items: FeedItem[]; google: GoogleStatus }>(`/overview/agenda?${q}`);
  const tomorrow = new Date(range.from);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const todayCount = state.status === "ready" ? state.data.items.filter((i) => coversDay(i, range.from)).length : undefined;
  return (
    <Panel id="agenda" title={t("overview.agenda")} icon={<G.calendarPage size={16} aria-hidden />} count={todayCount} action={<ViewAll href="/calendar" />}>
      {state.status === "loading" && (
        <div className="p-4">
          <Skeleton rows={3} height="h-10" />
        </div>
      )}
      {state.status === "error" && (
        <div className="p-4">
          <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />
        </div>
      )}
      {state.status === "ready" &&
        (() => {
          const { items, google } = state.data;
          const today = items.filter((i) => coversDay(i, range.from));
          const next = items.filter((i) => coversDay(i, tomorrow) && !today.includes(i));
          return (
            <>
              {google === "error" || google === "auth_error" ? <p className="border-b px-4 py-2 text-xs text-warn">{t(google === "auth_error" ? "overview.agenda.googleAuth" : "overview.agenda.googleError")}</p> : null}
              {today.length === 0 && next.length === 0 ? (
                <div className="px-4">
                  <EmptyState>{t("overview.agenda.empty")}</EmptyState>
                </div>
              ) : (
                <>
                  {today.length > 0 && today.map((i) => <AgendaRow key={i.key} item={i} compact={isPhone} />)}
                  {today.length === 0 && (
                    <div className="px-4">
                      <EmptyState compact>{t("cal.emptyDay")}</EmptyState>
                    </div>
                  )}
                  {next.length > 0 && (
                    <>
                      <div className="flex h-8 items-center bg-muted/50 px-4 text-xs font-medium text-muted-foreground">{t("overview.tomorrow")}</div>
                      {next.map((i) => (
                        <AgendaRow key={i.key} item={i} compact={isPhone} />
                      ))}
                    </>
                  )}
                </>
              )}
            </>
          );
        })()}
    </Panel>
  );
}

type UpcomingScope = "me" | "team";

/** 即將到期：上方是 14 天內的里程碑，下方是 7 天內到期的任務（附負責人頭像）；「我的」與「全團隊」切換，逾期很久的收折。 */
export function UpcomingCard({ upcoming, milestones, initial, meId, onOpen }: { upcoming: OverviewItem[]; milestones: Milestone[]; initial: UpcomingScope; meId: string; onOpen: (i: OverviewItem) => void }) {
  const { isPhone } = useDevice();
  const [scope, setScope] = useState<UpcomingScope>(initial);
  const [oldOpen, setOldOpen] = useState(false);
  const mine = (i: OverviewItem) => i.assignees.some((a) => a.userId === meId);
  const list = scope === "me" ? upcoming.filter(mine) : upcoming;
  // 逾期超過 7 天的收在「更早逾期」裡，不佔滿「即將到期」。
  const stale = list.filter((i) => i.dueDate && (daysUntil(i.dueDate) ?? 0) < -7);
  const fresh = list.filter((i) => !stale.includes(i));
  const days = new Map<string, OverviewItem[]>();
  for (const i of fresh) if (i.dueDate) (days.get(i.dueDate) ?? days.set(i.dueDate, []).get(i.dueDate)!).push(i);

  const scopeSwitch = (
    <Segmented
      label={t("overview.upcoming")}
      value={scope}
      onChange={setScope}
      options={[
        { value: "me", label: t("overview.scope.me") },
        { value: "team", label: t("overview.scope.team") },
      ]}
    />
  );

  const item = (i: OverviewItem) => (
    <li key={i.id} className="border-b border-border last:border-b-0">
      <button type="button" onClick={() => onOpen(i)} className="flex min-h-12 w-full items-center gap-2.5 px-4 py-2 text-left transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium">{i.title}</span>
          <span className="truncate text-xs text-muted-foreground">{i.projectName}</span>
        </span>
        {i.assignees.length > 0 && (
          <span className="flex shrink-0 -space-x-1.5">
            {i.assignees.slice(0, isPhone ? 2 : 3).map((a) => (
              <Avatar key={a.userId ?? a.githubLogin ?? a.name} name={a.name ?? "?"} src={a.avatarUrl} />
            ))}
          </span>
        )}
      </button>
    </li>
  );

  return (
    <Panel
      id="upcoming"
      title={t("overview.upcoming")}
      icon={<G.time size={16} aria-hidden />}
      count={list.length + milestones.length}
      action={isPhone ? undefined : scopeSwitch}
    >
      {isPhone && <div className="border-b px-3.5 py-2">{scopeSwitch}</div>}
      {milestones.length > 0 && (
        <div className="border-b">
          <div className="flex h-8 items-center gap-1.5 bg-muted/50 px-4 text-xs font-medium text-muted-foreground">
            <G.pin size={12} aria-hidden />
            <span>{t("overview.milestone")}</span>
            <span className="tabular-nums">{milestones.length}</span>
          </div>
          <ul>
            {milestones.map((m) => {
              const d = daysUntil(m.dueDate);
              return (
                <li key={m.id} className="border-b border-border last:border-b-0">
                  <Link href={`/projects/${m.projectId}`} className="flex min-h-12 items-center gap-2.5 px-4 py-2 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{m.title}</span>
                      <span className="truncate text-xs text-muted-foreground">{m.projectName}</span>
                    </span>
                    <span className={`shrink-0 text-xs font-medium tabular-nums ${d !== null && d < 0 ? "text-danger" : d === 0 ? "text-warn" : "text-muted-foreground"}`}>{d === 0 ? t("project.dueToday") : d !== null && d < 0 ? t("project.overdue", { days: -d }) : formatDate(m.dueDate)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {list.length === 0 ? (
        <div className="px-4">
          <EmptyState>{t("overview.noUpcoming")}</EmptyState>
        </div>
      ) : (
        <ul>
          {[...days.entries()].map(([date, items]) => {
            const d = daysUntil(date);
            return (
              <li key={date} className="border-b border-border last:border-b-0">
                <div className="flex h-8 items-center gap-2 bg-muted/50 px-4 text-xs font-medium text-muted-foreground">
                  <span className={d === 0 ? "text-warn" : d !== null && d < 0 ? "text-danger" : "text-foreground"}>{d === 0 ? t("project.dueToday") : d === 1 ? t("overview.tomorrow") : formatDate(date)}</span>
                  <span className="tabular-nums">{items.length}</span>
                </div>
                <ul>{items.map(item)}</ul>
              </li>
            );
          })}
          {stale.length > 0 && (
            <li>
              <button type="button" aria-expanded={oldOpen} onClick={() => setOldOpen((v) => !v)} className="flex min-h-10 w-full items-center gap-1.5 px-4 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <ExpandChevron open={oldOpen} size={14} />
                {t("overview.earlier", { count: stale.length })}
              </button>
              <Reveal open={oldOpen}>
                <ul>{stale.map(item)}</ul>
              </Reveal>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}

export function ActivityCard({ items, filter, setFilter }: { items: Activity[]; filter: ActivityFilter; setFilter: (v: ActivityFilter) => void }) {
  const { isPhone } = useDevice();
  const filterSwitch = (
    <Segmented
      label={t("overview.activity")}
      value={filter}
      onChange={setFilter}
      options={[
        { value: "all", label: t("kb.all") },
        { value: "mine", label: t("overview.activity.mine") },
        { value: "ai", label: t("overview.activity.ai") },
      ]}
    />
  );
  return (
    <Panel id="activity" title={t("overview.activity")} icon={<G.history size={16} aria-hidden />} action={isPhone ? undefined : filterSwitch}>
      {isPhone && <div className="border-b px-3.5 py-2">{filterSwitch}</div>}
      {items.length === 0 ? (
        <div className="px-4">
          <EmptyState>{t("overview.noActivity")}</EmptyState>
        </div>
      ) : (
        <ActivityList items={items.slice(0, 10)} />
      )}
    </Panel>
  );
}
