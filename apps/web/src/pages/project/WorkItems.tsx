// 工作項列表與編輯（TSK-1 至 TSK-4、CAL-4）。通用分頁為原生任務，電路與程式分頁為 GitHub Issue。
import { CalendarCheck, CalendarClock, CalendarX, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button, input, select, textarea } from "../../components/app/styles";
import { Badge, Drawer, ErrorText, Field, LoadError, Skeleton } from "../../components/app/ui";
import { t, tx } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { navigate, useSearch } from "../../lib/router";
import { useApi, useInterval } from "../../lib/use-api";
import { DueBadge } from "../OverviewPage";
import type { ProjectDetail, Repo, WorkItem } from "./types";

type ListTab = "general" | "circuit" | "code";

interface SyncState {
  subjectType: string;
  subjectId: string;
  status: "synced" | "pending" | "failed";
  lastError: string | null;
}

const PRIORITY_TONE = { low: "idle", medium: "idle", high: "warn", urgent: "danger" } as const;

function CalendarStatus({ sync, projectId, itemId, onRetried }: { sync: SyncState | undefined; projectId: string; itemId: string; onRetried: () => void }) {
  if (!sync) return null;
  if (sync.status === "synced")
    return <CalendarCheck size={16} strokeWidth={1.5} className="text-ok" aria-label={t("task.calendar.synced")} />;
  if (sync.status === "pending")
    return <CalendarClock size={16} strokeWidth={1.5} className="text-secondary" aria-label={t("task.calendar.pending")} />;
  return (
    <span className="inline-flex items-center gap-1 text-small text-danger" title={sync.lastError ?? undefined}>
      <CalendarX size={16} strokeWidth={1.5} aria-hidden />
      {t("task.calendar.failed")}
      <button
        type="button"
        className="rounded-control px-1 underline focus-visible:shadow-focus focus-visible:outline-none"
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

export function WorkItemsPanel({ project, tab, repos }: { project: ProjectDetail; tab: ListTab; repos: Repo[] }) {
  const search = useSearch();
  const [state, setStateFilter] = useState<"open" | "completed" | "all">("open");
  const [mine, setMine] = useState(false);
  const repoFilter = search.get("repo") ?? "";
  const query = new URLSearchParams({ tab, state });
  if (mine) query.set("assignee", "me");
  if (repoFilter) query.set("repoId", repoFilter);
  const { state: list, reload } = useApi<{ items: WorkItem[] }>(`/projects/${project.id}/work-items?${query}`);
  const { state: sync, reload: reloadSync } = useApi<{ connected: boolean; items: SyncState[] }>(`/projects/${project.id}/calendar-sync`);
  const editable = project.access.editableTabs.includes(tab);
  const openId = search.get("item");
  const [creating, setCreating] = useState(false);

  const items = list.status === "ready" ? list.data.items : [];
  // 等待 GitHub 建立 Issue 或同步日曆時，定期重新整理。
  const waiting = items.some((i) => i.pending) || (sync.status === "ready" && sync.data.items.some((s) => s.status === "pending"));
  useInterval(() => {
    void reload();
    void reloadSync();
  }, waiting ? 4000 : null);

  const syncById = useMemo(() => new Map(sync.status === "ready" ? sync.data.items.map((s) => [s.subjectId, s]) : []), [sync]);
  const open = items.find((i) => i.id === openId);

  function setOpen(id: string | null) {
    const next = new URLSearchParams(window.location.search);
    if (id) next.set("item", id);
    else next.delete("item");
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  const newLabel = tab === "general" ? t("task.new") : t("task.newIssue");

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t("task.status")} className={select} value={state} onChange={(e) => setStateFilter(e.target.value as typeof state)}>
          <option value="open">{t("task.filter.open")}</option>
          <option value="completed">{t("task.filter.completed")}</option>
          <option value="all">{t("task.filter.all")}</option>
        </select>
        <label className="flex h-8 items-center gap-2 text-base text-secondary">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          {t("task.filter.mine")}
        </label>
        <span className="flex-1" />
        {editable ? (
          <button type="button" className={button.primary} onClick={() => setCreating(true)}>
            {newLabel}
          </button>
        ) : (
          <span className="text-small text-secondary">{t("task.readOnly", { tab: t(`tab.${tab}`) })}</span>
        )}
      </div>

      {list.status === "loading" && <Skeleton rows={6} />}
      {list.status === "error" && <LoadError error={list.error} />}
      {list.status === "ready" && items.length > 0 && (
        <ul className="rounded-card border border-border bg-surface">
          {items.map((item) => (
            <li key={item.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => setOpen(item.id)}
                className="flex min-h-12 w-full items-center gap-3 px-4 py-1.5 text-left transition-colors duration-120 ease-out hover:bg-subtle focus-visible:shadow-focus focus-visible:outline-none"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate text-base ${item.isCompleted ? "text-secondary line-through" : ""}`}>{item.title}</span>
                  <span className="flex items-center gap-2 truncate text-small text-secondary">
                    {item.repo && (
                      <span className="font-mono">
                        {item.repo.displayName}
                        {item.number ? `#${item.number}` : ""}
                      </span>
                    )}
                    {item.pending && <span>{t("task.pending")}</span>}
                    <span>{tx(`task.status.${item.status}`, item.status)}</span>
                    {item.labels.slice(0, 2).map((l) => (
                      <span key={l.name}>{l.name}</span>
                    ))}
                  </span>
                </div>
                {item.priority && item.priority !== "low" && (
                  <Badge tone={PRIORITY_TONE[item.priority]}>{t(`task.priority.${item.priority}`)}</Badge>
                )}
                <CalendarStatus sync={syncById.get(item.id)} projectId={project.id} itemId={item.id} onRetried={reloadSync} />
                <span className="flex -space-x-1">
                  {item.assignees.slice(0, 3).map((a) => (
                    <Avatar key={a.userId ?? a.githubLogin} name={a.name ?? "?"} src={a.avatarUrl} />
                  ))}
                </span>
                <span className="w-16 text-right">
                  <DueBadge date={item.dueDate} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Drawer open={creating} title={newLabel} onClose={() => setCreating(false)}>
        <WorkItemForm
          project={project}
          tab={tab}
          repos={repos}
          editable={editable}
          onDone={async () => {
            setCreating(false);
            await reload();
            await reloadSync();
          }}
        />
      </Drawer>
      <Drawer open={Boolean(open)} title={open?.title ?? ""} onClose={() => setOpen(null)}>
        {open && (
          <WorkItemForm
            key={open.id}
            project={project}
            tab={tab}
            repos={repos}
            item={open}
            editable={editable}
            onDone={async (close) => {
              if (close) setOpen(null);
              await reload();
              await reloadSync();
            }}
          />
        )}
      </Drawer>
    </section>
  );
}

function WorkItemForm({
  project,
  tab,
  repos,
  item,
  editable,
  onDone,
}: {
  project: ProjectDetail;
  tab: ListTab;
  repos: Repo[];
  item?: WorkItem;
  editable: boolean;
  onDone: (close: boolean) => Promise<void>;
}) {
  const isNative = tab === "general";
  const statuses = isNative ? (["todo", "in_progress", "done"] as const) : (["open", "closed"] as const);
  const [title, setTitle] = useState(item?.title ?? "");
  const [body, setBody] = useState(item?.body ?? "");
  const [status, setStatus] = useState<string>(item?.status ?? statuses[0]);
  const [priority, setPriority] = useState<string>(item?.priority ?? "");
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  const [assignees, setAssignees] = useState<string[]>(item?.assignees.map((a) => a.userId).filter((v): v is string => Boolean(v)) ?? []);
  const [labels, setLabels] = useState(item?.labels.map((l) => l.name).join(", ") ?? "");
  const [repoId, setRepoId] = useState(item?.repo?.id ?? (repos.length === 1 ? repos[0]!.id : ""));
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => setNotice(null), [title, body, status]);

  async function save() {
    setSaving(true);
    setError(null);
    const labelList = labels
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
      if (labelList.map((l) => l.name).join() !== item.labels.map((l) => l.name).join()) changes.labels = labelList;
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

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {item?.url && (
        <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-base text-accent-ink hover:underline">
          <ExternalLink size={16} strokeWidth={1.5} aria-hidden />
          {t("task.openOnGithub")}
        </a>
      )}
      {!isNative && !item && repos.length > 1 && (
        <Field label={t("task.repo")} htmlFor="wi-repo">
          <select id="wi-repo" className={select} value={repoId} onChange={(e) => setRepoId(e.target.value)} required>
            <option value="" />
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={t("task.title")} htmlFor="wi-title">
        <input id="wi-title" className={input} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={256} disabled={disabled} />
      </Field>
      <Field label={t("task.body")} htmlFor="wi-body">
        <textarea id="wi-body" className={`${textarea} min-h-32`} value={body} onChange={(e) => setBody(e.target.value)} disabled={disabled} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {(isNative || item) && (
          <Field label={t("task.status")} htmlFor="wi-status">
            <select id="wi-status" className={select} value={status} onChange={(e) => setStatus(e.target.value)} disabled={disabled}>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {t(`task.status.${s}`)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t("task.priority")} htmlFor="wi-priority">
          <select id="wi-priority" className={select} value={priority} onChange={(e) => setPriority(e.target.value)} disabled={disabled}>
            <option value="">{t("task.priority.none")}</option>
            {(["low", "medium", "high", "urgent"] as const).map((p) => (
              <option key={p} value={p}>
                {t(`task.priority.${p}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("task.dueDate")} htmlFor="wi-due">
          <input id="wi-due" type="date" className={input} value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={disabled} />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-1" disabled={disabled}>
        <legend className="mb-1 text-small text-secondary">{t("task.assignees")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {project.members.map((m) => (
            <label key={m.id} className="flex h-8 items-center gap-2 text-base">
              <input
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={assignees.includes(m.id)}
                onChange={(e) => setAssignees((prev) => (e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)))}
              />
              <Avatar name={m.name} src={m.avatarUrl} />
              {m.name}
            </label>
          ))}
        </div>
        {item?.assignees
          .filter((a) => !a.userId || !memberIds.has(a.userId))
          .map((a) => (
            <span key={a.githubLogin ?? a.userId} className="font-mono text-small text-secondary">
              @{a.githubLogin}
            </span>
          ))}
      </fieldset>
      <Field label={t("task.labels")} htmlFor="wi-labels" hint={t("task.labelsHint")}>
        <input id="wi-labels" className={input} value={labels} onChange={(e) => setLabels(e.target.value)} disabled={disabled} />
      </Field>
      <ErrorText error={error} />
      {notice && <p className="text-small text-secondary">{notice}</p>}
      {editable && (
        <div className="flex items-center gap-2">
          <button type="submit" className={button.primary} disabled={saving}>
            {item ? t("task.save") : t("task.create")}
          </button>
          {item?.pending && (
            <span className="inline-flex items-center gap-1 text-small text-secondary">
              <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
              {t("task.pending")}
            </span>
          )}
          {item && item.source === "native" && (
            <button type="button" className={`${button.danger} ml-auto`} onClick={() => setConfirmDelete(true)}>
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
