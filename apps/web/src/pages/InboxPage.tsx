// 收件匣（NTF-7）：Split View Triage 中心，「未讀／全部」切換、左側清單 + 右側即時預覽（手機／平板改用抽屜預覽）。
// 每 30 秒與視窗取得焦點時更新（輪詢，ADR 0034）。
import { useCallback, useEffect, useMemo, useState } from "react";
import { Avatar } from "../components/app/Avatar";
import { G } from "../components/app/glyphs";
import { PriorityIcon, StatusIcon } from "../components/app/icons";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { Pager, usePage } from "../components/app/Pager";
import { PickerMenu, ShellPanel, SideNav, useShell } from "@kit/UI";
import { Segmented } from "../components/app/Segmented";
import { EmptyState } from "../components/app/StateView";
import { button } from "../components/app/styles";
import { Badge, Drawer, Link, LoadError, Skeleton } from "../components/app/ui";
import { errorMessage, t, tx } from "../i18n";
import { api } from "../lib/api";
import { useMinWidth } from "../lib/device";
import { formatFullDate, formatRelative } from "../lib/format";
import { refreshUnread, setUnread } from "../lib/inbox";
import { navigate, useSearch } from "../lib/router";
import { showToast } from "../lib/toast";
import { useApi, useInterval } from "../lib/use-api";
import { DueBadge } from "./OverviewPage";
import type { ProjectDetail, WorkItem } from "./project/types";

interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  read: boolean;
  createdAt: string;
}

type ParsedTarget =
  | { kind: "task"; projectId: string; tab: string; itemId: string }
  | { kind: "kb"; pageId: string }
  | { kind: "other" };

function parseTarget(href: string): ParsedTarget {
  try {
    const u = new URL(href, "http://local");
    const pm = u.pathname.match(/^\/projects\/([^/]+)(?:\/([^/]+))?$/);
    const itemId = u.searchParams.get("item");
    if (pm && itemId) {
      return { kind: "task", projectId: pm[1]!, tab: pm[2] ?? u.searchParams.get("tab") ?? "general", itemId };
    }
    const km = u.pathname.match(/^\/kb\/([^/]+)$/);
    if (km) {
      return { kind: "kb", pageId: km[1]! };
    }
  } catch {
    /* ignore malformed href */
  }
  return { kind: "other" };
}

