// 我的視角的任務卡（OVR-3、OVR-6）：指派給我、我建立的、近期完成三個分頁，篩選放網址。
import { EmptyState } from "../../components/app/StateView";
import { G } from "../../components/app/glyphs";
import { Pager, usePage } from "../../components/app/Pager";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { Tabs } from "../../components/app/Tabs";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";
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
  const { today } = data;
  const [projectId, setProject] = useUrlParam<string>("taskProject", "all");
  const [group, setGroup] = useUrlParam<"none" | "project">("taskGroup", "none", ["none", "project"]);
  const source = tab === "assigned" ? data.myTasks : tab === "created" ? data.createdByMe : data.recentCompleted;
  const projects = [...new Map(source.map((i) => [i.projectId, i.projectName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  // 只有「指派給我」的分頁套用狀態與日期篩選；另外兩個分頁只有專案篩選。
  const shown = source
    .filter((i) => projectId === "all" || i.projectId === projectId)
    .filter((i) => {
      if (tab !== "assigned") return true;
      if (filter === "all") return true;
      if (filter === "today") return i.dueDate === today;
      if (filter === "overdue") return Boolean(i.dueDate && i.dueDate < today);
      return filter === "todo" ? isTodo(i) : i.status === filter;
    });
  const pg = usePage(shown.length, 20, "taskPage");
  const page = shown.slice(pg.from, pg.to);
  const active = (tab === "assigned" && filter !== "all") || projectId !== "all";
  const clear = () => {
    setFilter("all");
    setProject("all");
  };

  const rows = (items: OverviewItem[]) =>
    items.map((item) => <TaskRow key={item.id} item={item} today={today} onChanged={onChanged} onOpen={onOpen} />);
  const groups = group === "project" ? groupByProject(page) : null;

  return (
    <Panel
      id="my-tasks"
      title={t("overview.myTasks")}
      count={source.length}
      action={
        <Tabs
          label={t("overview.myTasks")}
          value={tab}
          onChange={setTab}
          items={[
            { value: "assigned", label: t("overview.tasks.assigned") },
            { value: "created", label: t("overview.tasks.created") },
            { value: "done", label: t("overview.tasks.done") },
          ]}
        />
      }
    >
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
      {shown.length === 0 ? (
        <div className="px-4">
          <EmptyState>{tab === "assigned" ? t("overview.noTasks") : tab === "created" ? t("overview.noCreated") : t("overview.noDone")}</EmptyState>
        </div>
      ) : groups ? (
        groups.map(([name, items]) => (
          <div key={name}>
            <div className="flex h-8 items-center bg-muted/50 px-4 text-xs text-muted-foreground">{name}</div>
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
