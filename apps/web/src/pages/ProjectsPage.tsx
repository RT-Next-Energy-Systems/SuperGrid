// 專案列表（PRJ-5、PRJ-6）：篩選列 + 卡片格。不開啟專案即可比較各分類進度與截止倒數。
import { DatePicker } from "@kit/UI";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../components/app/glyphs";
import { Select } from "../components/app/Select";
import { useEffect, useId, useState } from "react";
import { Avatar } from "../components/app/Avatar";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { PageBarFilters } from "../components/app/PageBarFilters";
import { Segmented } from "../components/app/Segmented";
import { EmptyState } from "../components/app/StateView";
import { button } from "../components/app/styles";
import { Badge, Drawer, DrawerFooter, ErrorText, Field, Link, LoadError, PROJECT_STATUS_TONE, Progress, Skeleton, StatusDot } from "../components/app/ui";
import { t, tx } from "../i18n";
import { type ApiError, api } from "../lib/api";
import type { Me } from "../lib/auth-client";
import { useDevice } from "../lib/device";
import { daysUntil } from "../lib/format";
import { Pager, usePage } from "../components/app/Pager";
import { navigate, useSearch } from "../lib/router";
import { useApi } from "../lib/use-api";
import type { ProjectSummary } from "./project/types";

const STATUSES = ["planning", "active", "paused", "done"] as const;
const GROUPS = ["circuit", "code", "mechanical"] as const;

function Countdown({ date, compact = false }: { date: string | null; compact?: boolean }) {
  const days = daysUntil(date);
  if (days === null) return compact ? null : <span className="text-xs text-muted-foreground">{t("project.noDueDate")}</span>;
  if (days < 0) return <span className="text-xs font-medium text-danger">{t("project.overdue", { days: -days })}</span>;
  if (days === 0) return <span className="text-xs font-medium text-warn">{t("project.dueToday")}</span>;
  return <span className="text-xs text-muted-foreground tabular-nums">{t("project.daysLeft", { days })}</span>;
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const { isPhone } = useDevice();
  const overdue = (daysUntil(project.dueDate) ?? 1) < 0 && project.status !== "done";
  return (
    <Link
      href={`/projects/${project.id}`}
      className="flex flex-col gap-3 rounded-card border border-border bg-card p-4 transition-colors duration-120 ease-out hover:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 truncate text-base font-medium">{project.name}</h2>
        {project.visibility === "private" && <G.lock size={16} strokeWidth={1.5} aria-label={t("project.private")} className="mt-1 shrink-0 text-muted-foreground" />}
      </div>
      {/* 沒有任何工作項的分類不顯示 0/0（design.md 2.1：數字沒有資訊就不放）。 */}
      <div className="flex flex-col gap-2 empty:hidden">
        {(["general", "circuit", "code"] as const).map((tab) =>
          (project.progress[tab]?.total ?? 0) > 0 ? (
            <Progress key={tab} label={t(`tab.${tab}`)} done={project.progress[tab]!.done} total={project.progress[tab]!.total} overdue={overdue} />
          ) : null,
        )}
      </div>
      <div className="flex items-center gap-2">
        {project.owner && <Avatar name={project.owner.name} src={project.owner.avatarUrl} />}
        <StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{tx(`project.status.${project.status}`, project.status)}</StatusDot>
        <span className="ml-auto empty:hidden">
          <Countdown date={project.dueDate} compact={isPhone} />
        </span>
      </div>
    </Link>
  );
}

