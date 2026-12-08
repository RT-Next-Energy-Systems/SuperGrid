// 總覽上方的區塊：團隊置頂公告（OVR-11）、待我處理（OVR-12）、知識庫捷徑。
import { Input } from "@/components/ui/input";
import { useId, useState } from "react";
import { AiApprovals } from "../../components/app/AiApprovals";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { ExpandChevron, Reveal } from "../../components/app/Reveal";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Drawer, DrawerFooter, ErrorText, Field, Link } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { formatRelative } from "../../lib/format";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";
import { Panel, ViewAll } from "./shared";
import type { ActionQueue, Alerts, KbShortcut, Notice } from "./types";

// ---------- 團隊置頂公告 ----------

function NoticeForm({ pages, onDone }: { pages: KbShortcut[]; onDone: () => Promise<void> }) {
  const formId = useId();
  const departments = useApi<{ departments: { id: string; name: string }[] }>("/kb/departments");
  const [title, setTitle] = useState("");
  const [pageId, setPageId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    setError(null);
    const res = await api("POST", "/overview/notices", { title, pageId: pageId || null, departmentId: departmentId || null, expiresInDays: days ? Number(days) : null });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    await onDone();
  }
  return (
    <form
      id={formId}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label={t("overview.notice.title")} htmlFor="notice-title" required>
        <Input id="notice-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} required />
      </Field>
      <Field label={t("overview.notice.page")} htmlFor="notice-page" hint={t("overview.notice.pageHint")}>
        <Select id="notice-page" value={pageId} onChange={(e) => setPageId(e.target.value)}>
          <option value="">{t("overview.notice.noPage")}</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title || t("kb.untitled")}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("task.departments")} htmlFor="notice-dept">
        <Select id="notice-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
          <option value="">{t("overview.notice.allDepartments")}</option>
          {(departments.state.status === "ready" ? departments.state.data.departments : []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("overview.notice.expires")} htmlFor="notice-days">
        <Select id="notice-days" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="">{t("overview.notice.never")}</option>
          <option value="7">{t("overview.notice.days", { n: 7 })}</option>
          <option value="30">{t("overview.notice.days", { n: 30 })}</option>
        </Select>
      </Field>
      <ErrorText error={error} />
      <DrawerFooter>
        <button type="submit" form={formId} disabled={saving || title.trim() === ""} className={button.primary}>
          {t("overview.notice.publish")}
        </button>
      </DrawerFooter>
    </form>
  );
}

