// 把專案的任務清單嵌入知識庫頁面（對齊 Notion Linked Database View）：
// Tiptap 區塊節點，只存 projectId、tab、state 與 mine 篩選，內容依目前使用者的專案權限即時載入。
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { lazy, Suspense, useMemo, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { PickerMenu } from "../../components/app/PickerMenu";
import { MenuItem, Popover } from "../../components/app/Popover";
import { Segmented } from "../../components/app/Segmented";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Link, LoadError, Skeleton } from "../../components/app/ui";
import { errorMessage, t } from "../../i18n";
import { api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";
import { DueBadge } from "../OverviewPage";
import { optimisticPatch } from "../project/optimistic";
import type { ProjectDetail, ProjectSummary, WorkItem } from "../project/types";

const WorkItemDrawer = lazy(() => import("../project/WorkItems").then((m) => ({ default: m.WorkItemDrawer })));

type TaskStateFilter = "open" | "completed" | "all";
type TaskTab = "general" | "circuit" | "code";

function EmbeddedProjectTasks({
  projectId,
  initialTab,
  initialStateFilter,
  initialMine,
  canPersist,
  onChangeAttrs,
}: {
  projectId: string;
  initialTab: TaskTab;
  initialStateFilter: TaskStateFilter;
  initialMine: boolean;
  canPersist: boolean;
  onChangeAttrs: (patch: Record<string, unknown>) => void;
}) {
  const [tab, setTab] = useState<TaskTab>(initialTab);
  const [stateFilter, setStateFilter] = useState<TaskStateFilter>(initialStateFilter);
  const [mine, setMine] = useState<boolean>(initialMine);
  const { state: projState } = useApi<ProjectDetail>(`/projects/${projectId}`);
  const query = new URLSearchParams({ tab, state: stateFilter });
  if (mine) query.set("assignee", "me");
  const { state: listState, reload } = useApi<{ items: WorkItem[] }>(`/projects/${projectId}/work-items?${query}`);
  const [optimistic, setOptimistic] = useState<Record<string, Partial<WorkItem>>>({});
  const [openId, setOpenId] = useState<string | null>(null);

  const project = projState.status === "ready" ? projState.data : undefined;
  const taskTabs = useMemo(
    () => (project ? project.tabs.filter((tb): tb is TaskTab => tb === "general" || tb === "circuit" || tb === "code") : []),
    [project],
  );
  const editable = project ? project.access.editableTabs.includes(tab) : false;
  const isNative = tab === "general";

  const updateFilter = (patch: { tab?: TaskTab; stateFilter?: TaskStateFilter; mine?: boolean }) => {
    if (patch.tab !== undefined) setTab(patch.tab);
    if (patch.stateFilter !== undefined) setStateFilter(patch.stateFilter);
    if (patch.mine !== undefined) setMine(patch.mine);
    if (canPersist) onChangeAttrs(patch);
  };

  const items = useMemo(() => {
    const raw = listState.status === "ready" ? listState.data.items : [];
    return raw.map((i) => (optimistic[i.id] ? { ...i, ...optimistic[i.id] } : i));
  }, [listState, optimistic]);

  const openItem = useMemo(() => items.find((i) => i.id === openId) ?? null, [items, openId]);

  const statusOptions = (isNative ? (["todo", "in_progress", "done"] as const) : (["open", "in_review", "closed"] as const)).map((s) => ({
    value: s as WorkItem["status"],
    label: t(`task.status.${s}`),
    icon: <StatusIcon status={s} />,
  }));
  const priorityOptions = ([null, "low", "medium", "high", "urgent"] as const).map((p) => ({
    value: (p ?? "none") as string,
    label: t(`task.priority.${p ?? "none"}`),
    icon: <PriorityIcon priority={p} />,
  }));

  async function patch(item: WorkItem, changes: Record<string, unknown>, undo?: Record<string, unknown>) {
    const minePatch = { ...optimistic[item.id], ...optimisticPatch(changes) };
    setOptimistic((prev) => ({ ...prev, [item.id]: minePatch }));
    const res = await api("PATCH", `/projects/${projectId}/work-items/${item.id}`, changes);
    if (!res.ok) {
      setOptimistic((prev) => {
        const { [item.id]: _drop, ...rest } = prev;
        return rest;
      });
      showToast({ tone: "error", message: errorMessage(res.error) });
      return;
    }
    void reload().then(() => {
      setOptimistic((prev) => {
        if (prev[item.id] !== minePatch) return prev;
        const { [item.id]: _drop, ...rest } = prev;
        return rest;
      });
    });
    if (undo) {
      showToast({
        message: t("task.doneToast", { title: item.title }),
        action: {
          label: t("toast.undo"),
          run: async () => {
            await api("PATCH", `/projects/${projectId}/work-items/${item.id}`, undo);
            void reload();
          },
        },
      });
    }
  }

  if (projState.status === "error") return <LoadError error={projState.error} httpStatus={projState.httpStatus} />;
  if (listState.status === "error") return <LoadError error={listState.error} onRetry={() => void reload()} />;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <G.project size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          <span className="truncate text-sm font-medium">{project?.name ?? t("kb.embedTasks.title")}</span>
        </div>
        {taskTabs.length > 1 && (
          <Segmented
            label={t("task.view")}
            value={tab}
            onChange={(v) => updateFilter({ tab: v })}
            options={taskTabs.map((tb) => ({ value: tb, label: t(`tab.${tb}`) }))}
          />
        )}
        <Segmented
          label={t("task.status")}
          value={stateFilter}
          onChange={(v) => updateFilter({ stateFilter: v })}
          options={[
            { value: "open", label: t("task.filter.open") },
            { value: "completed", label: t("task.filter.completed") },
            { value: "all", label: t("task.filter.all") },
          ]}
        />
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => updateFilter({ mine: !mine })}
          className={`${button.sm.secondary} ${mine ? "on-selected border-transparent bg-selected font-medium !text-selected-foreground hover:bg-selected!" : ""}`}
        >
          {t("task.filter.mine")}
        </button>
        <Link href={`/projects/${projectId}?tab=${tab}`} className={`${button.sm.ghost} ml-auto`}>
          <G.external size={14} aria-hidden />
          {t("kb.embedTasks.openProject")}
        </Link>
      </div>

      {listState.status === "loading" && <Skeleton rows={3} height="h-9" />}
      {listState.status === "ready" && items.length === 0 && <EmptyState compact>{t("kb.embedTasks.empty")}</EmptyState>}
      {listState.status === "ready" && items.length > 0 && (
        <ul className="overflow-hidden rounded-md border bg-background">
          {items.slice(0, 15).map((item) => (
            <li
              key={item.id}
              onClick={() => setOpenId(item.id)}
              className="flex min-h-10 cursor-pointer items-center gap-1 border-b px-2.5 transition-colors duration-120 ease-out last:border-b-0 hover:bg-accent/50"
            >
              <PickerMenu
                label={t("task.priority")}
                value={item.priority ?? "none"}
                disabled={!editable}
                options={priorityOptions}
                onSelect={(v) => void patch(item, { priority: v === "none" ? null : v })}
              >
                <PriorityIcon priority={item.priority} />
              </PickerMenu>
              <PickerMenu
                label={t("task.status")}
                value={item.status}
                disabled={!editable}
                options={statusOptions}
                onSelect={(v) => void patch(item, { status: v }, v === "done" || v === "closed" ? { status: item.status } : undefined)}
              >
                <StatusIcon status={item.status} />
              </PickerMenu>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenId(item.id);
                }}
                className="ml-1 min-w-0 flex-1 truncate py-1.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className={item.isCompleted ? "text-muted-foreground line-through" : ""}>{item.title}</span>
              </button>
              <span className="flex shrink-0 items-center gap-2">
                <span className="flex -space-x-1">
                  {item.assignees.slice(0, 3).map((a) => (
                    <Avatar key={a.userId ?? a.githubLogin} name={a.name ?? "?"} src={a.avatarUrl} />
                  ))}
                </span>
                <DueBadge date={item.dueDate} />
              </span>
            </li>
          ))}
        </ul>
      )}

      {openItem && project && (
        <Suspense fallback={null}>
          <WorkItemDrawer
            project={project}
            tab={tab}
            repos={project.repos.filter((r) => r.category === tab)}
            item={openItem}
            onClose={() => setOpenId(null)}
            onChanged={() => void reload()}
          />
        </Suspense>
      )}
    </div>
  );
}