/** 精簡列表（PRJ-5）：一專案一列，桌機單行、手機自動換行；資訊與卡片相同。 */
function ProjectRow({ project }: { project: ProjectSummary }) {
  const { isPhone } = useDevice();
  const overdue = (daysUntil(project.dueDate) ?? 1) < 0 && project.status !== "done";
  const parts = (["general", "circuit", "code"] as const).filter((tab) => (project.progress[tab]?.total ?? 0) > 0);
  return (
    <Link
      href={`/projects/${project.id}`}
      className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2 transition-colors duration-120 ease-out last:border-b-0 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-14"
    >
      <span className="flex min-w-0 basis-full items-center gap-2 @2xl:basis-56 @2xl:flex-1">
        <span className="min-w-0 truncate text-sm font-medium">{project.name}</span>
        {project.visibility === "private" && <G.lock size={16} strokeWidth={1.5} aria-label={t("project.private")} className="shrink-0 text-muted-foreground" />}
        {project.kind !== "standard" && <Badge>{t(`project.kind.${project.kind}`)}</Badge>}
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 @2xl:flex-none">
        {parts.map((tab) => {
          const pr = project.progress[tab]!;
          const pct = Math.round((pr.done / pr.total) * 100);
          return (
            <span key={tab} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{t(`tab.${tab}`)}</span>
              <span role="progressbar" aria-label={t(`tab.${tab}`)} aria-valuemin={0} aria-valuemax={pr.total} aria-valuenow={pr.done} className="h-1.5 w-12 overflow-hidden rounded-full bg-border">
                <span className={`block h-full rounded-full ${overdue ? "bg-danger" : "bg-primary"}`} style={{ width: `${pct}%` }} />
              </span>
              <span className="tabular-nums">{pr.done}/{pr.total}</span>
            </span>
          );
        })}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-3">
        {!isPhone && project.owner && <Avatar name={project.owner.name} src={project.owner.avatarUrl} />}
        <StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{tx(`project.status.${project.status}`, project.status)}</StatusDot>
        <span className="text-right empty:hidden sm:min-w-20 sm:empty:block">
          <Countdown date={project.dueDate} compact={isPhone} />
        </span>
      </span>
    </Link>
  );
}

