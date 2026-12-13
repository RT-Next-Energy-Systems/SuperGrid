// 工作項 / Issue 範本管理抽屜（#17）：新增、編輯、刪除範本，並支援從目前表單內容「存為範本」。
import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { MarkdownField } from "../../components/app/MarkdownField";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Drawer, DrawerFooter, ErrorText, Field } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import type { ProjectDetail } from "./types";

export interface WorkItemTemplate {
  id: string;
  projectId: string;
  name: string;
  title: string;
  body: string;
  priority: "low" | "medium" | "high" | "urgent" | null;
  labels: { name: string; color?: string | null }[];
}

export interface TemplateDraft {
  name?: string;
  title: string;
  body: string;
  priority: string;
  labels: string;
}

export function TemplateManagerDrawer({
  open,
  onClose,
  project,
  templates,
  initialDraft,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  project: ProjectDetail;
  templates: WorkItemTemplate[];
  initialDraft?: TemplateDraft | null;
  onChanged: () => Promise<void> | void;
}) {
  const formId = useId();
  const [editing, setEditing] = useState<WorkItemTemplate | "new" | null>(null);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState("");
  const [labels, setLabels] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<WorkItemTemplate | null>(null);

  useEffect(() => {
    if (!open) {
      setEditing(null);
      setError(null);
      return;
    }
    if (initialDraft) {
      setEditing("new");
      setName(initialDraft.name ?? "");
      setTitle(initialDraft.title);
      setBody(initialDraft.body);
      setPriority(initialDraft.priority);
      setLabels(initialDraft.labels);
      setError(null);
    }
  }, [open, initialDraft]);

  function startNew() {
    setEditing("new");
    setName("");
    setTitle("");
    setBody("");
    setPriority("");
    setLabels("");
    setError(null);
  }

  function startEdit(tpl: WorkItemTemplate) {
    setEditing(tpl);
    setName(tpl.name);
    setTitle(tpl.title);
    setBody(tpl.body);
    setPriority(tpl.priority ?? "");
    setLabels(tpl.labels.map((l) => l.name).join(", "));
    setError(null);
  }

  async function saveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    const labelList = labels
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((n) => ({ name: n }));
    const payload = {
      name: name.trim(),
      title: title.trim(),
      body,
      priority: priority || null,
      labels: labelList,
    };
    const res =
      editing === "new"
        ? await api("POST", `/projects/${project.id}/work-items/templates`, payload)
        : await api("PATCH", `/projects/${project.id}/work-items/templates/${(editing as WorkItemTemplate).id}`, payload);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    showToast({ message: t("task.template.saved") });
    setEditing(null);
    await onChanged();
  }

  return (
    <Drawer open={open} title={t("task.template.manage")} onClose={onClose}>
      {editing ? (
        <form id={formId} className="flex flex-col gap-4" onSubmit={(e) => void saveTemplate(e)}>
          <Field label={t("task.template.name")} htmlFor="tpl-name" required>
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus />
          </Field>
          <Field label={t("task.template.defaultTitle")} htmlFor="tpl-title">
            <Input id="tpl-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={256} />
          </Field>
          <Field label={t("task.body")} htmlFor="tpl-body">
            <MarkdownField id="tpl-body" value={body} onChange={setBody} members={project.members} />
          </Field>
          <Field label={t("task.priority")} htmlFor="tpl-priority">
            <Select id="tpl-priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="">{t("task.priority.none")}</option>
              {(["low", "medium", "high", "urgent"] as const).map((p) => (
                <option key={p} value={p}>
                  {t(`task.priority.${p}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("task.labels")} htmlFor="tpl-labels" hint={t("task.labelsHint")}>
            <Input id="tpl-labels" value={labels} onChange={(e) => setLabels(e.target.value)} />
          </Field>
          <ErrorText error={error} />
          <DrawerFooter>
            <button type="button" className={button.ghost} disabled={saving} onClick={() => setEditing(null)}>
              {t("role.cancel")}
            </button>
            <button type="submit" form={formId} className={button.primary} disabled={saving}>
              {editing === "new" ? t("task.create") : t("task.save")}
            </button>
          </DrawerFooter>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex justify-end">
            <button type="button" onClick={startNew} className={`${button.sm.primary} inline-flex items-center gap-1`}>
              <G.add size={14} aria-hidden />
              {t("task.template.new")}
            </button>
          </div>
          {templates.length === 0 ? (
            <EmptyState>{t("task.template.empty")}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-2">
              {templates.map((tpl) => (
                <li key={tpl.id} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{tpl.name}</div>
                    {tpl.title && <div className="truncate text-xs text-muted-foreground">{tpl.title}</div>}
                  </div>
                  <button type="button" onClick={() => startEdit(tpl)} className={button.sm.secondary}>
                    {t("task.template.edit")}
                  </button>
                  <button
                    type="button"
                    aria-label={t("task.template.delete")}
                    onClick={() => setConfirmDelete(tpl)}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-danger focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <G.remove size={16} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmDelete)}
        message={t("task.template.deleteConfirm", { name: confirmDelete?.name ?? "" })}
        confirmLabel={t("task.template.delete")}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          const target = confirmDelete;
          setConfirmDelete(null);
          if (!target) return;
          const res = await api("DELETE", `/projects/${project.id}/work-items/templates/${target.id}`);
          if (!res.ok) return setError(res.error);
          await onChanged();
        }}
      />
    </Drawer>
  );
}
