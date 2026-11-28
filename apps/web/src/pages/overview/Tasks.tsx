// 我的視角的任務卡（OVR-3、OVR-6）：指派給我、我建立的、近期完成三個分頁，篩選放網址。
// 手機與平板將次要篩選（狀態、專案、分組）收進單一篩選面板，頂端只留一列清楚的清單切換，避免多層控制列擠佔首屏。
import { useState } from "react";
import { G } from "../../components/app/glyphs";
import { Pager, usePage } from "../../components/app/Pager";
import { Popover } from "../../components/app/Popover";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { Tabs } from "../../components/app/Tabs";
import { button } from "../../components/app/styles";
import { Field } from "../../components/app/ui";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { Panel, TaskRow, useUrlParam } from "./shared";
import type { Overview, OverviewItem } from "./types";

export type TaskFilter = "all" | "in_progress" | "todo" | "today" | "overdue";
export type TaskTab = "assigned" | "created" | "done";
export const TASK_TABS = ["assigned", "created", "done"] as const;
export const TASK_FILTERS = ["all", "in_progress", "todo", "today", "overdue"] as const;

/** 原生的 todo 與 GitHub 的 open 都算「待處理」。 */
const isTodo = (i: OverviewItem) => i.status === "todo" || i.status === "open";

function groupByProject(items: OverviewItem[]) {
  const out = new Map<string, OverviewItem[]>();
  for (const i of items) (out.get(i.projectName) ?? out.set(i.projectName, []).get(i.projectName)!).push(i);
  return [...out.entries()];
}

