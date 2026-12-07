// 專案的近況與里程碑（OVR-9、OVR-10，ADR 0049）：專案頁頂列的按鈕開啟這個抽屜，所有專案都有（不受分頁隱藏影響）；
// 特殊專案（PRJ-11）鎖定的是基本設定，近況與里程碑照常維護。近況是單向公告，沒有留言。
import { DatePicker } from "@kit/UI";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Drawer, ErrorText, Field, LoadError, PROJECT_STATUS_TONE, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatDate, formatRelative } from "../../lib/format";
import { useApi } from "../../lib/use-api";
import { HealthDot } from "../overview/shared";
import type { Health, ProjectDetail } from "./types";

type ProjectStatusValue = ProjectDetail["status"];

interface Update {
  id: string;
  health: Health;
  summary: string;
  authorId: string | null;
  authorName: string | null;
  createdAt: string;
}
interface Milestone {
  id: string;
  title: string;
  dueDate: string;
  status: "open" | "done";
}

const HEALTHS: Health[] = ["on_track", "at_risk", "off_track"];
const PROJECT_STATUSES: ProjectStatusValue[] = ["planning", "active", "paused", "done"];

/** 與後端 canPostProjectInfo 相同：專案管理者，或專案成員。 */
export const canPostProjectInfo = (p: ProjectDetail) => p.access.canManage || (p.access.isMember && p.access.editableTabs.length > 0);

function ProjectStatusCard({ project, onChanged }: { project: ProjectDetail; onChanged: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function change(status: ProjectStatusValue) {
    if (status === project.status) return;
    setSaving(true);
    setError(null);
    const res = await api("PATCH", `/projects/${project.id}`, { status });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    onChanged();
  }

  return (
    <SectionCard title={t("project.status")}>
      {project.access.canManage ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{t(`project.status.${project.status}`)}</StatusDot>
            <Select
              aria-label={t("project.status")}
              className="min-w-0 flex-1"
              disabled={saving}
              value={project.status}
              onChange={(e) => void change(e.target.value as ProjectStatusValue)}
            >
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`project.status.${s}`)}
                </option>
              ))}
            </Select>
          </div>
          <ErrorText error={error} />
        </div>
      ) : (
        <StatusDot tone={PROJECT_STATUS_TONE[project.status]}>{t(`project.status.${project.status}`)}</StatusDot>
      )}
    </SectionCard>
  );
}