/** 有公告才顯示；有「管理公告」權限的人另有新增與移除（移除要確認，因為其他人也看得到）。 */
export function Noticeboard({ notices, pages, canManage, reload }: { notices: Notice[]; pages: KbShortcut[]; canManage: boolean; reload: () => Promise<void> }) {
  const { isPhone, touch } = useDevice();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Notice | null>(null);
  const [expanded, setExpanded] = useState(false);
  if (notices.length === 0 && (!canManage || isPhone)) return null;

  const limit = touch ? 2 : notices.length;
  const visible = notices.slice(0, limit);
  const hidden = notices.slice(limit);

  const renderNotice = (n: Notice) => (
    <li key={n.id} className="flex min-h-12 items-center gap-2.5 border-b border-border px-4 py-2 last:border-b-0">
      <G.pin size={14} aria-hidden className="shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {n.pageId ? (
          <Link href={`/kb/${n.pageId}`} className="truncate text-sm font-medium hover:underline">
            {n.title}
          </Link>
        ) : (
          <span className="truncate text-sm font-medium">{n.title}</span>
        )}
        <span className="truncate text-xs text-muted-foreground">
          {n.restricted ? t("overview.notice.restricted") : n.departmentName ?? t("overview.notice.allDepartments")}
          {n.pinnedByName ? `・${n.pinnedByName}` : ""}・{formatRelative(n.createdAt)}
        </span>
      </span>
      {canManage && (
        <button type="button" className={button.ghost} aria-label={t("overview.notice.remove", { title: n.title })} onClick={() => setRemoving(n)}>
          <G.remove size={16} aria-hidden />
        </button>
      )}
    </li>
  );

  return (
    <>
      {notices.length === 0 ? (
        <div className="flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-card border border-dashed border-border bg-card px-4 py-1.5">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <G.pin size={14} aria-hidden className="shrink-0" />
            <span className="truncate">{t("overview.notice.empty")}</span>
          </div>
          <button type="button" className={button.sm.ghost} onClick={() => setAdding(true)}>
            <G.add size={14} aria-hidden />
            {t("overview.notice.add")}
          </button>
        </div>
      ) : isPhone ? (
        // 手機：精簡為單列摘要橫幅，點一下原地展開完整公告清單，避免把統計卡與任務推出首屏。
        <section aria-labelledby="notices" className="flex min-w-0 flex-col overflow-clip rounded-card border bg-card">
          <div className="flex min-h-11 items-center gap-1 pr-1.5">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3.5 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <G.pin size={15} aria-hidden className="shrink-0 text-muted-foreground" />
              <h2 id="notices" className="shrink-0 text-sm font-medium">
                {t("overview.notices")}
              </h2>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">{notices.length}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{notices[0]!.title}</span>
              <ExpandChevron open={expanded} size={14} className="shrink-0 text-muted-foreground" />
            </button>
            {canManage && (
              <button type="button" className={button.sm.ghost} aria-label={t("overview.notice.add")} onClick={() => setAdding(true)}>
                <G.add size={16} aria-hidden />
              </button>
            )}
          </div>
          <Reveal open={expanded}>
            <ul className="border-t border-border">{notices.map(renderNotice)}</ul>
          </Reveal>
        </section>
      ) : (
        <Panel
          id="notices"
          title={t("overview.notices")}
          icon={<G.pin size={16} aria-hidden />}
          count={notices.length}
          action={
            canManage && (
              <button type="button" className={button.sm.ghost} onClick={() => setAdding(true)}>
                <G.add size={14} aria-hidden />
                {t("overview.notice.add")}
              </button>
            )
          }
        >
          <ul>{visible.map(renderNotice)}</ul>
          {hidden.length > 0 && (
            <div className="border-t border-border">
              <Reveal open={expanded}>
                <ul className="border-b border-border">{hidden.map(renderNotice)}</ul>
              </Reveal>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
                className="flex min-h-10 w-full items-center justify-center gap-1.5 px-4 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ExpandChevron open={expanded} size={14} />
                {expanded ? t("overview.showLess") : t("overview.moreItems", { count: hidden.length })}
              </button>
            </div>
          )}
        </Panel>
      )}
      <Drawer open={adding} title={t("overview.notice.add")} onClose={() => setAdding(false)}>
        <NoticeForm
          pages={pages}
          onDone={async () => {
            setAdding(false);
            await reload();
          }}
        />
      </Drawer>
      <ConfirmDialog
        open={removing !== null}
        message={t("overview.notice.removeConfirm", { title: removing?.title ?? "" })}
        confirmLabel={t("overview.notice.removeAction")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const res = await api("DELETE", `/overview/notices/${removing.id}`);
          setRemoving(null);
          if (!res.ok) showToast({ tone: "error", message: t("error.unknown") });
          await reload();
        }}
      />
    </>
  );
}

// ---------- 待我處理 ----------

function ActionRow({ href, external = false, icon, children, meta }: { href: string; external?: boolean; icon: React.ReactNode; children: React.ReactNode; meta?: React.ReactNode }) {
  const cls = "flex min-h-12 items-center gap-3 px-4 py-2 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
  const body = (
    <>
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{children}</span>
      {meta && <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>}
    </>
  );
  return (
    <li className="border-b border-border last:border-b-0">
      {external ? (
        <a href={href} target="_blank" rel="noreferrer" className={cls}>
          {body}
        </a>
      ) : (
        <Link href={href} className={cls}>
          {body}
        </Link>
      )}
    </li>
  );
}

