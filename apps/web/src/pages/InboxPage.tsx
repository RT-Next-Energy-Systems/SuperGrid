// 收件匣（NTF-7）：單欄的通知清單，「未讀／全部」切換與「全部標記已讀」。點通知跳到目標並標為已讀。
// 每 30 秒與視窗取得焦點時更新（輪詢，ADR 0034）。
import { useEffect } from "react";
import { G } from "../components/app/glyphs";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { Segmented } from "../components/app/Segmented";
import { EmptyState } from "../components/app/StateView";
import { button } from "../components/app/styles";
import { Pager, usePage } from "../components/app/Pager";
import { LoadError, Skeleton } from "../components/app/ui";
import { t, tx } from "../i18n";
import { api } from "../lib/api";
import { formatRelative } from "../lib/format";
import { refreshUnread, setUnread } from "../lib/inbox";
import { navigate, useSearch } from "../lib/router";
import { useApi, useInterval } from "../lib/use-api";

interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
  read: boolean;
  createdAt: string;
}

export function InboxPage() {
  const search = useSearch();
  const filter = search.get("filter") === "all" ? "all" : "unread";
  const { state, reload } = useApi<{ unread: number; items: Notification[] }>(`/me/notifications?filter=${filter}`);
  const data = state.status === "ready" ? state.data : null;
  const pg = usePage(data?.items.length ?? 0);

  useEffect(() => {
    if (data) setUnread(data.unread);
  }, [data]);
  useInterval(() => void reload(), 30_000);
  useEffect(() => {
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);

  function setFilter(next: "unread" | "all") {
    navigate(next === "unread" ? "/inbox" : "/inbox?filter=all", { replace: true }); // 換篩選就回到第一頁
  }

  async function open(n: Notification) {
    if (!n.read) {
      await api("POST", `/me/notifications/${n.id}/read`);
      void refreshUnread();
    }
    navigate(n.href);
  }

  async function markAll() {
    await api("POST", "/me/notifications/read-all");
    await reload();
    void refreshUnread();
  }

  return (
    <main className="mx-auto flex w-full max-w-narrow flex-col gap-3 px-4 pb-6">
      <PageBar>
        <PageTitle>{t("inbox.title")}</PageTitle>
        <Segmented
          label={t("inbox.filter")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "unread", label: t("inbox.unread") },
            { value: "all", label: t("inbox.all") },
          ]}
        />
        <button type="button" aria-label={t("inbox.markAll")} className={`${button.sm.secondary} ml-auto shrink-0`} disabled={!data || data.unread === 0} onClick={() => void markAll()}>
          <G.markAllRead size={16} aria-hidden />
          <span className="max-md:sr-only">{t("inbox.markAll")}</span>
        </button>
      </PageBar>
      {state.status === "loading" && <Skeleton rows={5} height="h-14" />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {data && data.items.length === 0 && <EmptyState>{filter === "unread" ? t("inbox.emptyUnread") : t("inbox.empty")}</EmptyState>}
      {data && data.items.length > 0 && (
        <ul className="overflow-hidden rounded-md border bg-card">
          {data.items.slice(pg.from, pg.to).map((n) => (
            <li key={n.id} className="border-b last:border-b-0">
              <button
                type="button"
                onClick={() => void open(n)}
                className="flex w-full min-w-0 items-start gap-3 px-3 py-3 text-left hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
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
          ))}
        </ul>
      )}
      {data && <Pager {...pg} total={data.items.length} />}
    </main>
  );
}