export function MyTasksCard({
  data,
  tab,
  setTab,
  filter,
  setFilter,
  onChanged,
  onOpen,
}: {
  data: Overview;
  tab: TaskTab;
  setTab: (v: TaskTab) => void;
  filter: TaskFilter;
  setFilter: (v: TaskFilter) => void;
  onChanged: () => Promise<void> | void;
  onOpen: (item: OverviewItem) => void;
}) {
  const { isDesktop, isPhone } = useDevice();
  const { today } = data;
  const [projectId, setProject] = useUrlParam<string>("taskProject", "all");
  const [group, setGroup] = useUrlParam<"none" | "project">("taskGroup", "none", ["none", "project"]);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  const source = tab === "assigned" ? data.myTasks : tab === "created" ? data.createdByMe : data.recentCompleted;
  const projects = [...new Map(source.map((i) => [i.projectId, i.projectName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const activeProjectName = projects.find(([id]) => id === projectId)?.[1] ?? null;

  // 只有「指派給我」的分頁套用狀態與日期篩選；另外兩個分頁只有專案篩選。
  const shown = source
    .filter((i) => projectId === "all" || i.projectId === projectId)
    .filter((i) => {
      if (tab !== "assigned") return true;
      if (filter === "all") return true;
      if (filter === "today") return i.dueDate === today;
      if (filter === "overdue") return Boolean(i.dueDate && i.dueDate < today);
      if (filter === "in_progress") return i.status === "in_progress" || i.status === "in_review";
      return filter === "todo" ? isTodo(i) : i.status === filter;
    });
  const pg = usePage(shown.length, 20, "taskPage");
  const page = shown.slice(pg.from, pg.to);
  const active = (tab === "assigned" && filter !== "all") || projectId !== "all";
  const activeCount = (tab === "assigned" && filter !== "all" ? 1 : 0) + (projectId !== "all" ? 1 : 0) + (group !== "none" ? 1 : 0);
  const clear = () => {
    setFilter("all");
    setProject("all");
  };

  const rows = (items: OverviewItem[]) =>
    items.map((item) => <TaskRow key={item.id} item={item} today={today} onChanged={onChanged} onOpen={onOpen} />);
  const groups = group === "project" ? groupByProject(page) : null;

  const filterLabel =
    filter === "today"
      ? t("overview.stat.today")
      : filter === "overdue"
        ? t("overview.stat.overdue")
        : filter === "in_progress"
          ? t("task.status.in_progress")
          : filter === "todo"
            ? t("task.status.todo")
            : null;

  const tabOptions = [
    { value: "assigned" as const, label: t("overview.tasks.assigned") },
    { value: "created" as const, label: t("overview.tasks.created") },
    { value: "done" as const, label: t("overview.tasks.done") },
  ];

  const touchFilterButton = (
    <>
      <button
        ref={setFilterAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={filterOpen}
        aria-label={activeCount > 0 ? `${t("filters.title")} (${activeCount})` : t("filters.title")}
        className={button.sm.secondary}
        onClick={() => setFilterOpen((v) => !v)}
      >
        <G.filter size={14} aria-hidden />
        <span>{t("filters.title")}</span>
        {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeCount}</span>}
      </button>
      <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} label={t("filters.title")} width={288}>
        {isPhone && (
          <div className="flex items-center justify-between border-b border-border px-2 pb-2">
            <span className="text-sm font-medium">{t("filters.title")}</span>
            {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeCount}</span>}
          </div>
        )}
        <div className="flex flex-col gap-3 p-2">
          {tab === "assigned" && (
            <Field label={t("task.status")}>
              <Segmented
                label={t("task.status")}
                value={(filter === "in_progress" || filter === "todo" ? filter : "all") as "all" | "in_progress" | "todo"}
                onChange={setFilter}
                options={[
                  { value: "all", label: t("kb.all") },
                  { value: "in_progress", label: t("task.status.in_progress") },
                  { value: "todo", label: t("task.status.todo") },
                ]}
              />
            </Field>
          )}
          <Field label={t("task.project")} htmlFor="ov-task-project">
            <Select id="ov-task-project" size="sm" value={projectId} onChange={(e) => setProject(e.target.value)}>
              <option value="all">{t("overview.allProjects")}</option>
              {projects.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("overview.group")} htmlFor="ov-task-group">
            <Select id="ov-task-group" size="sm" value={group} onChange={(e) => setGroup(e.target.value as "none" | "project")}>
              <option value="none">{t("overview.group.none")}</option>
              <option value="project">{t("overview.group.project")}</option>
            </Select>
          </Field>
          {(active || group !== "none") && (
            <button
              type="button"
              onClick={() => {
                clear();
                setGroup("none");
                setFilterOpen(false);
              }}
              className={`${button.sm.ghost} self-start`}
            >
              <G.close size={14} aria-hidden />
              {t("overview.clearFilter")}
            </button>
          )}
        </div>
      </Popover>
    </>
  );

  return (
    <Panel
      id="my-tasks"
      title={t("overview.myTasks")}
      icon={<G.task size={16} aria-hidden />}
      count={shown.length}
      action={
        isDesktop ? (
          <Tabs label={t("overview.myTasks")} value={tab} onChange={setTab} items={tabOptions} />
        ) : (
          touchFilterButton
        )
      }
    >
      {isDesktop ? (
        <div className="@container flex flex-wrap items-center gap-2 border-b px-4 py-2">
          {tab === "assigned" && (
            <Segmented
              label={t("task.status")}
              value={(filter === "in_progress" || filter === "todo" ? filter : "all") as "all" | "in_progress" | "todo"}
              onChange={setFilter}
              options={[
                { value: "all", label: t("kb.all") },
                { value: "in_progress", label: t("task.status.in_progress") },
                { value: "todo", label: t("task.status.todo") },
              ]}
            />
          )}
          <Select size="sm" aria-label={t("task.project")} value={projectId} onChange={(e) => setProject(e.target.value)} className="min-w-0 flex-1 @md:flex-none">
            <option value="all">{t("overview.allProjects")}</option>
            {projects.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <Select size="sm" aria-label={t("overview.group")} value={group} onChange={(e) => setGroup(e.target.value as "none" | "project")} className="min-w-0 flex-1 @md:flex-none">
            <option value="none">{t("overview.group.none")}</option>
            <option value="project">{t("overview.group.project")}</option>
          </Select>
          {tab === "assigned" && (filter === "today" || filter === "overdue") && (
            <span className="inline-flex h-7 items-center rounded-full border bg-background px-2.5 text-xs">{t("overview.filterActive", { name: filter === "today" ? t("overview.stat.today") : t("overview.stat.overdue") })}</span>
          )}
          {active && (
            <button type="button" onClick={clear} className={button.sm.ghost}>
              <G.close size={14} aria-hidden />
              {t("overview.clearFilter")}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="border-b px-3.5 py-2">
            <Segmented label={t("overview.myTasks")} value={tab} onChange={setTab} options={tabOptions} />
          </div>
          {(active || group !== "none") && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3.5 py-1.5 text-xs">
              {tab === "assigned" && filterLabel && (
                <span className="inline-flex items-center rounded-full border bg-card px-2.5 py-0.5 text-foreground">{filterLabel}</span>
              )}
              {activeProjectName && (
                <span className="inline-flex max-w-44 items-center truncate rounded-full border bg-card px-2.5 py-0.5 text-foreground">{activeProjectName}</span>
              )}
              {group === "project" && (
                <span className="inline-flex items-center rounded-full border bg-card px-2.5 py-0.5 text-muted-foreground">{t("overview.group.project")}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  clear();
                  setGroup("none");
                }}
                className={`${button.sm.ghost} ml-auto`}
              >
                <G.close size={14} aria-hidden />
                {t("overview.clearFilter")}
              </button>
            </div>
          )}
        </>
      )}
      {shown.length === 0 ? (
        <div className="px-4">
          <EmptyState
            action={
              active ? (
                <button type="button" onClick={clear} className={button.sm.secondary}>
                  {t("overview.clearFilter")}
                </button>
              ) : undefined
            }
          >
            {tab === "assigned" ? t("overview.noTasks") : tab === "created" ? t("overview.noCreated") : t("overview.noDone")}
          </EmptyState>
        </div>
      ) : groups ? (
        groups.map(([name, items]) => (
          <div key={name}>
            <div className="flex h-8 items-center bg-muted/50 px-4 text-xs font-medium text-muted-foreground">{name}</div>
            <ul>{rows(items)}</ul>
          </div>
        ))
      ) : (
        <ul>{rows(page)}</ul>
      )}
      <div className="px-4">
        <Pager {...pg} total={shown.length} />
      </div>
    </Panel>
  );
}