/** 只在有東西要處理時出現。環境警示（伺服器、ERC／DRC）另外載入，慢也不拖累其他項目。 */
export function ActionRequired({ queue, reload }: { queue: ActionQueue; reload: () => Promise<void> }) {
  const { isPhone, touch } = useDevice();
  const [expanded, setExpanded] = useState(false);
  const alerts = useApi<Alerts>("/overview/alerts");
  const a = alerts.state.status === "ready" ? alerts.state.data : null;
  const issues = a?.server?.issues ?? [];
  const reports = a?.reports ?? [];
  const count =
    queue.pendingApprovals.length +
    queue.pendingReviews.length +
    (queue.unreadInbox.count > 0 ? 1 : 0) +
    (queue.calendarSyncFailedCount > 0 ? 1 : 0) +
    queue.ciFailures.length +
    (queue.pendingGithubItems > 0 ? 1 : 0) +
    issues.length +
    reports.length;
  if (count === 0) return null;

  const firstSummary =
    queue.pendingReviews[0]
      ? t("overview.action.review", { repo: queue.pendingReviews[0].repo, number: queue.pendingReviews[0].number, title: queue.pendingReviews[0].title })
      : queue.unreadInbox.count > 0
        ? t("overview.action.inbox", { count: queue.unreadInbox.count })
        : queue.ciFailures[0]
          ? t("overview.action.ci", { repo: queue.ciFailures[0].repo })
          : queue.calendarSyncFailedCount > 0
            ? t("overview.action.calendarSync", { count: queue.calendarSyncFailedCount })
            : queue.pendingGithubItems > 0
              ? t("overview.action.githubPending", { count: queue.pendingGithubItems })
              : issues[0]
                ? t(`overview.alert.${issues[0].kind}`)
                : reports[0]
                  ? t("overview.alert.report", { kind: reports[0].kind.toUpperCase(), repo: reports[0].repo, errors: reports[0].errors })
                  : "";

  const rows: React.ReactNode[] = [
    ...queue.pendingReviews.map((r) => (
      <ActionRow key={`${r.repo}#${r.number}`} href={r.url} external icon={<G.pullRequest size={16} aria-hidden />} meta={r.ci ? t(`overview.ci.${r.ci}`) : r.projectName}>
        {t("overview.action.review", { repo: r.repo, number: r.number, title: r.title })}
      </ActionRow>
    )),
    ...(queue.unreadInbox.count > 0
      ? [
          <ActionRow key="unread-inbox" href="/inbox" icon={<G.inbox size={16} aria-hidden />} meta={queue.unreadInbox.latest[0] ? formatRelative(queue.unreadInbox.latest[0].createdAt) : undefined}>
            {t("overview.action.inbox", { count: queue.unreadInbox.count })}
            {queue.unreadInbox.latest[0] ? `：${queue.unreadInbox.latest[0].title}` : ""}
          </ActionRow>,
        ]
      : []),
    ...queue.ciFailures.map((f) => (
      <ActionRow key={f.repoId} href={f.url} external icon={<G.fail size={16} aria-hidden className="text-danger" />} meta={f.projectName}>
        {t("overview.action.ci", { repo: f.repo })}
      </ActionRow>
    )),
    ...(queue.calendarSyncFailedCount > 0
      ? [
          <ActionRow key="cal-sync" href="/settings/account" icon={<G.syncFailed size={16} aria-hidden />}>
            {t("overview.action.calendarSync", { count: queue.calendarSyncFailedCount })}
          </ActionRow>,
        ]
      : []),
    ...(queue.pendingGithubItems > 0
      ? [
          <ActionRow key="gh-pending" href="/projects" icon={<G.sync size={16} aria-hidden />}>
            {t("overview.action.githubPending", { count: queue.pendingGithubItems })}
          </ActionRow>,
        ]
      : []),
    ...issues.map((i) => (
      <ActionRow key={i.kind} href="/settings/server" icon={<G.warning size={16} aria-hidden className="text-warn" />} meta={i.detail || undefined}>
        {t(`overview.alert.${i.kind}`)}
      </ActionRow>
    )),
    ...reports.map((r) => (
      <ActionRow key={`${r.repoId}:${r.path}`} href={`/projects/${r.projectId}?tab=circuit`} icon={<G.warning size={16} aria-hidden className="text-warn" />} meta={r.projectName}>
        {t("overview.alert.report", { kind: r.kind.toUpperCase(), repo: r.repo, errors: r.errors })}
      </ActionRow>
    )),
  ];

  // 手機且沒有立即需要核准按鈕的 AI 項目時，收斂成一列高辨識警示橫幅，點按原地展開所有項目。
  if (isPhone && queue.pendingApprovals.length === 0) {
    return (
      <section aria-labelledby="actions" className="flex min-w-0 flex-col overflow-clip rounded-card border border-warn/40 bg-card">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2 bg-warn-soft/40 px-3.5 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <G.warning size={15} aria-hidden className="shrink-0 text-warn" />
          <h2 id="actions" className="shrink-0 text-sm font-medium">
            {t("overview.actions")}
          </h2>
          <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium tabular-nums text-warn">{count}</span>
          {firstSummary && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{firstSummary}</span>}
          <ExpandChevron open={expanded} size={14} className="shrink-0 text-muted-foreground" />
        </button>
        <Reveal open={expanded}>
          <ul className="border-t border-warn/30">{rows}</ul>
        </Reveal>
      </section>
    );
  }

  const limit = touch ? 2 : rows.length;
  const visible = rows.slice(0, limit);
  const hidden = rows.slice(limit);

  return (
    <Panel id="actions" title={t("overview.actions")} icon={<G.warning size={16} aria-hidden />} count={count} tone="warn">
      {queue.pendingApprovals.length > 0 && (
        <div className="border-b p-4">
          <AiApprovals approvals={queue.pendingApprovals} onChange={reload} framed={false} />
        </div>
      )}
      {visible.length > 0 && <ul>{visible}</ul>}
      {hidden.length > 0 && (
        <div className="border-t border-border">
          <Reveal open={expanded}>
            <ul className="border-b border-border">{hidden}</ul>
          </Reveal>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="flex min-h-10 w-full items-center justify-center gap-1.5 px-4 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ExpandChevron open={expanded} size={14} />
            {expanded ? t("overview.showLess") : t("overview.moreItems", { count: hidden.length })}
          </button>
        </div>
      )}
    </Panel>
  );
}

