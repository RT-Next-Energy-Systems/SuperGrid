// 工作項列表與編輯（TSK-1 至 TSK-4、CAL-4）。通用分頁為原生任務，電路與程式分頁為 GitHub Issue。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../components/app/glyphs";
import { type BoardGroup, boardColumns, columnOf, TaskBoard } from "./TaskBoard";
import { TaskPages } from "./TaskPages";
import { type TemplateDraft, TemplateManagerDrawer, type WorkItemTemplate } from "./WorkItemTemplates";
import { MarkdownField } from "../../components/app/MarkdownField";
import { shrinkImage } from "../kb/images";
import { EmptyState } from "../../components/app/StateView";
import { Select } from "../../components/app/Select";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "../../components/app/Avatar";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { ExpandChevron, Reveal } from "../../components/app/Reveal";
import { button } from "../../components/app/styles";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { Pager, usePage } from "../../components/app/Pager";
import { Segmented } from "../../components/app/Segmented";
import { PickerMenu } from "../../components/app/PickerMenu";
import { Drawer, ErrorText, Field, LoadError, Skeleton, useDrawerHeaderSlot } from "../../components/app/ui";
import { MenuItem, Popover } from "../../components/app/Popover";
import { errorMessage, t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useDevice } from "../../lib/device";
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

