// 工作項列表與編輯（TSK-1 至 TSK-4、CAL-4）。通用分頁為原生任務，電路與程式分頁為 GitHub Issue。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../components/app/glyphs";
import { type BoardGroup, TaskBoard } from "./TaskBoard";
import { TaskPages } from "./TaskPages";
import { MarkdownField } from "../../components/app/MarkdownField";
import { shrinkImage } from "../kb/images";
import { EmptyState } from "../../components/app/StateView";
import { Select } from "../../components/app/Select";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button } from "../../components/app/styles";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { Pager, usePage } from "../../components/app/Pager";
import { Segmented } from "../../components/app/Segmented";
import { PickerMenu } from "../../components/app/PickerMenu";
import { Drawer, ErrorText, Field, LoadError, Skeleton } from "../../components/app/ui";
import { MenuItem, Popover } from "../../components/app/Popover";
import { errorMessage, t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { navigate, useSearch } from "../../lib/router";
import { useApi, useInterval } from "../../lib/use-api";
import { DueBadge } from "../OverviewPage";
import { optimisticPatch } from "./optimistic";
import { RepoSelect } from "./RepoSelect";
import type { ProjectDetail, Repo, WorkItem } from "./types";

type ListTab = "general" | "circuit" | "code";

interface SyncState {
  subjectType: string;
  subjectId: string;
  status: "synced" | "pending" | "failed";
  lastError: string | null;
}

function CalendarStatus({ sync, projectId, itemId, onRetried }: { sync: SyncState | undefined; projectId: string; itemId: string; onRetried: () => void }) {
  if (!sync) return null;
  if (sync.status === "synced")
    return <G.syncOk size={16} strokeWidth={1.5} className="text-ok" aria-label={t("task.calendar.synced")} />;
  if (sync.status === "pending")
    return <G.syncPending size={16} strokeWidth={1.5} className="text-muted-foreground" aria-label={t("task.calendar.pending")} />;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-danger" title={sync.lastError ?? undefined}>
      <G.syncFailed size={16} strokeWidth={1.5} aria-hidden />
      {t("task.calendar.failed")}
      <button
        type="button"
        className="rounded-md px-1 underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={async (e) => {
          e.stopPropagation();
          await api("POST", `/projects/${projectId}/calendar-sync/retry`, { subjectType: "work_item", subjectId: itemId });
          onRetried();
        }}
      >
        {t("task.calendar.retry")}
      </button>
    </span>
  );
}

interface Department {
  id: string;
  name: string;
}