function TaskTargetPreview({ projectId, tab, itemId }: { projectId: string; tab: string; itemId: string }) {
  const { state: projState } = useApi<ProjectDetail>(`/projects/${projectId}`);
  const { state: listState, reload } = useApi<{ items: WorkItem[] }>(`/projects/${projectId}/work-items?tab=${encodeURIComponent(tab)}&state=all`);
  const item = listState.status === "ready" ? listState.data.items.find((i) => i.id === itemId) : undefined;
  const project = projState.status === "ready" ? projState.data : undefined;
  const editable = project ? project.access.editableTabs.includes(tab as "general" | "circuit" | "code") : false;
  const isNative = item ? item.source === "native" : tab === "general";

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

  async function quickPatch(changes: Record<string, unknown>) {
    if (!item) return;
    const res = await api("PATCH", `/projects/${projectId}/work-items/${item.id}`, changes);
    if (!res.ok) {
      showToast({ tone: "error", message: errorMessage(res.error) });
      return;
    }
    void reload();
  }

  if (listState.status === "loading" || projState.status === "loading") {
    return <Skeleton rows={3} height="h-8" />;
  }
  if (!item) {
    return <p className="text-xs text-muted-foreground">{t("inbox.previewUnavailable")}</p>;
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border bg-background p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        {project && <Badge>{project.name}</Badge>}
        <PickerMenu aria-label={t("task.status")} value={item.status} disabled={!editable} options={statusOptions} onChange={(v) => void quickPatch({ status: v })} label={t(`task.status.${item.status}`)} icon={<StatusIcon status={item.status} />} />
        <PickerMenu aria-label={t("task.priority")} value={item.priority ?? "none"} disabled={!editable} options={priorityOptions} onChange={(v) => void quickPatch({ priority: v === "none" ? null : v })} label={t(`task.priority.${item.priority ?? "none"}`)} icon={<PriorityIcon priority={item.priority} />} />
        {item.dueDate && <DueBadge date={item.dueDate} />}
      </div>
      <h3 className={`text-sm font-medium ${item.isCompleted ? "text-muted-foreground line-through" : ""}`}>{item.title}</h3>
      {item.body && <p className="line-clamp-6 whitespace-pre-wrap text-xs text-muted-foreground">{item.body}</p>}
      {item.assignees.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {item.assignees.map((a) => (
            <span key={a.userId ?? a.githubLogin} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Avatar name={a.name ?? "?"} src={a.avatarUrl} />
              <span>{a.name ?? a.githubLogin}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function KbTargetPreview({ pageId }: { pageId: string }) {
  const { state } = useApi<{ title: string; icon: string | null; updatedAt: string; lastEditedByName: string | null }>(`/kb/pages/${pageId}`);
  if (state.status === "loading") return <Skeleton rows={2} height="h-8" />;
  if (state.status === "error") return <p className="text-xs text-muted-foreground">{t("inbox.previewUnavailable")}</p>;
  const p = state.data;
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-background p-3.5">
      <div className="flex items-center gap-2">
        <G.page size={16} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="truncate text-sm font-medium">
          {p.icon ? `${p.icon} ` : ""}
          {p.title || t("kb.untitled")}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {formatRelative(p.updatedAt)}
        {p.lastEditedByName ? ` · ${p.lastEditedByName}` : ""}
      </p>
    </div>
  );
}

function NotificationDetail({
  n,
  onMarkRead,
  onOpenTarget,
}: {
  n: Notification;
  onMarkRead: (n: Notification) => void;
  onOpenTarget: (n: Notification) => void;
}) {
  const target = useMemo(() => parseTarget(n.href), [n.href]);
  const kindLabel = tx(`inbox.kind.${n.kind}`, "");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {kindLabel && <Badge>{kindLabel}</Badge>}
        <span className="text-xs text-muted-foreground" title={formatFullDate(n.createdAt)}>
          {formatRelative(n.createdAt)}
        </span>
        {!n.read && (
          <button type="button" onClick={() => onMarkRead(n)} className={`${button.sm.ghost} ml-auto`}>
            <G.check size={16} aria-hidden />
            {t("inbox.markRead")}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold leading-snug">{n.title}</h2>
        {n.body && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>}
      </div>
      {target.kind === "task" && <TaskTargetPreview projectId={target.projectId} tab={target.tab} itemId={target.itemId} />}
      {target.kind === "kb" && <KbTargetPreview pageId={target.pageId} />}
      <div className="flex items-center gap-2 pt-1">
        <button type="button" onClick={() => onOpenTarget(n)} className={button.primary}>
          <G.external size={16} aria-hidden />
          {t("inbox.openTarget")}
        </button>
      </div>
    </div>
  );
}

const filterHref = (f: "unread" | "all") => (f === "unread" ? "/inbox" : "/inbox?filter=all");

export function InboxPage() {
  const search = useSearch();
  const isWide = useMinWidth(1024);
  const filter = search.get("filter") === "all" ? "all" : "unread";
  const { state, reload } = useApi<{ unread: number; items: Notification[] }>(`/me/notifications?filter=${filter}`);
  const data = state.status === "ready" ? state.data : null;
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const items = useMemo(
    () => (data ? data.items.map((n) => (readIds.has(n.id) ? { ...n, read: true } : n)) : []),
    [data, readIds],
  );
  const pg = usePage(items.length);
  const visibleItems = useMemo(() => items.slice(pg.from, pg.to), [items, pg.from, pg.to]);

  const [selectedItem, setSelectedItem] = useState<Notification | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (data) setUnread(data.unread);
  }, [data]);
  useInterval(() => void reload(), 30_000);
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  const selected = useMemo(() => {
    if (!selectedItem) return null;
    const live = items.find((i) => i.id === selectedItem.id);
    if (live) return live;
    return readIds.has(selectedItem.id) ? { ...selectedItem, read: true } : selectedItem;
  }, [items, selectedItem, readIds]);

  // 桌面版預設選取第一筆，方便直接預覽或用 J/K 瀏覽。
  useEffect(() => {
    if (isWide && visibleItems.length > 0 && !selectedItem) {
      setSelectedItem(visibleItems[0]!);
    }
  }, [isWide, visibleItems, selectedItem]);

  // 篩選放網址：不論從頂列切換器（手機／平板）或第二層連結（電腦版）換篩選，都清掉選取與本頁已讀暫存。
  useEffect(() => {
    setSelectedItem(null);
    setDrawerOpen(false);
    setReadIds(new Set());
  }, [filter]);
  function setFilter(next: "unread" | "all") {
    navigate(filterHref(next), { replace: true }); // 換篩選就回到第一頁
  }
  // 電腦版的篩選放 AppShell 第二層（kit patterns.md §1「第二層放什麼」：資料夾／篩選），頂列不再重複。
  const panel = useShell()?.panelAvailable ?? false;

  const markRead = useCallback(async (n: Notification) => {
    if (n.read || readIds.has(n.id)) return;
    setReadIds((prev) => new Set(prev).add(n.id));
    await api("POST", `/me/notifications/${n.id}/read`);
    void refreshUnread();
  }, [readIds]);

  const openTarget = useCallback(async (n: Notification) => {
    if (!n.read && !readIds.has(n.id)) {
      setReadIds((prev) => new Set(prev).add(n.id));
      await api("POST", `/me/notifications/${n.id}/read`);
      void refreshUnread();
    }
    navigate(n.href);
  }, [readIds]);

  function selectItem(n: Notification) {
    setSelectedItem(n);
    if (!n.read) void markRead(n);
    if (!isWide) setDrawerOpen(true);
  }

  async function markAll() {
    await api("POST", "/me/notifications/read-all");
    setSelectedItem(null);
    setReadIds(new Set());
    await reload();
    void refreshUnread();
  }

  useEffect(() => {
    if (!isWide || visibleItems.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const key = e.key.toLowerCase();
      const idx = selected ? visibleItems.findIndex((i) => i.id === selected.id) : -1;
      if (key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        const next = visibleItems[idx < visibleItems.length - 1 ? idx + 1 : 0]!;
        setSelectedItem(next);
        if (!next.read) void markRead(next);
      } else if (key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        const prev = visibleItems[idx > 0 ? idx - 1 : visibleItems.length - 1]!;
        setSelectedItem(prev);
        if (!prev.read) void markRead(prev);
      } else if (e.key === "Enter" && selected) {
        e.preventDefault();
        void openTarget(selected);
      } else if (key === "r" && selected && !selected.read) {
        e.preventDefault();
        void markRead(selected);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isWide, visibleItems, selected, markRead, openTarget]);

  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-4 pb-6">
      <PageBar>
        <PageTitle>
          <Link href="/inbox" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("inbox.title")}
          </Link>
        </PageTitle>
        {!panel && (
          <Segmented
            label={t("inbox.filter")}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "unread", label: t("inbox.unread") },
              { value: "all", label: t("inbox.all") },
            ]}
          />
        )}
        <button type="button" aria-label={t("inbox.markAll")} className={`${button.sm.secondary} ml-auto shrink-0`} disabled={!data || data.unread === 0} onClick={() => void markAll()}>
          <G.markAllRead size={16} aria-hidden />
          <span className="phone-sr-only">{t("inbox.markAll")}</span>
        </button>
      </PageBar>
      {panel && (
        <ShellPanel>
          <SideNav
            label={t("inbox.filter")}
            current={filterHref(filter)}
            groups={[
              {
                title: "",
                items: [
                  { href: filterHref("unread"), label: t("inbox.unread"), badge: data?.unread },
                  { href: filterHref("all"), label: t("inbox.all") },
                ],
              },
            ]}
          />
        </ShellPanel>
      )}
      {state.status === "loading" && <Skeleton rows={5} height="h-14" />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {data && data.items.length === 0 && <EmptyState>{filter === "unread" ? t("inbox.emptyUnread") : t("inbox.empty")}</EmptyState>}
      {data && data.items.length > 0 && (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-96">
            <ul className="overflow-hidden rounded-card border bg-card">
              {visibleItems.map((n) => {
                const isSelected = selected?.id === n.id;
                return (
                  <li key={n.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => selectItem(n)}
                      aria-current={isSelected ? "true" : undefined}
                      className={`flex w-full min-w-0 items-start gap-3 px-3 py-3 text-left transition-colors duration-120 ease-out hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none ${isSelected ? "bg-accent/60" : ""}`}
                    >
                      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-primary"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${n.read ? "text-muted-foreground" : "font-medium"}`}>
                          {n.read ? null : <span className="sr-only">{t("inbox.unreadMark")}</span>}
                          {n.title}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {tx(`inbox.kind.${n.kind}`, "")}
                          {n.body ? ` · ${n.body}` : ""} · {formatRelative(n.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pager {...pg} total={data.items.length} />
          </div>

          <section aria-label={t("inbox.title")} className="hidden min-w-0 flex-1 rounded-card border bg-card p-5 lg:block">
            {selected ? (
              <NotificationDetail
                n={selected}
                onMarkRead={(item) => void markRead(item)}
                onOpenTarget={(item) => void openTarget(item)}
              />
            ) : (
              <EmptyState compact>{t("inbox.selectPrompt")}</EmptyState>
            )}
          </section>
        </div>
      )}

      <Drawer
        open={!isWide && drawerOpen && Boolean(selected)}
        title={selected?.title ?? t("inbox.title")}
        onClose={() => setDrawerOpen(false)}
      >
        {selected && (
          <NotificationDetail
            n={selected}
            onMarkRead={(item) => void markRead(item)}
            onOpenTarget={(item) => void openTarget(item)}
          />
        )}
      </Drawer>
    </main>
  );
}