export function WorkItemsPanel({ project, tab, repos, onListChanged }: { project: ProjectDetail; tab: ListTab; repos: Repo[]; /** 清單重新載入後（新增、修改、刪除之後）呼叫；第一次載入不算。通用分頁用來更新旁邊的近期活動。 */ onListChanged?: () => void }) {
  const { isDesktop, isPhone } = useDevice();
  const search = useSearch();
  // 篩選放在網址：重新整理、上一頁、分享連結都會保留。
  const state = ((["open", "completed", "all"] as const).find((v) => v === search.get("state")) ?? "open");
  const mine = search.get("mine") === "1";
  const repoFilter = search.get("repo") ?? "";
  // TSK-7：清單／看板（參數叫 layout，不能叫 view：程式、電路分頁的 view 是 Issue／預覽等分頁）；GitHub Issue 的看板可依狀態或優先級分欄（通用任務固定依狀態）。選擇放網址，重新整理仍保留。
  const view = search.get("layout") === "board" ? "board" : "list";
  const group: BoardGroup = tab !== "general" && search.get("group") === "priority" ? "priority" : "status";
  const listGroup: "none" | BoardGroup = search.get("lgroup") === "status" ? "status" : search.get("lgroup") === "priority" ? "priority" : "none";
  const priorityFilter = search.get("priority") ?? "";
  const sortBy = search.get("sort") === "priority" ? "priority" : search.get("sort") === "dueDate" ? "dueDate" : "default";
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
  const listLoads = useRef(0);
  const notifyChanged = useRef(onListChanged);
  notifyChanged.current = onListChanged;
  useEffect(() => {
    if (list.status === "ready" && listLoads.current++ > 0) notifyChanged.current?.();
  }, [list]);
  const { state: sync, reload: reloadSync } = useApi<{ connected: boolean; items: SyncState[] }>(`/projects/${project.id}/calendar-sync`);
  const editable = project.access.editableTabs.includes(tab);
  const openId = search.get("item");
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickRepo, setQuickRepo] = useState(repos.length === 1 ? repos[0]!.id : "");
  const [quickBusy, setQuickBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkConfirmDelete, setBulkConfirmDelete] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    setSelectedIds(new Set());
    setActiveId(null);
  }, [tab, view, state, mine, repoFilter, deptFilter, priorityFilter, sortBy]);
  const isNative = tab === "general";
  // Issue 一定要屬於某個 repo；沒有連結 repo 時無法快速新增。
  const canQuickAdd = editable && (isNative || repos.length > 0) && (view === "board" || state !== "completed");

  // 樂觀覆寫：改狀態、優先級時先在畫面上生效，伺服器回應並重新載入後清除；失敗就回滾（TSK-7）。
  const [optimistic, setOptimistic] = useState<Record<string, Partial<WorkItem>>>({});
  const serverItems = useMemo(() => (list.status === "ready" ? list.data.items : []), [list]);
  const items = useMemo(() => serverItems.map((i) => (optimistic[i.id] ? { ...i, ...optimistic[i.id] } : i)), [serverItems, optimistic]);
  const visibleItems = useMemo(() => {
    const rank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    let next = items;
    if (priorityFilter === "none") next = next.filter((i) => i.priority === null);
    else if (priorityFilter) next = next.filter((i) => i.priority === priorityFilter);
    if (sortBy === "priority") {
      next = [...next].sort((a, b) => (rank[a.priority ?? ""] ?? 4) - (rank[b.priority ?? ""] ?? 4));
    } else if (sortBy === "dueDate") {
      next = [...next].sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
    }
    return next;
  }, [items, priorityFilter, sortBy]);
  const pg = usePage(visibleItems.length);
  const groupedList = useMemo(() => {
    if (view !== "list" || listGroup === "none") return null;
    const cols = boardColumns(isNative, listGroup);
    return cols
      .map((col) => ({
        ...col,
        items: visibleItems.filter((item) => columnOf(item, listGroup) === col.key),
      }))
      .filter((g) => g.items.length > 0);
  }, [view, listGroup, isNative, visibleItems]);
  const displayedItems = useMemo(() => {
    if (view !== "list") return [];
    if (groupedList) {
      return groupedList.flatMap((g) => (collapsedGroups.has(g.key) ? [] : g.items));
    }
    return visibleItems.slice(pg.from, pg.to);
  }, [view, groupedList, collapsedGroups, visibleItems, pg.from, pg.to]);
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
    void Promise.all([reload(), reloadSync()]);
  }

  /** 看板欄底新增：依欄位帶入狀態或優先級；失敗時提示並丟出錯誤，讓輸入框保留文字。 */
  async function boardQuickAdd(groupKey: string, title: string, repoId?: string) {
    const extra: Record<string, unknown> = {};
    if (group === "priority") {
      if (groupKey !== "none") extra.priority = groupKey;
    } else {
      extra.status = groupKey;
    }
    const res = await api("POST", `/projects/${project.id}/work-items`, { title, tab, ...extra, ...(isNative ? {} : { repoId: repoId ?? quickRepo }) });
    if (!res.ok) {
      showToast({ tone: "error", message: errorMessage(res.error) });
      throw new Error(res.error.error);
    }
    void Promise.all([reload(), reloadSync()]);
  }

  const newLabel = isNative ? t("task.new") : t("task.newIssue");
  const quickAddForm = canQuickAdd && isNative ? (
    <form
      className="flex h-11 items-center gap-2 px-3"
      onSubmit={(e) => {
        e.preventDefault();
        void quickAdd();
      }}
          >
      <G.add size={16} aria-hidden className="shrink-0 text-muted-foreground" />
      <input
        ref={quickInputRef}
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
      {quickTitle.trim() && (
        <button type="submit" disabled={quickBusy} className={button.sm.primary}>
          {t("task.create")}
        </button>
      )}
    </form>
  ) : null;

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

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  async function batchPatch(changes: Record<string, unknown>) {
    const targets = items.filter((i) => selectedIds.has(i.id));
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const results = await Promise.all(targets.map((it) => api("PATCH", `/projects/${project.id}/work-items/${it.id}`, changes)));
    setBulkBusy(false);
    const okCount = results.filter((r) => r.ok).length;
    if (okCount > 0) showToast({ message: t("task.bulk.updated", { count: okCount }) });
    const firstErr = results.find((r) => !r.ok);
    if (firstErr && !firstErr.ok) showToast({ tone: "error", message: errorMessage(firstErr.error) });
    setSelectedIds(new Set());
    void Promise.all([reload(), reloadSync()]);
  }

  async function batchDelete() {
    const targets = items.filter((i) => selectedIds.has(i.id) && i.source === "native");
    setBulkConfirmDelete(false);
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const results = await Promise.all(targets.map((it) => api("DELETE", `/projects/${project.id}/work-items/${it.id}`)));
    setBulkBusy(false);
    const okCount = results.filter((r) => r.ok).length;
    if (okCount > 0) showToast({ message: t("task.bulk.deleted", { count: okCount }) });
    const firstErr = results.find((r) => !r.ok);
    if (firstErr && !firstErr.ok) showToast({ tone: "error", message: errorMessage(firstErr.error) });
    setSelectedIds(new Set());
    void Promise.all([reload(), reloadSync()]);
  }

  useEffect(() => {
    if (view !== "list" || creating || open || bulkConfirmDelete) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [aria-expanded="true"][aria-haspopup="menu"]')) return;
      const key = e.key.toLowerCase();
      if (key === "c" && canQuickAdd) {
        e.preventDefault();
        if (quickInputRef.current) quickInputRef.current.focus();
        else setCreating(true);
        return;
      }
      if (e.key === "Escape") {
        if (selectedIds.size > 0 || activeId) {
          setSelectedIds(new Set());
          setActiveId(null);
        }
        return;
      }
      if (displayedItems.length === 0) return;
      const idx = activeId ? displayedItems.findIndex((i) => i.id === activeId) : -1;
      if (key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        const nextIdx = idx < displayedItems.length - 1 ? idx + 1 : 0;
        setActiveId(displayedItems[nextIdx]!.id);
      } else if (key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        const prevIdx = idx > 0 ? idx - 1 : displayedItems.length - 1;
        setActiveId(displayedItems[prevIdx]!.id);
      } else if ((e.key === "Enter" || key === "o") && idx >= 0) {
        e.preventDefault();
        setOpen(displayedItems[idx]!.id);
      } else if (key === "x" && editable && idx >= 0) {
        e.preventDefault();
        toggleSelect(displayedItems[idx]!.id);
      } else if (key === "s" && editable && idx >= 0) {
        e.preventDefault();
        const cur = displayedItems[idx]!;
        const opts = statusOptions.map((o) => o.value);
        const nextStatus = opts[(opts.indexOf(cur.status) + 1) % opts.length]!;
        void patch(cur, { status: nextStatus }, nextStatus === "done" || nextStatus === "closed" ? { status: cur.status } : undefined);
      } else if (key === "p" && editable && idx >= 0) {
        e.preventDefault();
        const cur = displayedItems[idx]!;
        const opts = priorityOptions.map((o) => o.value);
        const curVal = cur.priority ?? "none";
        const nextPri = opts[(opts.indexOf(curVal) + 1) % opts.length]!;
        void patch(cur, { priority: nextPri === "none" ? null : nextPri });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, creating, open, bulkConfirmDelete, canQuickAdd, displayedItems, activeId, selectedIds.size, editable, statusOptions, priorityOptions, toggleSelect]);

  const activeFilterCount =
    (view === "list" && state !== "open" ? 1 : 0) +
    (mine ? 1 : 0) +
    (tab === "general" && deptFilter ? 1 : 0) +
    (view === "list" && priorityFilter ? 1 : 0) +
    (view === "list" && listGroup !== "none" ? 1 : 0) +
    (view === "list" && sortBy !== "default" ? 1 : 0) +
    (view === "board" && !isNative && group !== "status" ? 1 : 0);

  const clearTaskFilters = () => {
    const next = new URLSearchParams(window.location.search);
    for (const k of ["state", "mine", "dept", "priority", "lgroup", "sort", "group", "page"]) next.delete(k);
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  };

  return (
    <section className="@container flex flex-col gap-3">
      <div className={`flex items-center gap-2 ${isDesktop ? "flex-wrap" : "flex-nowrap"}`}>
        {isDesktop ? (
          <>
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
            {view === "list" && (
              <>
                <Select aria-label={t("task.priority")} value={priorityFilter} onChange={(e) => setParam("priority", e.target.value || null)} size="sm" className="max-w-36">
                  <option value="">{t("task.filter.allPriorities")}</option>
                  {(["urgent", "high", "medium", "low", "none"] as const).map((p) => (
                    <option key={p} value={p}>{t(`task.priority.${p}`)}</option>
                  ))}
                </Select>
                <Select aria-label={t("task.groupBy")} value={listGroup} onChange={(e) => setParam("lgroup", e.target.value === "none" ? null : e.target.value)} size="sm" className="max-w-32">
                  <option value="none">{t("task.group.none")}</option>
                  <option value="status">{t("task.group.status")}</option>
                  <option value="priority">{t("task.group.priority")}</option>
                </Select>
                <Select aria-label={t("task.sortBy")} value={sortBy} onChange={(e) => setParam("sort", e.target.value === "default" ? null : e.target.value)} size="sm" className="max-w-36">
                  <option value="default">{t("task.sort.default")}</option>
                  <option value="priority">{t("task.sort.priority")}</option>
                  <option value="dueDate">{t("task.sort.dueDate")}</option>
                </Select>
              </>
            )}
          </>
        ) : (
          <>
            <Segmented
              label={t("task.view")}
              value={view}
              onChange={(v) => setParam("layout", v === "list" ? null : v)}
              options={[
                { value: "list", label: t("task.view.list") },
                { value: "board", label: t("task.view.board") },
              ]}
            />
            <button
              ref={setFilterAnchor}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={filterOpen}
              aria-label={activeFilterCount > 0 ? `${t("filters.title")} (${activeFilterCount})` : t("filters.title")}
              className={`${button.sm.secondary} shrink-0`}
              onClick={() => setFilterOpen((v) => !v)}
            >
              <G.filter size={16} aria-hidden />
              <span>{t("filters.title")}</span>
              {activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeFilterCount}</span>}
            </button>
            <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} label={t("filters.title")} width={288}>
              {isPhone && (
                <div className="flex items-center justify-between border-b border-border px-2 pb-2">
                  <span className="text-sm font-medium">{t("filters.title")}</span>
                  {activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeFilterCount}</span>}
                </div>
              )}
              <div className="flex flex-col gap-3 p-2">
                {view === "list" && (
                  <Field label={t("task.status")}>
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
                  </Field>
                )}
                {view === "board" && !isNative && (
                  <Field label={t("task.board.group")}>
                    <Segmented
                      label={t("task.board.group")}
                      value={group}
                      onChange={(v) => setParam("group", v === "status" ? null : v)}
                      options={[
                        { value: "status", label: t("task.status") },
                        { value: "priority", label: t("task.priority") },
                      ]}
                    />
                  </Field>
                )}
                <button
                  type="button"
                  aria-pressed={mine}
                  onClick={() => setMine((v) => !v)}
                  className={`${button.sm.secondary} w-full justify-center ${mine ? "on-selected border-transparent bg-selected font-medium !text-selected-foreground hover:bg-selected!" : ""}`}
                >
                  {t("task.filter.mine")}
                </button>
                {tab === "general" && (
                  <Field label={t("task.departments")} htmlFor="wi-filter-dept">
                    <Select id="wi-filter-dept" aria-label={t("task.departments")} value={deptFilter} onChange={(e) => setParam("dept", e.target.value || null)} size="sm">
                      <option value="">{t("task.filter.allDepartments")}</option>
                      {deptList.status === "ready" && deptList.data.departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                    </Select>
                  </Field>
                )}
                {view === "list" && (
                  <>
                    <Field label={t("task.priority")} htmlFor="wi-filter-pri">
                      <Select id="wi-filter-pri" aria-label={t("task.priority")} value={priorityFilter} onChange={(e) => setParam("priority", e.target.value || null)} size="sm">
                        <option value="">{t("task.filter.allPriorities")}</option>
                        {(["urgent", "high", "medium", "low", "none"] as const).map((p) => (
                          <option key={p} value={p}>{t(`task.priority.${p}`)}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={t("task.groupBy")} htmlFor="wi-filter-grp">
                      <Select id="wi-filter-grp" aria-label={t("task.groupBy")} value={listGroup} onChange={(e) => setParam("lgroup", e.target.value === "none" ? null : e.target.value)} size="sm">
                        <option value="none">{t("task.group.none")}</option>
                        <option value="status">{t("task.group.status")}</option>
                        <option value="priority">{t("task.group.priority")}</option>
                      </Select>
                    </Field>
                    <Field label={t("task.sortBy")} htmlFor="wi-filter-sort">
                      <Select id="wi-filter-sort" aria-label={t("task.sortBy")} value={sortBy} onChange={(e) => setParam("sort", e.target.value === "default" ? null : e.target.value)} size="sm">
                        <option value="default">{t("task.sort.default")}</option>
                        <option value="priority">{t("task.sort.priority")}</option>
                        <option value="dueDate">{t("task.sort.dueDate")}</option>
                      </Select>
                    </Field>
                  </>
                )}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearTaskFilters();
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
        )}
        {!editable && <span className="ml-auto text-xs text-muted-foreground phone-sr-only">{t("task.readOnly", { tab: t(`tab.${tab}`) })}</span>}
        {editable && (isNative || repos.length > 0) && (
          <button type="button" aria-label={newLabel} onClick={() => setCreating(true)} className={`${button.sm.primary} ml-auto shrink-0`}>
            <G.add size={16} aria-hidden />
            <span className="phone-sr-only">{newLabel}</span>
          </button>
        )}
        {isDesktop && (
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
        )}
      </div>

      <ErrorText error={actionError} />
      {list.status === "loading" && <Skeleton rows={6} height="h-11" />}
      {list.status === "error" && <LoadError error={list.error} onRetry={() => void reload()} />}
      {list.status === "ready" && view === "board" && (
        <>
          {quickAddForm && <div className="rounded-card border bg-card">{quickAddForm}</div>}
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
      {list.status === "ready" && view === "list" && (() => {
        const hasNarrowFilter = mine || Boolean(deptFilter && tab === "general") || Boolean(priorityFilter) || state !== "open";
        const emptyNode = visibleItems.length === 0 && (
          <EmptyState
            action={
              hasNarrowFilter ? (
                <button type="button" className={button.sm.secondary} onClick={clearTaskFilters}>
                  {t("overview.clearFilter")}
                </button>
              ) : editable && (isNative || repos.length > 0) ? (
                <button type="button" className={button.sm.primary} onClick={() => setCreating(true)}>
                  <G.add size={16} aria-hidden />
                  {newLabel}
                </button>
              ) : undefined
            }
          >
            {hasNarrowFilter ? t(isNative ? "task.emptyFiltered" : "task.issues.emptyFiltered") : t(isNative ? "task.empty" : "task.issues.empty")}
          </EmptyState>
        );

        const renderRow = (item: WorkItem) => {
          const isSelected = selectedIds.has(item.id);
          const isActive = activeId === item.id;
          return (
            <li
              key={item.id}
              onClick={() => {
                setActiveId(item.id);
                setOpen(item.id);
              }}
              className={`flex min-h-11 cursor-pointer items-center gap-3 border-b px-3 transition-colors duration-120 ease-out last:border-b-0 hover:bg-accent/50 ${isActive ? "bg-accent/40 ring-1 ring-inset ring-ring" : ""} ${isSelected ? "bg-accent/30" : ""}`}
            >
              {editable && !isPhone && (
                <span
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex shrink-0 items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                >
                  <Checkbox
                    aria-label={t("task.bulk.selectItem", { title: item.title })}
                    checked={isSelected}
                    onCheckedChange={() => toggleSelect(item.id)}
                  />
                </span>
              )}
              {!isPhone && (
                <PickerMenu
                  label={t("task.priority")}
                  value={item.priority ?? "none"}
                  disabled={!editable}
                  options={priorityOptions}
                  onSelect={(v) => void patch(item, { priority: v === "none" ? null : v })}
                >
                  <PriorityIcon priority={item.priority} />
                </PickerMenu>
              )}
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
                  setActiveId(item.id);
                  setOpen(item.id);
                }}
                className="ml-1 min-w-0 flex-1 rounded-md py-2 text-left text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className={`${isPhone ? "line-clamp-2" : "block truncate"} ${item.isCompleted ? "text-muted-foreground line-through" : ""}`}>{item.title}</span>
                {isPhone && (item.priority || item.repo || item.dueDate) && (
                  <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs font-normal text-muted-foreground">
                    {item.priority && (
                      <span className="inline-flex shrink-0 items-center" title={t(`task.priority.${item.priority}`)}>
                        <PriorityIcon priority={item.priority} />
                      </span>
                    )}
                    {item.repo && (
                      <span className="truncate font-mono">
                        {item.repo.displayName}
                        {item.number ? `#${item.number}` : ""}
                      </span>
                    )}
                    {item.dueDate && (
                      <span className="ml-auto shrink-0">
                        <DueBadge date={item.dueDate} />
                      </span>
                    )}
                  </span>
                )}
              </button>
              <span className="flex shrink-0 items-center gap-2">
                {item.pending && <G.sync size={16} strokeWidth={1.5} role="img" aria-label={t("task.pending")} className="text-muted-foreground motion-safe:animate-spin" />}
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
                {(!isPhone || syncById.get(item.id)?.status === "failed") && (
                  <CalendarStatus sync={syncById.get(item.id)} projectId={project.id} itemId={item.id} onRetried={reloadSync} />
                )}
                <span className="flex -space-x-1">
                  {item.assignees.slice(0, isPhone ? 1 : 3).map((a) => (
                    <Avatar key={a.userId ?? a.githubLogin} name={a.name ?? "?"} src={a.avatarUrl} />
                  ))}
                </span>
                {!isPhone && (
                  <span className="text-right empty:hidden sm:min-w-12 sm:empty:block">
                    <DueBadge date={item.dueDate} />
                  </span>
                )}
              </span>
            </li>
          );
        };

        if (groupedList) {
          return (
            <div className="flex flex-col gap-3">
              {quickAddForm && <div className="rounded-card border bg-card">{quickAddForm}</div>}
              {emptyNode}
              {groupedList.map((g) => {
                const isOpen = !collapsedGroups.has(g.key);
                return (
                  <section key={g.key} className="rounded-card border bg-card">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setCollapsedGroups((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.key)) next.delete(g.key);
                          else next.add(g.key);
                          return next;
                        })
                      }
                      className="flex h-10 w-full items-center gap-2 border-b border-border px-3 text-left text-sm font-medium hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <ExpandChevron open={isOpen} />
                      {g.icon}
                      <span>{g.label}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{g.items.length}</span>
                    </button>
                    <Reveal open={isOpen}>
                      <ul className="[&>li:last-child]:rounded-b-md">{g.items.map(renderRow)}</ul>
                    </Reveal>
                  </section>
                );
              })}
            </div>
          );
        }

        if (visibleItems.length === 0 && !quickAddForm) return emptyNode;
        return (
          <>
            <ul className="rounded-card border bg-card [&>li:first-child]:rounded-t-md [&>li:last-child]:rounded-b-md">
              {quickAddForm && (
                <li className="border-b last:border-b-0">{quickAddForm}</li>
              )}
              {visibleItems.slice(pg.from, pg.to).map(renderRow)}
            </ul>
            {emptyNode}
          </>
        );
      })()}
      {list.status === "ready" && view === "list" && !groupedList && <Pager {...pg} total={visibleItems.length} />}
      {list.status === "ready" && view === "list" && visibleItems.length > 0 && (
        <p className="hidden text-xs text-muted-foreground lg:block">{t("task.keyboardHint")}</p>
      )}
      {editable && view === "list" && selectedIds.size > 0 && (
        <div
          role="region"
          aria-label={t("task.bulk.selected", { count: selectedIds.size })}
          className="fixed bottom-[calc(var(--bottom-nav-h,0px)+1rem)] left-1/2 z-30 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 shadow-lg"
        >
          <span className="text-xs font-medium tabular-nums">{t("task.bulk.selected", { count: selectedIds.size })}</span>
          <PickerMenu
            label={t("task.bulk.setStatus")}
            value=""
            disabled={bulkBusy}
            wide
            options={statusOptions}
            onSelect={(v) => void batchPatch({ status: v })}
          >
            <span className={`${button.sm.secondary} inline-flex items-center gap-1`}>{t("task.bulk.setStatus")}</span>
          </PickerMenu>
          <PickerMenu
            label={t("task.bulk.setPriority")}
            value=""
            disabled={bulkBusy}
            wide
            options={priorityOptions}
            onSelect={(v) => void batchPatch({ priority: v === "none" ? null : v })}
          >
            <span className={`${button.sm.secondary} inline-flex items-center gap-1`}>{t("task.bulk.setPriority")}</span>
          </PickerMenu>
          {isNative && (
            <button type="button" disabled={bulkBusy} onClick={() => setBulkConfirmDelete(true)} className={button.sm.danger}>
              {t("task.bulk.delete")}
            </button>
          )}
          <button type="button" disabled={bulkBusy} onClick={() => setSelectedIds(new Set())} className={button.sm.ghost}>
            {t("task.bulk.clear")}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={bulkConfirmDelete}
        message={t("task.bulk.deleteConfirm", { count: items.filter((i) => selectedIds.has(i.id) && i.source === "native").length })}
        confirmLabel={t("task.bulk.delete")}
        onCancel={() => setBulkConfirmDelete(false)}
        onConfirm={batchDelete}
      />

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
          onDone={() => {
            setDirty(false);
            setCreating(false);
            setQuickTitle("");
            void Promise.all([reload(), reloadSync()]);
          }}
        />
      </Drawer>
      <WorkItemDrawer
        project={project}
        tab={tab}
        repos={repos}
        item={open ?? null}
        onClose={() => setOpen(null)}
        onChanged={() => {
          void Promise.all([reload(), reloadSync()]);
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
          onAutoSaved={() => void Promise.resolve(onChanged())}
          onDone={(queued) => {
            close();
            void Promise.resolve(onChanged());
            if (queued) {
              setTimeout(() => void Promise.resolve(onChanged()), 4000);
            }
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
  onAutoSaved,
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
  onAutoSaved?: () => void;
  onDone: (queued?: boolean) => Promise<void> | void;
}) {
  const isNative = tab === "general";
  const statuses = isNative ? (["todo", "in_progress", "done"] as const) : (["open", "in_review", "closed"] as const);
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
  const [saving, setSaving] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [manageTemplates, setManageTemplates] = useState(false);
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null);
  const headerSlot = useDrawerHeaderSlot();
  const [templateMenuEl, setTemplateMenuEl] = useState<HTMLButtonElement | null>(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const templatesApi = useApi<{ templates: WorkItemTemplate[] }>(`/projects/${project.id}/work-items/templates`);
  const templates = templatesApi.state.status === "ready" ? templatesApi.state.data.templates : [];

  const dirty = !item && Boolean(title || body);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const savedRef = useRef({
    title: item?.title ?? "",
    body: item?.body ?? "",
    labels: item?.labels.map((l) => l.name).join(", ") ?? "",
  });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const patchField = useCallback(async (changes: Record<string, unknown>, synced?: Partial<{ title: string; body: string; labels: string }>) => {
    if (!item || !editable || Object.keys(changes).length === 0) return;
    setAutoSaveState("saving");
    setError(null);
    const res = await api<{ queued: string[] }>("PATCH", `/projects/${project.id}/work-items/${item.id}`, changes);
    if (!res.ok) {
      setAutoSaveState("idle");
      setError(res.error);
      return;
    }
    if (synced?.title !== undefined) savedRef.current.title = synced.title;
    if (synced?.body !== undefined) savedRef.current.body = synced.body;
    if (synced?.labels !== undefined) savedRef.current.labels = synced.labels;
    setAutoSaveState("saved");
    onAutoSaved?.();
  }, [item, editable, project.id, onAutoSaved]);

  const pendingFlushRef = useRef<(() => void) | null>(null);

  // 文字欄位（標題、內文、標籤）輸入停頓 600ms 自動儲存，並在卸載（例如按 Esc 關閉）時立即送出待存變更。
  useEffect(() => {
    if (!item || !editable) return;
    const changes: Record<string, unknown> = {};
    const synced: Partial<{ title: string; body: string; labels: string }> = {};
    if (title.trim() && title !== savedRef.current.title) {
      changes.title = title;
      synced.title = title;
    }
    if (body !== savedRef.current.body) {
      changes.body = body;
      synced.body = body;
    }
    if (!isNative && labels !== savedRef.current.labels) {
      changes.labels = labels.split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((name) => ({ name }));
      synced.labels = labels;
    }
    if (Object.keys(changes).length === 0) {
      pendingFlushRef.current = null;
      return;
    }
    const flush = () => {
      pendingFlushRef.current = null;
      void patchField(changes, synced);
    };
    pendingFlushRef.current = flush;
    debounceRef.current = setTimeout(flush, 600);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [item, editable, isNative, title, body, labels, patchField]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      pendingFlushRef.current?.();
    };
  }, []);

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
      status,
      priority: priority || null,
      dueDate: dueDate || null,
      assigneeIds: assignees,
      labels: labelList,
    };
    if (item) {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      pendingFlushRef.current = null;
      const res = await api<{ queued: string[] }>("PATCH", `/projects/${project.id}/work-items/${item.id}`, payload);
      setSaving(false);
      if (!res.ok) return setError(res.error);
      savedRef.current = { title, body, labels };
      await onDone(res.data.queued.length > 0);
      return;
    }
    const res = await api("POST", `/projects/${project.id}/work-items`, { ...payload, tab, ...(repoId ? { repoId } : {}) });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    await onDone(!isNative);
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
      if (!res.ok) return null;
      const data = (await res.json()) as { url: string; signedUrl?: string };
      // GitHub Issue 的內文會同步到 GitHub，需用帶簽章的絕對網址，讓 GitHub Camo 代理在沒有 cookie 的情況下也能讀取圖片。
      return isNative ? data.url : `${window.location.origin}${data.signedUrl ?? data.url}`;
    } catch {
      return null;
    }
  }

  function applyTemplate(id: string) {
    setSelectedTemplateId(id);
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    if (tpl.title) setTitle(tpl.title);
    setBody(tpl.body);
    setPriority(tpl.priority ?? "");
    const names = tpl.labels.map((l) => l.name);
    if (isNative) setDepts(names);
    else setLabels(names.join(", "));
  }

  const templateMenu = editable ? (
    <>
      <button
        ref={setTemplateMenuEl}
        type="button"
        className={button.ghost}
        aria-haspopup="menu"
        aria-expanded={templateMenuOpen}
        aria-label={t("side.more")}
        title={t("side.more")}
        onClick={() => setTemplateMenuOpen((v) => !v)}
      >
        <G.more size={16} strokeWidth={1.5} aria-hidden />
      </button>
      <Popover anchor={templateMenuEl} open={templateMenuOpen} onClose={() => setTemplateMenuOpen(false)} width={220} label={t("task.template")}>
        {!item && (
          <>
            <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("task.template")}</p>
            {templates.length === 0 ? (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("task.template.empty")}</p>
            ) : (
              templates.map((tpl) => (
                <MenuItem
                  key={tpl.id}
                  icon={selectedTemplateId === tpl.id ? <G.check size={16} aria-hidden /> : <span className="size-4 shrink-0" aria-hidden />}
                  onClick={() => {
                    applyTemplate(tpl.id);
                    setTemplateMenuOpen(false);
                  }}
                >
                  <span className="truncate">{tpl.name}</span>
                </MenuItem>
              ))
            )}
            <div className="my-1 border-t border-border" />
            <MenuItem
              icon={<G.settings size={16} aria-hidden />}
              onClick={() => {
                setTemplateMenuOpen(false);
                setTemplateDraft(null);
                setManageTemplates(true);
              }}
            >
              {t("task.template.manage")}
            </MenuItem>
          </>
        )}
        <MenuItem
          icon={<G.saveTemplate size={16} aria-hidden />}
          onClick={() => {
            setTemplateMenuOpen(false);
            setTemplateDraft({
              title,
              body,
              priority,
              labels: isNative ? depts.join(", ") : labels,
            });
            setManageTemplates(true);
          }}
        >
          {t("task.template.saveAs")}
        </MenuItem>
      </Popover>
    </>
  ) : null;

  return (
    <>
    {templateMenu && headerSlot ? createPortal(templateMenu, headerSlot) : null}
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
      <Field label={t("task.title")} htmlFor="wi-title" required>
        <Input
          id="wi-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            if (item && title.trim() && title !== savedRef.current.title) {
              if (debounceRef.current) clearTimeout(debounceRef.current);
              pendingFlushRef.current = null;
              void patchField({ title }, { title });
            }
          }}
          required
          maxLength={256}
          disabled={disabled}
        />
      </Field>
      <Field label={t("task.body")} htmlFor="wi-body">
        <div
          onBlur={() => {
            if (item && body !== savedRef.current.body) {
              if (debounceRef.current) clearTimeout(debounceRef.current);
              pendingFlushRef.current = null;
              void patchField({ body }, { body });
            }
          }}
        >
          <MarkdownField
            id="wi-body"
            value={body}
            onChange={setBody}
            disabled={disabled}
            members={project.members}
            onUploadImage={uploadTaskImage}
          />
        </div>
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {item && <Field label={t("task.status")} htmlFor="wi-status">
          <Select
            id="wi-status"
            value={status}
            onChange={(e) => {
              const v = e.target.value;
              setStatus(v);
              if (item) void patchField({ status: v });
            }}
            disabled={disabled}
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {t(`task.status.${s}`)}
              </option>
            ))}
          </Select>
        </Field>}
        <Field label={t("task.priority")} htmlFor="wi-priority">
          <Select
            id="wi-priority"
            value={priority}
            onChange={(e) => {
              const v = e.target.value;
              setPriority(v);
              if (item) void patchField({ priority: v || null });
            }}
            disabled={disabled}
          >
            <option value="">{t("task.priority.none")}</option>
            {(["low", "medium", "high", "urgent"] as const).map((p) => (
              <option key={p} value={p}>
                {t(`task.priority.${p}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("task.dueDate")} htmlFor="wi-due">
          <Input
            id="wi-due"
            type="date"
            value={dueDate}
            onChange={(e) => {
              const v = e.target.value;
              setDueDate(v);
              if (item) void patchField({ dueDate: v || null });
            }}
            disabled={disabled}
          />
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
                onCheckedChange={(checked) => {
                  const next = checked === true ? [...assignees, m.id] : assignees.filter((id) => id !== m.id);
                  setAssignees(next);
                  if (item) void patchField({ assigneeIds: next });
                }}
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
          <DepartmentPicker
            value={depts}
            onChange={(next) => {
              setDepts(next);
              if (item) void patchField({ labels: next.map((name) => ({ name })) });
            }}
            disabled={disabled}
          />
        </Field>
      ) : (
        <Field label={t("task.labels")} htmlFor="wi-labels" hint={t("task.labelsHint")}>
          <Input
            id="wi-labels"
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
            onBlur={() => {
              if (item && labels !== savedRef.current.labels) {
                if (debounceRef.current) clearTimeout(debounceRef.current);
                pendingFlushRef.current = null;
                const labelList = labels
                  .split(/[,，]/)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .map((name) => ({ name }));
                void patchField({ labels: labelList }, { labels });
              }
            }}
            disabled={disabled}
          />
        </Field>
      )}
      {/* 引用的頁面放在任務本身的欄位之後：抽屜先看到標題與描述（參考 Linear、Jira 的詳情順序）。 */}
      {item && <TaskPages projectId={project.id} itemId={item.id} editable={editable} />}
      <ErrorText error={error} />
      {editable && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button type="submit" className={`${button.primary} w-full sm:w-auto`} disabled={saving}>
            {item ? t("task.save") : t("task.create")}
          </button>
          {item && autoSaveState !== "idle" && (
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {autoSaveState === "saving" ? t("task.autoSaving") : t("task.autoSaved")}
            </span>
          )}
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
          await onDone(false);
        }}
      />
    </form>
    <TemplateManagerDrawer
      open={manageTemplates}
      onClose={() => {
        setManageTemplates(false);
        setTemplateDraft(null);
      }}
      project={project}
      templates={templates}
      initialDraft={templateDraft}
      onChanged={templatesApi.reload}
    />
    </>
  );
}