/** 相關部門（TSK-1）：從「設定 › 部門」的清單多選，不能手打。 */
function DepartmentPicker({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const { state } = useApi<{ departments: Department[] }>("/kb/departments");
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const all = state.status === "ready" ? state.data.departments : [];
  // 已選但部門已被刪除的名稱仍顯示，才不會默默消失。
  const known = new Set(all.map((d) => d.name));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((name) => (
        <span key={name} className="inline-flex h-7 items-center gap-1 rounded-full border bg-background pl-2.5 pr-1 text-xs">
          <G.department size={12} aria-hidden className="text-muted-foreground" />
          {name}
          {!disabled && (
            <button type="button" aria-label={t("task.removeDepartment", { name })} onClick={() => onChange(value.filter((v) => v !== name))} className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              <G.close size={12} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <button ref={setEl} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed px-2.5 text-xs text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <G.add size={12} aria-hidden />
          {t("task.addDepartment")}
        </button>
      )}
      {open && el && (
        <Popover anchor={el} open onClose={() => setOpen(false)} width={220} label={t("task.departments")}>
          {all.length === 0 && <EmptyState compact>{t("dept.empty")}</EmptyState>}
          {all.map((d) => (
            <MenuItem key={d.id} icon={value.includes(d.name) ? <G.check size={16} /> : undefined} active={value.includes(d.name)} onClick={() => onChange(value.includes(d.name) ? value.filter((v) => v !== d.name) : [...value, d.name])}>
              {d.name}
            </MenuItem>
          ))}
          {value.filter((v) => !known.has(v)).map((name) => (
            <MenuItem key={name} icon={<G.check size={16} />} active onClick={() => onChange(value.filter((v) => v !== name))}>
              {name}
            </MenuItem>
          ))}
        </Popover>
      )}
    </div>
  );
}

export function WorkItemsPanel({ project, tab, repos }: { project: ProjectDetail; tab: ListTab; repos: Repo[] }) {
  const search = useSearch();
  // 篩選放在網址：重新整理、上一頁、分享連結都會保留。
  const state = ((["open", "completed", "all"] as const).find((v) => v === search.get("state")) ?? "open");
  const mine = search.get("mine") === "1";
  const repoFilter = search.get("repo") ?? "";
  // TSK-7：清單／看板（參數叫 layout，不能叫 view：程式、電路分頁的 view 是 Issue／預覽等分頁）；GitHub Issue 的看板可依狀態或優先級分欄（通用任務固定依狀態）。選擇放網址，重新整理仍保留。
  const view = search.get("layout") === "board" ? "board" : "list";
  const group: BoardGroup = tab !== "general" && search.get("group") === "priority" ? "priority" : "status";
  const deptFilter = search.get("dept") ?? "";
  const { state: deptList } = useApi<{ departments: Department[] }>(tab === "general" ? "/kb/departments" : null);
  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page"); // 改篩選就回到第一頁
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }
  const setStateFilter = (v: "open" | "completed" | "all") => setParam("state", v === "open" ? null : v);
  const setMine = (fn: (v: boolean) => boolean) => setParam("mine", fn(mine) ? "1" : null);
  // 看板一律顯示全部狀態（欄就是狀態），所以不套用「未完成／已完成」篩選。
  const query = new URLSearchParams({ tab, state: view === "board" ? "all" : state });
  if (mine) query.set("assignee", "me");
  if (repoFilter) query.set("repoId", repoFilter);
  if (deptFilter && tab === "general") query.set("label", deptFilter);
  const { state: list, reload } = useApi<{ items: WorkItem[] }>(`/projects/${project.id}/work-items?${query}`);
  const { state: sync, reload: reloadSync } = useApi<{ connected: boolean; items: SyncState[] }>(`/projects/${project.id}/calendar-sync`);
  const editable = project.access.editableTabs.includes(tab);
  const openId = search.get("item");
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickRepo, setQuickRepo] = useState(repos.length === 1 ? repos[0]!.id : "");
  const [quickBusy, setQuickBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const isNative = tab === "general";
  // Issue 一定要屬於某個 repo；沒有連結 repo 時無法快速新增。
  const canQuickAdd = editable && (isNative || repos.length > 0) && (view === "board" || state !== "completed");

  // 樂觀覆寫：改狀態、優先級時先在畫面上生效，伺服器回應並重新載入後清除；失敗就回滾（TSK-7）。
  const [optimistic, setOptimistic] = useState<Record<string, Partial<WorkItem>>>({});
  const serverItems = useMemo(() => (list.status === "ready" ? list.data.items : []), [list]);
  const items = useMemo(() => serverItems.map((i) => (optimistic[i.id] ? { ...i, ...optimistic[i.id] } : i)), [serverItems, optimistic]);
  const pg = usePage(items.length);
  const clearOptimistic = (id: string, mine?: Partial<WorkItem>) =>
    setOptimistic((prev) => {
      if (!(id in prev) || (mine && prev[id] !== mine)) return prev;
      const { [id]: _drop, ...rest } = prev;
      return rest;
    });
  // 等待 GitHub 建立 Issue 或同步日曆時，定期重新整理。
  const waiting = items.some((i) => i.pending) || (sync.status === "ready" && sync.data.items.some((s) => s.status === "pending"));
  useInterval(() => {
    void reload();
    void reloadSync();
  }, waiting ? 4000 : null);

  const syncById = useMemo(() => new Map(sync.status === "ready" ? sync.data.items.map((s) => [s.subjectId, s]) : []), [sync]);
  // 從總覽、指令面板用 ?item= 連過來：目標若被目前的篩選擋住（例如已完成），改用完整清單找。
  const inList = items.some((i) => i.id === openId);
  const { state: fallback } = useApi<{ items: WorkItem[] }>(openId && list.status === "ready" && !inList ? `/projects/${project.id}/work-items?tab=${tab}&state=all` : null);
  const open = items.find((i) => i.id === openId) ?? (fallback.status === "ready" ? fallback.data.items.find((i) => i.id === openId) : undefined);

  function setOpen(id: string | null) {
    const next = new URLSearchParams(window.location.search);
    if (id) next.set("item", id);
    else next.delete("item");
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  async function patch(item: WorkItem, changes: Record<string, unknown>, undo?: Record<string, unknown>) {
    setActionError(null);
    const mine = { ...optimistic[item.id], ...optimisticPatch(changes) };
    setOptimistic((prev) => ({ ...prev, [item.id]: mine }));
    const res = await api("PATCH", `/projects/${project.id}/work-items/${item.id}`, changes);
    if (!res.ok) {
      clearOptimistic(item.id, mine);
      showToast({ tone: "error", message: errorMessage(res.error) });
      return;
    }
    // 背景同步最新資料，載入完成才清除覆寫，畫面不會閃回舊值。
    void Promise.all([reload(), reloadSync()]).then(() => clearOptimistic(item.id, mine));
    // 完成後項目會從「未完成」消失，給一個復原（design.md 第 7 節：可復原的操作）。
    if (undo) {
      showToast({
        message: t("task.doneToast", { title: item.title }),
        action: {
          label: t("toast.undo"),
          run: async () => {
            const back = { ...optimisticPatch(undo) };
            setOptimistic((prev) => ({ ...prev, [item.id]: back }));
            const res2 = await api("PATCH", `/projects/${project.id}/work-items/${item.id}`, undo);
            if (!res2.ok) showToast({ tone: "error", message: errorMessage(res2.error) });
            await Promise.all([reload(), reloadSync()]);
            clearOptimistic(item.id, back);
          },
        },
      });
    }
  }

  async function quickAdd() {
    const title = quickTitle.trim();
    if (!title || quickBusy) return;
    if (!isNative && !quickRepo) return setActionError({ error: "repo_required" });
    setQuickBusy(true);
    setActionError(null);
    const res = await api("POST", `/projects/${project.id}/work-items`, { title, tab, ...(isNative ? {} : { repoId: quickRepo }) });
    setQuickBusy(false);
    if (!res.ok) return setActionError(res.error);
    setQuickTitle("");
    await reload();
    await reloadSync();
  }

  /** 看板欄底新增：依欄位帶入狀態或優先級；失敗時提示並丟出錯誤，讓輸入框保留文字。 */
  async function boardQuickAdd(groupKey: string, title: string, repoId?: string) {
    const extra: Record<string, unknown> = {};
    if (group === "priority") {
      if (groupKey !== "none") extra.priority = groupKey;
    } else if (isNative) {
      extra.status = groupKey;
    }
    const res = await api("POST", `/projects/${project.id}/work-items`, { title, tab, ...extra, ...(isNative ? {} : { repoId: repoId ?? quickRepo }) });
    if (!res.ok) {
      showToast({ tone: "error", message: errorMessage(res.error) });
      throw new Error(res.error.error);
    }
    await Promise.all([reload(), reloadSync()]);
  }

  const newLabel = isNative ? t("task.new") : t("task.newIssue");
  const quickAddForm = canQuickAdd ? (
    <form
      className="flex h-11 items-center gap-2 px-3"
      onSubmit={(e) => {
        e.preventDefault();
        void quickAdd();
      }}
          >
      <G.add size={16} aria-hidden className="shrink-0 text-muted-foreground" />
      <input
        value={quickTitle}
        onChange={(e) => setQuickTitle(e.target.value)}
        placeholder={newLabel}
        aria-label={newLabel}
        maxLength={256}
        readOnly={quickBusy}
        className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      {!isNative && repos.length > 1 && (
        <RepoSelect repos={repos} value={quickRepo} onChange={setQuickRepo} />
      )}
      <button type="button" onClick={() => setCreating(true)} className={button.sm.secondary}>
        {t("task.fullForm")}
      </button>
      {quickTitle.trim() && (
        <button type="submit" disabled={quickBusy} className={button.sm.primary}>
          {t("task.create")}
        </button>
      )}
    </form>
  ) : null;

  const statusOptions = (isNative ? (["todo", "in_progress", "done"] as const) : (["open", "closed"] as const)).map((s) => ({
    value: s as WorkItem["status"],
    label: t(`task.status.${s}`),
    icon: <StatusIcon status={s} />,
  }));
  const priorityOptions = ([null, "low", "medium", "high", "urgent"] as const).map((p) => ({
    value: (p ?? "none") as string,
    label: t(`task.priority.${p ?? "none"}`),
    icon: <PriorityIcon priority={p} />,
  }));

  return (
    <section className="@container flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {view === "list" && (
          <Segmented
            label={t("task.status")}
            value={state}
            onChange={setStateFilter}
            options={[
              { value: "open", label: t("task.filter.open") },
              { value: "completed", label: t("task.filter.completed") },
              { value: "all", label: t("task.filter.all") },
            ]}
          />
        )}
        {view === "board" && !isNative && (
          <Segmented
            label={t("task.board.group")}
            value={group}
            onChange={(v) => setParam("group", v === "status" ? null : v)}
            options={[
              { value: "status", label: t("task.status") },
              { value: "priority", label: t("task.priority") },
            ]}
          />
        )}
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => setMine((v) => !v)}
          className={`${button.sm.secondary} ${mine ? "on-selected border-transparent bg-selected font-medium !text-selected-foreground hover:bg-selected!" : ""}`}
        >
          {t("task.filter.mine")}
        </button>
        {tab === "general" && (
          <Select aria-label={t("task.departments")} value={deptFilter} onChange={(e) => setParam("dept", e.target.value || null)} size="sm" className="max-w-40">
            <option value="">{t("task.filter.allDepartments")}</option>
            {deptList.status === "ready" && deptList.data.departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </Select>
        )}
        {!editable && <span className="ml-auto text-xs text-muted-foreground">{t("task.readOnly", { tab: t(`tab.${tab}`) })}</span>}
        {editable && (isNative || repos.length > 0) && (
          <button type="button" onClick={() => setCreating(true)} className={`${button.sm.primary} ml-auto`}>
            <G.add size={16} aria-hidden />
            {newLabel}
          </button>
        )}
        <div className={editable && !(isNative || repos.length > 0) ? "ml-auto" : undefined}>
          <Segmented
            label={t("task.view")}
            value={view}
            onChange={(v) => setParam("layout", v === "list" ? null : v)}
            options={[
              { value: "list", label: t("task.view.list") },
              { value: "board", label: t("task.view.board") },
            ]}
          />
        </div>
      </div>

      <ErrorText error={actionError} />
      {list.status === "loading" && <Skeleton rows={6} height="h-11" />}
      {list.status === "error" && <LoadError error={list.error} onRetry={() => void reload()} />}
      {list.status === "ready" && view === "board" && (
        <>
          {quickAddForm && <div className="rounded-md border bg-card">{quickAddForm}</div>}
          <TaskBoard
            items={items}
            native={isNative}
            group={group}
            editable={editable}
            statusOptions={statusOptions}
            priorityOptions={priorityOptions}
            onOpen={(item) => setOpen(item.id)}
            onPatch={(item, changes) => void patch(item, changes, changes.status === "done" || changes.status === "closed" ? { status: item.status } : undefined)}
            onQuickAdd={editable && (isNative || repos.length > 0) ? boardQuickAdd : undefined}
            repos={repos}
          />
        </>
      )}
      {list.status === "ready" && view === "list" && (canQuickAdd || items.length > 0) && (
        <ul className="rounded-md border bg-card [&>li:first-child]:rounded-t-md [&>li:last-child]:rounded-b-md">
          {canQuickAdd && (
            <li className="border-b last:border-b-0">{quickAddForm}</li>
          )}
          {items.slice(pg.from, pg.to).map((item) => (
            <li
              key={item.id}
              onClick={() => setOpen(item.id)}
              className="flex min-h-11 cursor-pointer items-center gap-1 border-b px-3 transition-colors duration-120 ease-out last:border-b-0 hover:bg-accent/50"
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
                  setOpen(item.id);
                }}
                className="ml-1 min-w-0 flex-1 truncate rounded-md py-2 text-left text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className={item.isCompleted ? "text-muted-foreground line-through" : ""}>{item.title}</span>
                {item.pending && <span className="ml-2 text-xs font-normal text-muted-foreground">{t("task.pending")}</span>}
              </button>
              <span className="flex shrink-0 items-center gap-2">
                {item.repo && (
                  <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
                    {item.repo.displayName}
                    {item.number ? `#${item.number}` : ""}
                  </span>
                )}
                {item.labels.slice(0, 2).map((l) => (
                  <span key={l.name} className="hidden items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs text-muted-foreground md:inline-flex">
                    <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground" style={l.color ? { backgroundColor: `#${l.color.replace(/^#/, "")}` } : undefined} />
                    {l.name}
                  </span>
                ))}
                <CalendarStatus sync={syncById.get(item.id)} projectId={project.id} itemId={item.id} onRetried={reloadSync} />
                <span className="flex -space-x-1">
                  {item.assignees.slice(0, 3).map((a) => (
                    <Avatar key={a.userId ?? a.githubLogin} name={a.name ?? "?"} src={a.avatarUrl} />
                  ))}
                </span>
                <span className="text-right empty:hidden sm:min-w-12 sm:empty:block">
                  <DueBadge date={item.dueDate} />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.status === "ready" && view === "list" && <Pager {...pg} total={items.length} />}

      <Drawer
        open={creating}
        title={newLabel}
        dirty={dirty}
        onClose={() => {
          setDirty(false);
          setCreating(false);
        }}
      >
        <WorkItemForm
          key={creating ? `create-${quickRepo}` : "closed"}
          project={project}
          tab={tab}
          repos={repos}
          editable={editable}
          initialTitle={quickTitle}
          initialRepoId={quickRepo}
          onDirtyChange={setDirty}
          onDone={async () => {
            setDirty(false);
            setCreating(false);
            setQuickTitle("");
            await reload();
            await reloadSync();
          }}
        />
      </Drawer>
      <WorkItemDrawer
        project={project}
        tab={tab}
        repos={repos}
        item={open ?? null}
        onClose={() => setOpen(null)}
        onChanged={async () => {
          await Promise.all([reload(), reloadSync()]);
        }}
      />
    </section>
  );
}

/**
 * 任務詳情抽屜（專案頁與總覽共用）。傳 project 時直接使用；只傳 projectId 時自己載入專案（總覽用）。
 * item 為 null 時關閉。修改、刪除後呼叫 onChanged（呼叫端重新載入自己的清單）。
 */
export function WorkItemDrawer({
  item,
  project,
  projectId,
  tab,
  repos,
  onClose,
  onChanged,
  headerAction,
}: {
  item: WorkItem | null;
  project?: ProjectDetail;
  projectId?: string;
  tab?: ListTab;
  repos?: Repo[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  headerAction?: ReactNode;
}) {
  const [dirty, setDirty] = useState(false);
  const loaded = useApi<ProjectDetail>(!project && item && projectId ? `/projects/${projectId}` : null);
  const detail = project ?? (loaded.state.status === "ready" ? loaded.state.data : undefined);
  const itemTab = (tab ?? (item?.tab as ListTab | undefined) ?? "general") as ListTab;
  const itemRepos = repos ?? (detail ? detail.repos.filter((r) => r.category === itemTab) : []);
  const editable = detail ? detail.access.editableTabs.includes(itemTab) : false;
  const close = () => {
    setDirty(false);
    onClose();
  };
  return (
    <Drawer open={Boolean(item)} title={item?.title ?? ""} dirty={dirty} onClose={close} headerAction={headerAction}>
      {item && !detail && loaded.state.status === "error" && <LoadError error={loaded.state.error} />}
      {item && !detail && loaded.state.status !== "error" && <Skeleton rows={6} height="h-9" />}
      {item && detail && (
        <WorkItemForm
          key={item.id}
          project={detail}
          tab={itemTab}
          repos={itemRepos}
          item={item}
          editable={editable}
          onDirtyChange={setDirty}
          onDone={async (shouldClose) => {
            if (shouldClose) close();
            await onChanged();
          }}
        />
      )}
    </Drawer>
  );
}

/** 任務表單（專案頁的新增與詳情抽屜、總覽的快速新增共用）。 */
export function WorkItemForm({
  project,
  tab,
  repos,
  item,
  editable,
  initialTitle,
  initialRepoId,
  onDirtyChange,
  onDone,
}: {
  project: ProjectDetail;
  tab: ListTab;
  repos: Repo[];
  item?: WorkItem;
  editable: boolean;
  initialTitle?: string;
  initialRepoId?: string;
  onDirtyChange?: (dirty: boolean) => void;
  onDone: (close: boolean) => Promise<void>;
}) {
  const isNative = tab === "general";
  const statuses = isNative ? (["todo", "in_progress", "done"] as const) : (["open", "closed"] as const);
  const [title, setTitle] = useState(item?.title ?? initialTitle ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [status, setStatus] = useState<string>(item?.status ?? statuses[0]);
  const [priority, setPriority] = useState<string>(item?.priority ?? "");
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  const [assignees, setAssignees] = useState<string[]>(item?.assignees.map((a) => a.userId).filter((v): v is string => Boolean(v)) ?? []);
  const [labels, setLabels] = useState(item?.labels.map((l) => l.name).join(", ") ?? "");
  const [depts, setDepts] = useState<string[]>(item?.labels.map((l) => l.name) ?? []);
  const [repoId, setRepoId] = useState(item?.repo?.id ?? (initialRepoId || (repos.length === 1 ? repos[0]!.id : "")));
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => setNotice(null), [title, body, status]);
  const dirty = item
    ? title !== item.title ||
      body !== item.body ||
      status !== item.status ||
      (priority || null) !== item.priority ||
      (dueDate || null) !== item.dueDate ||
      (isNative ? [...depts].sort().join() !== item.labels.map((l) => l.name).sort().join() : labels !== item.labels.map((l) => l.name).join(", ")) ||
      [...assignees].sort().join() !== item.assignees.map((a) => a.userId).filter(Boolean).sort().join()
    : Boolean(title || body);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  async function save() {
    setSaving(true);
    setError(null);
    const labelList = isNative
      ? depts.map((name) => ({ name }))
      : labels
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name }));
    const payload: Record<string, unknown> = {
      title,
      body,
      priority: priority || null,
      dueDate: dueDate || null,
      assigneeIds: assignees,
      labels: labelList,
    };
    if (isNative || item) payload.status = status;
    let res;
    if (item) {
      // 只送出有變更的欄位；GitHub 的欄位會排入佇列。
      const changes: Record<string, unknown> = {};
      if (title !== item.title) changes.title = title;
      if (body !== item.body) changes.body = body;
      if (status !== item.status) changes.status = status;
      if ((priority || null) !== item.priority) changes.priority = priority || null;
      if ((dueDate || null) !== item.dueDate) changes.dueDate = dueDate || null;
      const before = item.assignees.map((a) => a.userId).filter(Boolean).sort().join();
      if ([...assignees].sort().join() !== before) changes.assigneeIds = assignees;
      if ([...labelList.map((l) => l.name)].sort().join() !== item.labels.map((l) => l.name).sort().join()) changes.labels = labelList;
      res = await api<{ queued: string[] }>("PATCH", `/projects/${project.id}/work-items/${item.id}`, changes);
    } else {
      res = await api("POST", `/projects/${project.id}/work-items`, { ...payload, tab, ...(repoId ? { repoId } : {}) });
    }
    setSaving(false);
    if (!res.ok) return setError(res.error);
    const queued = item && (res.data as { queued?: string[] }).queued?.length;
    if (queued) setNotice(t("task.queued"));
    await onDone(!queued);
  }

  const memberIds = new Set(project.members.map((m) => m.id));
  const disabled = !editable;

  // TSK-6：只有通用任務能貼圖，圖片存在專案底下（任務可能還沒建立）。
  async function uploadTaskImage(file: File): Promise<string | null> {
    try {
      const small = await shrinkImage(file);
      const form = new FormData();
      form.append("file", small);
      const res = await fetch(`/api/projects/${project.id}/work-items/attachments`, { method: "POST", body: form, credentials: "same-origin" });
      return res.ok ? ((await res.json()) as { url: string }).url : null;
    } catch {
      return null;
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {item?.url && (
        <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-foreground hover:underline">
          <G.external size={16} strokeWidth={1.5} aria-hidden />
          {t("task.openOnGithub")}
        </a>
      )}
      {!isNative && !item && repos.length > 1 && (
        <Field label={t("task.repo")} htmlFor="wi-repo">
          <Select id="wi-repo" value={repoId} onChange={(e) => setRepoId(e.target.value)} required>
            <option value="" />
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {item && <TaskPages projectId={project.id} itemId={item.id} editable={editable} />}
      <Field label={t("task.title")} htmlFor="wi-title" required>
        <Input id="wi-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={256} disabled={disabled} />
      </Field>
      <Field label={t("task.body")} htmlFor="wi-body">
        <MarkdownField
          id="wi-body"
          value={body}
          onChange={setBody}
          disabled={disabled}
          members={project.members}
          imageUnsupportedHint={!isNative}
          onUploadImage={isNative ? uploadTaskImage : undefined}
        />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(isNative || item) && (
          <Field label={t("task.status")} htmlFor="wi-status">
            <Select id="wi-status" value={status} onChange={(e) => setStatus(e.target.value)} disabled={disabled}>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {t(`task.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t("task.priority")} htmlFor="wi-priority">
          <Select id="wi-priority" value={priority} onChange={(e) => setPriority(e.target.value)} disabled={disabled}>
            <option value="">{t("task.priority.none")}</option>
            {(["low", "medium", "high", "urgent"] as const).map((p) => (
              <option key={p} value={p}>
                {t(`task.priority.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("task.dueDate")} htmlFor="wi-due">
          <Input id="wi-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={disabled} />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-1" disabled={disabled}>
        <legend className="mb-1 text-xs text-muted-foreground">{t("task.assignees")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {project.members.map((m) => (
            <label key={m.id} className="flex h-8 items-center gap-2 text-sm">
              <Checkbox
                className="size-4"
                checked={assignees.includes(m.id)}
                onCheckedChange={(checked) => setAssignees((prev) => ((checked === true) ? [...prev, m.id] : prev.filter((id) => id !== m.id)))}
              />
              <Avatar name={m.name} src={m.avatarUrl} />
              {m.name}
            </label>
          ))}
        </div>
        {item?.assignees
          .filter((a) => !a.userId || !memberIds.has(a.userId))
          .map((a) => (
            <span key={a.githubLogin ?? a.userId} className="font-mono text-xs text-muted-foreground">
              @{a.githubLogin}
            </span>
          ))}
      </fieldset>
      {isNative ? (
        <Field label={t("task.departments")}>
          <DepartmentPicker value={depts} onChange={setDepts} disabled={disabled} />
        </Field>
      ) : (
        <Field label={t("task.labels")} htmlFor="wi-labels" hint={t("task.labelsHint")}>
          <Input id="wi-labels" value={labels} onChange={(e) => setLabels(e.target.value)} disabled={disabled} />
        </Field>
      )}
      <ErrorText error={error} />
      {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
      {editable && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button type="submit" className={`${button.primary} w-full sm:w-auto`} disabled={saving}>
            {item ? t("task.save") : t("task.create")}
          </button>
          {item?.pending && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <G.sync size={16} strokeWidth={1.5} aria-hidden />
              {t("task.pending")}
            </span>
          )}
          {item && item.source === "native" && (
            <button type="button" className={`${button.danger} w-full sm:ml-auto sm:w-auto`} onClick={() => setConfirmDelete(true)}>
              {t("task.delete")}
            </button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        message={t("task.deleteConfirm", { title: item?.title ?? "" })}
        confirmLabel={t("task.delete")}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          const res = await api("DELETE", `/projects/${project.id}/work-items/${item!.id}`);
          if (!res.ok) return setError(res.error);
          await onDone(true);
        }}
      />
    </form>
  );
}