// ---------- 知識庫捷徑 ----------

function ShortcutList({ title, items, empty, hideTitle = false }: { title: string; items: KbShortcut[]; empty: string; hideTitle?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      {!hideTitle && <h3 className="px-4 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">{title}</h3>}
      {items.length === 0 ? (
        <div className="px-4">
          <EmptyState compact>{empty}</EmptyState>
        </div>
      ) : (
        <ul>
          {items.map((p) => (
            <li key={p.id} className="border-b border-border last:border-b-0">
              <Link href={`/kb/${p.id}`} className="flex min-h-11 items-center gap-2.5 px-4 py-1.5 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">{p.icon ? p.icon : p.kind === "database" ? <G.database size={16} aria-hidden /> : <G.page size={16} aria-hidden />}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{p.title || t("kb.untitled")}</span>
                {p.projectName && <span className="hidden shrink-0 truncate text-xs text-muted-foreground @lg:inline">{p.projectName}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function KbShortcutsCard({ favorites, recent }: { favorites: KbShortcut[]; recent: KbShortcut[] }) {
  const { isPhone } = useDevice();
  const [kbTab, setKbTab] = useState<"favorites" | "recent">(() => (favorites.length > 0 ? "favorites" : "recent"));

  return (
    <Panel id="kb" title={t("nav.kb")} icon={<G.kb size={16} aria-hidden />} action={<ViewAll href="/kb" />}>
      {isPhone ? (
        <>
          <div className="border-b px-3.5 py-2">
            <Segmented
              label={t("nav.kb")}
              value={kbTab}
              onChange={setKbTab}
              options={[
                { value: "favorites", label: t("overview.kb.favorites") },
                { value: "recent", label: t("overview.kb.recent") },
              ]}
            />
          </div>
          {kbTab === "favorites" ? (
            <ShortcutList hideTitle title={t("overview.kb.favorites")} items={favorites} empty={t("overview.kb.noFavorites")} />
          ) : (
            <ShortcutList hideTitle title={t("overview.kb.recent")} items={recent} empty={t("overview.kb.noRecent")} />
          )}
        </>
      ) : (
        <div className="grid gap-x-4 pb-1 @xl:grid-cols-2 @xl:divide-x @xl:divide-border">
          <ShortcutList title={t("overview.kb.favorites")} items={favorites} empty={t("overview.kb.noFavorites")} />
          <ShortcutList title={t("overview.kb.recent")} items={recent} empty={t("overview.kb.noRecent")} />
        </div>
      )}
    </Panel>
  );
}
