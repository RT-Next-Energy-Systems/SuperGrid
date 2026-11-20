// 專案列表（PRJ-5、PRJ-6）：篩選列 + 卡片格。不開啟專案即可比較各分類進度與截止倒數。
import { G } from "../components/app/glyphs";
import { Select } from "../components/app/Select";
import { useEffect, useState } from "react";
import { Avatar } from "../components/app/Avatar";
import { PageBar, PageTitle } from "../components/app/PageBar";
import { button, input, textarea } from "../components/app/styles";
import { Drawer, ErrorText, Field, Link, LoadError, PROJECT_STATUS_TONE, Progress, StatusDot } from "../components/app/ui";
import { t, tx } from "../i18n";
import { type ApiError, api } from "../lib/api";
import type { Me } from "../lib/auth-client";
import { daysUntil } from "../lib/format";
import { navigate, useSearch } from "../lib/router";
import { useApi } from "../lib/use-api";
import type { ProjectSummary } from "./project/types";

const STATUSES = ["planning", "active", "paused", "done"] as const;
const GROUPS = ["circuit", "code", "mechanical"] as const;

function Countdown({ date }: { date: string | null }) {
  const days = daysUntil(date);
  if (days === null) return <span className="text-xs text-muted-foreground">{t("project.noDueDate")}</span>;
  if (days < 0) return <span className="text-xs font-medium text-danger">{t("project.overdue", { days: -days })}</span>;
  if (days === 0) return <span className="text-xs font-medium text-warn">{t("project.dueToday")}</span>;
  return <span className="text-xs text-muted-foreground tabular-nums">{t("project.daysLeft", { days })}</span>;
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const overdue = (daysUntil(project.dueDate) ?? 1) < 0 && project.status !== "done";
  return (
    <Link
      href={`/projects/${project.id}`}
      className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 transition-colors duration-120 ease-out hover:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 truncate text-base font-medium">{project.name}</h2>
        {project.visibility === "private" && <G.lock size={16} strokeWidth={1.5} aria-label={t("project.private")} className="mt-1 shrink-0 text-muted-foreground" />}
      </div>
      {/* 沒有任何工作項的分類不顯示 0/0（design.md 2.1：數字沒有資訊就不放）。 */}
      <div className="flex flex-col gap-2">
        {(["general", "circuit", "code"] as const).map((tab) =>
          (project.progress[tab]?.total ?? 0) > 0 ? (
            <Progress key={tab} label={t(`tab.${tab}`)} done={project.progress[tab]!.done} total={project.progress[tab]!.total} overdue={overdue} />
          ) : null,
        )}
      </div>
      <div className="flex items-center gap-2">
        {project.owner && <Avatar name={project.owner.name} src={project.owner.avatarUrl} />}
        <StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{tx(`project.status.${project.status}`, project.status)}</StatusDot>
        <span className="ml-auto">
          <Countdown date={project.dueDate} />
        </span>
      </div>
    </Link>
  );
}

export function NewProjectForm({ onCreated, onDirtyChange }: { onCreated: (id: string) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const [form, setForm] = useState({ name: "", description: "", startDate: "", dueDate: "", visibility: "internal", status: "planning" });
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = Boolean(form.name || form.description);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <form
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
        <input id="np-name" className={input} value={form.name} onChange={set("name")} required maxLength={100} />
      </Field>
      <Field label={t("project.description")} htmlFor="np-desc">
        <textarea id="np-desc" className={textarea} value={form.description} onChange={set("description")} maxLength={5000} />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={t("project.startDate")} htmlFor="np-start">
          <input id="np-start" type="date" className={input} value={form.startDate} onChange={set("startDate")} />
        </Field>
        <Field label={t("project.dueDate")} htmlFor="np-due">
          <input id="np-due" type="date" className={input} value={form.dueDate} onChange={set("dueDate")} />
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
      <div>
        <button type="submit" className={button.primary} disabled={saving}>
          {t("project.create")}
        </button>
      </div>
    </form>
  );
}

export function ProjectsPage({ me }: { me: Me }) {
  const search = useSearch();
  const status = search.get("status") ?? "";
  const group = search.get("group") ?? "";
  const archived = search.get("archived") === "true";
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (group) query.set("group", group);
  if (archived) query.set("archived", "true");
  const { state } = useApi<{ projects: ProjectSummary[] }>(`/projects?${query}`);
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canCreate = me.permissions.includes("project.create");

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    navigate(`/projects${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 pb-6">
      <PageBar>
        <PageTitle>{t("project.list")}</PageTitle>
        {canCreate && (
          // 手機：按鈕緊接標題、靠右，篩選另起一行；平板、電腦：回到最右邊（order-last）。
          <button type="button" aria-label={t("project.new")} className={`${button.sm.primary} ml-auto md:order-last`} onClick={() => setCreating(true)}>
            <G.add size={16} aria-hidden />
            <span className="max-md:sr-only">{t("project.new")}</span>
          </button>
        )}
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
        <label className="flex h-8 items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" className="size-4 accent-primary" checked={archived} onChange={(e) => setFilter("archived", e.target.checked ? "true" : "")} />
          {t("project.filter.archived")}
        </label>
      </PageBar>

      {state.status === "loading" && (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} aria-hidden className="h-44 rounded-md bg-muted" />
          ))}
        </div>
      )}
      {state.status === "error" && <LoadError error={state.error} />}
      {state.status === "ready" &&
        (state.data.projects.length === 0 ? (
          canCreate && !status && !group && !archived ? (
            <div>
              <button type="button" className={button.primary} onClick={() => setCreating(true)}>
                {t("project.new")}
              </button>
            </div>
          ) : null
        ) : (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
            {state.data.projects.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        ))}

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