export function NewProjectForm({ onCreated, onDirtyChange }: { onCreated: (id: string) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const formId = useId();
  const [form, setForm] = useState({ name: "", description: "", startDate: "", dueDate: "", visibility: "internal", status: "planning" });
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = Boolean(form.name || form.description);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <form
      id={formId}
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        const res = await api<{ id: string }>("POST", "/projects", {
          ...form,
          startDate: form.startDate || null,
          dueDate: form.dueDate || null,
        });
        setSaving(false);
        if (!res.ok) return setError(res.error);
        onCreated(res.data.id);
      }}
    >
      <Field label={t("project.name")} htmlFor="np-name" required>
        <Input id="np-name" value={form.name} onChange={set("name")} required maxLength={100} />
      </Field>
      <Field label={t("project.description")} htmlFor="np-desc">
        <Textarea id="np-desc" value={form.description} onChange={set("description")} maxLength={5000} />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={t("project.startDate")} htmlFor="np-start">
          <DatePicker id="np-start" value={form.startDate} onChange={(v) => setForm((f) => ({ ...f, startDate: v }))} />
        </Field>
        <Field label={t("project.dueDate")} htmlFor="np-due">
          <DatePicker id="np-due" value={form.dueDate} onChange={(v) => setForm((f) => ({ ...f, dueDate: v }))} />
        </Field>
        <Field label={t("project.status")} htmlFor="np-status">
          <Select id="np-status" value={form.status} onChange={set("status")}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`project.status.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("project.visibility")} htmlFor="np-vis">
          <Select id="np-vis" value={form.visibility} onChange={set("visibility")}>
            <option value="internal">{t("project.visibility.internal")}</option>
            <option value="private">{t("project.visibility.private")}</option>
          </Select>
        </Field>
      </div>
      <ErrorText error={error} />
      <DrawerFooter>
        <button type="submit" form={formId} className={button.primary} disabled={saving}>
          {t("project.create")}
        </button>
      </DrawerFooter>
    </form>
  );
}

export function ProjectsPage({ me }: { me: Me }) {
  const search = useSearch();
  const status = search.get("status") ?? "";
  const group = search.get("group") ?? "";
  const archived = search.get("archived") === "true";
  // 排列方式放網址（參數叫 layout，不是 view）。
  const layout = search.get("layout") === "list" ? "list" : "grid";
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (group) query.set("group", group);
  if (archived) query.set("archived", "true");
  const { state, reload } = useApi<{ projects: ProjectSummary[] }>(`/projects?${query}`);
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canCreate = me.permissions.includes("project.create");
  const pg = usePage(state.status === "ready" ? state.data.projects.length : 0);
  const hasFilters = Boolean(status || group || archived);

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page"); // 改篩選就回到第一頁
    navigate(`/projects${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  function clearFilters() {
    const next = new URLSearchParams(window.location.search);
    for (const k of ["status", "group", "archived", "page"]) next.delete(k);
    navigate(`/projects${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  return (
    <main className="@container mx-auto flex w-full max-w-page flex-col gap-4 px-4 pb-6">
      <PageBar>
        <PageTitle>
          <Link href="/projects" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("project.list")}
          </Link>
        </PageTitle>
        <PageBarFilters activeCount={(status ? 1 : 0) + (group ? 1 : 0) + (archived ? 1 : 0)}>
        <Select aria-label={t("project.status")} size="sm" value={status} onChange={(e) => setFilter("status", e.target.value)}>
          <option value="">{t("project.filter.allStatuses")}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`project.status.${s}`)}
            </option>
          ))}
        </Select>
        <Select aria-label={t("tab.general")} size="sm" value={group} onChange={(e) => setFilter("group", e.target.value)}>
          <option value="">{t("project.filter.allGroups")}</option>
          {GROUPS.map((g) => (
            <option key={g} value={g}>
              {t(`tab.${g}`)}
            </option>
          ))}
        </Select>
        <Segmented
          label={t("project.layout")}
          value={layout}
          onChange={(v) => setFilter("layout", v === "list" ? "list" : "")}
          options={[
            { value: "grid", label: t("project.layout.grid") },
            { value: "list", label: t("project.layout.list") },
          ]}
        />
        <label className="flex min-h-8 items-center gap-2 text-sm text-muted-foreground">
          <Checkbox className="size-4" checked={archived} onCheckedChange={(checked) => setFilter("archived", (checked === true) ? "true" : "")} />
          {t("project.filter.archived")}
        </label>
        </PageBarFilters>
        {canCreate && !(state.status === "ready" && state.data.projects.length === 0 && !hasFilters) && (
          <button type="button" aria-label={t("project.new")} className={`${button.sm.primary} ml-auto shrink-0`} onClick={() => setCreating(true)}>
            <G.add size={16} aria-hidden />
            <span className="phone-sr-only">{t("project.new")}</span>
          </button>
        )}
      </PageBar>

      {state.status === "loading" && <Skeleton rows={6} height="h-36" />}
      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
      {state.status === "ready" &&
        (state.data.projects.length === 0 ? (
          <EmptyState
            action={
              hasFilters ? (
                <button type="button" className={button.secondary} onClick={clearFilters}>
                  {t("overview.clearFilter")}
                </button>
              ) : canCreate ? (
                <button type="button" className={button.primary} onClick={() => setCreating(true)}>
                  {t("project.new")}
                </button>
              ) : undefined
            }
          >
            {hasFilters ? t("kb.noMatch") : t("overview.noProjects")}
          </EmptyState>
        ) : layout === "list" ? (
          <div className="overflow-hidden rounded-card border border-border bg-card">
            {state.data.projects.slice(pg.from, pg.to).map((p) => (
              <ProjectRow key={p.id} project={p} />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))]">
            {state.data.projects.slice(pg.from, pg.to).map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        ))}
      {state.status === "ready" && <Pager {...pg} total={state.data.projects.length} />}

      <Drawer
        open={creating}
        title={t("project.new")}
        dirty={dirty}
        onClose={() => {
          setDirty(false);
          setCreating(false);
        }}
      >
        <NewProjectForm
          onDirtyChange={setDirty}
          onCreated={(id) => {
            setDirty(false);
            setCreating(false);
            navigate(`/projects/${id}`);
          }}
        />
      </Drawer>
    </main>
  );
}