function Embed({ node, updateAttributes, deleteNode, editor }: ReactNodeViewProps) {
  const projectId = node.attrs.projectId as string | null;
  const tab = (node.attrs.tab as TaskTab) || "general";
  const stateFilter = (node.attrs.stateFilter as TaskStateFilter) || "open";
  const mine = Boolean(node.attrs.mine);

  return (
    <NodeViewWrapper className="my-3 rounded-lg border bg-card p-3" contentEditable={false} data-project-tasks-view="">
      {projectId ? (
        <EmbeddedProjectTasks
          projectId={projectId}
          initialTab={tab}
          initialStateFilter={stateFilter}
          initialMine={mine}
          canPersist={editor.isEditable}
          onChangeAttrs={(patch) => updateAttributes(patch)}
        />
      ) : null}
      {editor.isEditable && (
        <button
          type="button"
          aria-label={t("kb.embedTasks.remove")}
          title={t("kb.embedTasks.remove")}
          onClick={() => deleteNode()}
          className="mt-2 inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent"
        >
          <G.close size={14} aria-hidden /> {t("kb.embedTasks.remove")}
        </button>
      )}
    </NodeViewWrapper>
  );
}

export const ProjectTasksEmbed = Node.create({
  name: "projectTasksView",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      projectId: { default: null, parseHTML: (el) => el.getAttribute("data-project-id"), renderHTML: (attrs) => ({ "data-project-id": attrs.projectId }) },
      tab: { default: "general", parseHTML: (el) => el.getAttribute("data-tab") ?? "general", renderHTML: (attrs) => ({ "data-tab": attrs.tab }) },
      stateFilter: { default: "open", parseHTML: (el) => el.getAttribute("data-state-filter") ?? "open", renderHTML: (attrs) => ({ "data-state-filter": attrs.stateFilter }) },
      mine: { default: false, parseHTML: (el) => el.getAttribute("data-mine") === "true", renderHTML: (attrs) => (attrs.mine ? { "data-mine": "true" } : {}) },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-project-tasks-view]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-project-tasks-view": "" }, HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(Embed);
  },
});

export function ProjectTasksPicker({ anchor, onPick, onClose }: { anchor: HTMLElement | null; onPick: (projectId: string) => void; onClose: () => void }) {
  const { state } = useApi<{ projects: ProjectSummary[] }>("/projects");
  const [q, setQ] = useState("");
  const list = state.status === "ready"
    ? state.data.projects.filter((p) => !p.archivedAt && p.name.toLowerCase().includes(q.trim().toLowerCase()))
    : [];
  return (
    <Popover anchor={anchor} open onClose={onClose} width={260} label={t("kb.embedTasks.insert")}>
      <div className="flex flex-col gap-1 p-1">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("kb.embedTasks.search")}
          aria-label={t("kb.embedTasks.search")}
          className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring"
        />
        {state.status === "loading" && <p className="px-2 py-1 text-xs text-muted-foreground">…</p>}
        {state.status === "ready" && list.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("kb.embedTasks.none")}</p>}
        {list.map((p) => (
          <MenuItem
            key={p.id}
            icon={<G.project size={16} />}
            onClick={() => {
              onPick(p.id);
              onClose();
            }}
          >
            {p.name}
          </MenuItem>
        ))}
      </div>
    </Popover>
  );
}