function Updates({ project, canPost, meId, onChanged }: { project: ProjectDetail; canPost: boolean; meId: string; onChanged: () => void }) {
  const { state, reload } = useApi<{ updates: Update[] }>(`/projects/${project.id}/updates`);
  const [health, setHealth] = useState<Health>("on_track");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Update | null>(null);

  async function post() {
    setSaving(true);
    setError(null);
    const res = await api("POST", `/projects/${project.id}/updates`, { health, summary });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    setSummary("");
    await reload();
    onChanged();
  }

  return (
    <SectionCard title={t("projectInfo.updates")}>
      {canPost && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void post();
          }}
        >
          <Field label={t("projectInfo.health")} htmlFor="update-health">
            <Select id="update-health" value={health} onChange={(e) => setHealth(e.target.value as Health)}>
              {HEALTHS.map((h) => (
                <option key={h} value={h}>
                  {t(`project.health.${h}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("projectInfo.summary")} htmlFor="update-summary" hint={t("projectInfo.summaryHint")}>
            <Textarea id="update-summary" value={summary} maxLength={2000} onChange={(e) => setSummary(e.target.value)} />
          </Field>
          <ErrorText error={error} />
          <div>
            <button type="submit" disabled={saving || summary.trim() === ""} className={button.primary}>
              {t("projectInfo.post")}
            </button>
          </div>
        </form>
      )}
      {state.status === "loading" && <Skeleton rows={2} height="h-12" />}
      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
      {state.status === "ready" &&
        (state.data.updates.length === 0 ? (
          <EmptyState compact>{t("projectInfo.noUpdates")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {state.data.updates.map((u) => (
              <li key={u.id} className="flex items-start gap-2 border-b border-border py-2 last:border-b-0">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <HealthDot health={u.health} />
                  <span className="text-sm whitespace-pre-wrap break-words">{u.summary}</span>
                  <span className="text-xs text-muted-foreground">
                    {u.authorName ?? t("activity.someone")}　{formatRelative(u.createdAt)}
                  </span>
                </span>
                {(u.authorId === meId || project.access.canManage) && (
                  <button type="button" className={button.ghost} aria-label={t("projectInfo.removeUpdate")} onClick={() => setRemoving(u)}>
                    <G.remove size={16} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
      <ConfirmDialog
        open={removing !== null}
        message={t("projectInfo.removeUpdateConfirm")}
        confirmLabel={t("projectInfo.remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await api("DELETE", `/projects/${project.id}/updates/${removing.id}`);
          setRemoving(null);
          await reload();
          onChanged();
        }}
      />
    </SectionCard>
  );
}

function Milestones({ project, canPost, onChanged }: { project: ProjectDetail; canPost: boolean; onChanged: () => void }) {
  const { state, reload } = useApi<{ milestones: Milestone[] }>(`/projects/${project.id}/milestones`);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [removing, setRemoving] = useState<Milestone | null>(null);
  const done = async () => {
    await reload();
    onChanged();
  };

  async function add() {
    setError(null);
    const res = await api("POST", `/projects/${project.id}/milestones`, { title, dueDate });
    if (!res.ok) return setError(res.error);
    setTitle("");
    setDueDate("");
    await done();
  }

  return (
    <SectionCard title={t("projectInfo.milestones")}>
      {canPost && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label={t("projectInfo.milestoneTitle")} htmlFor="milestone-title">
            <Input id="milestone-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t("task.dueDate")} htmlFor="milestone-date">
            <DatePicker id="milestone-date" value={dueDate} onChange={setDueDate} />
          </Field>
          <ErrorText error={error} />
          <div>
            <button type="submit" disabled={title.trim() === "" || dueDate === ""} className={button.primary}>
              {t("projectInfo.addMilestone")}
            </button>
          </div>
        </form>
      )}
      {state.status === "loading" && <Skeleton rows={2} height="h-10" />}
      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
      {state.status === "ready" &&
        (state.data.milestones.length === 0 ? (
          <EmptyState compact>{t("projectInfo.noMilestones")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {state.data.milestones.map((m) => (
              <li key={m.id} className="flex min-h-11 items-center gap-2 border-b border-border last:border-b-0">
                <Checkbox
                  checked={m.status === "done"}
                  disabled={!canPost}
                  aria-label={t("projectInfo.markDone", { title: m.title })}
                  onCheckedChange={async (checked) => {
                    await api("PATCH", `/projects/${project.id}/milestones/${m.id}`, { status: checked === true ? "done" : "open" });
                    await done();
                  }}
                />
                <span className={`min-w-0 flex-1 truncate text-sm ${m.status === "done" ? "text-muted-foreground line-through" : ""}`}>{m.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDate(m.dueDate)}</span>
                {canPost && (
                  <button type="button" className={button.ghost} aria-label={t("projectInfo.removeMilestone", { title: m.title })} onClick={() => setRemoving(m)}>
                    <G.remove size={16} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
      <ConfirmDialog
        open={removing !== null}
        message={t("projectInfo.removeMilestoneConfirm", { title: removing?.title ?? "" })}
        confirmLabel={t("projectInfo.remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (removing) await api("DELETE", `/projects/${project.id}/milestones/${removing.id}`);
          setRemoving(null);
          await done();
        }}
      />
    </SectionCard>
  );
}

export function ProjectInfoDrawer({ project, meId, open, onClose, onChanged }: { project: ProjectDetail; meId: string; open: boolean; onClose: () => void; onChanged: () => void }) {
  const canPost = canPostProjectInfo(project);
  return (
    <Drawer open={open} title={t("projectInfo.title")} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <ProjectStatusCard project={project} onChanged={onChanged} />
        <Updates project={project} canPost={canPost} meId={meId} onChanged={onChanged} />
        <Milestones project={project} canPost={canPost} onChanged={onChanged} />
      </div>
    </Drawer>
  );
}
