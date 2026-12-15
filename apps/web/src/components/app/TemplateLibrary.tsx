// 全平台共用的範本庫（#17、#100、TSK-9）：任務、GitHub Issue 與便利貼（#99）共用同一個庫與同一套介面。
// TemplateMenu 是表單標題列的「⋯」選單（套用範本、管理範本、存為範本）；TemplateManagerDrawer 管理範本。
import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "./ConfirmDialog";
import { G } from "./glyphs";
import { MarkdownField, type MentionMember } from "./MarkdownField";
import { MenuItem, Popover } from "./Popover";
import { Select } from "./Select";
import { EmptyState } from "./StateView";
import { button } from "./styles";
import { Drawer, DrawerFooter, ErrorText, Field } from "./ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";

export interface ItemTemplate {
  id: string;
  name: string;
  title: string;
  body: string;
  priority: "low" | "medium" | "high" | "urgent" | null;
  labels: { name: string; color?: string | null }[];
  /** 建立者或持有 templates.manage 才能改與刪（後端算好）。 */
  canEdit: boolean;
}

export interface TemplateDraft {
  name?: string;
  title: string;
  body: string;
  priority: string;
  labels: string;
}

export function useTemplates() {
  const { state, reload } = useApi<{ templates: ItemTemplate[] }>("/templates");
  return { templates: state.status === "ready" ? state.data.templates : [], reload };
}

/**
 * 表單標題列的範本選單。showApply 為 false 時（編輯既有項目）只剩「存為範本」。
 * draft 在按「存為範本」時才讀，回傳目前表單的內容。
 */
export function TemplateMenu({
  showApply,
  selectedId,
  onApply,
  draft,
  members,
}: {
  showApply: boolean;
  selectedId?: string;
  onApply: (tpl: ItemTemplate) => void;
  draft: () => TemplateDraft;
  members?: MentionMember[];
}) {
  const { templates, reload } = useTemplates();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [initialDraft, setInitialDraft] = useState<TemplateDraft | null>(null);
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={button.ghost}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("side.more")}
        title={t("side.more")}
        onClick={() => setOpen((v) => !v)}
      >
        <G.more size={16} strokeWidth={1.5} aria-hidden />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={220} label={t("task.template")}>
        {showApply && (
          <>
            <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("task.template")}</p>
            {templates.length === 0 ? (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("task.template.empty")}</p>
            ) : (
              templates.map((tpl) => (
                <MenuItem
                  key={tpl.id}
                  icon={selectedId === tpl.id ? <G.check size={16} aria-hidden /> : <span className="size-4 shrink-0" aria-hidden />}
                  onClick={() => {
                    onApply(tpl);
                    setOpen(false);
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
                setOpen(false);
                setInitialDraft(null);
                setManage(true);
              }}
            >
              {t("task.template.manage")}
            </MenuItem>
          </>
        )}
        <MenuItem
          icon={<G.saveTemplate size={16} aria-hidden />}
          onClick={() => {
            setOpen(false);
            setInitialDraft(draft());
            setManage(true);
          }}
        >
          {t("task.template.saveAs")}
        </MenuItem>
      </Popover>
      <TemplateManagerDrawer
        open={manage}
        onClose={() => {
          setManage(false);
          setInitialDraft(null);
        }}
        templates={templates}
        initialDraft={initialDraft}
        members={members}
        onChanged={reload}
      />
    </>
  );
}

export function TemplateManagerDrawer({
  open,
  onClose,
  templates,
  initialDraft,
  members,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  templates: ItemTemplate[];
  initialDraft?: TemplateDraft | null;
  members?: MentionMember[];
  onChanged: () => Promise<void> | void;
}) {
  const formId = useId();
  const [editing, setEditing] = useState<ItemTemplate | "new" | null>(null);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState("");
  const [labels, setLabels] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ItemTemplate | null>(null);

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

  function startEdit(tpl: ItemTemplate) {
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
    const payload = { name: name.trim(), title: title.trim(), body, priority: priority || null, labels: labelList };
    const res = editing === "new" ? await api("POST", "/templates", payload) : await api("PATCH", `/templates/${(editing as ItemTemplate).id}`, payload);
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
            <MarkdownField id="tpl-body" value={body} onChange={setBody} members={members} />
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
          <div className="flex items-center gap-2">
            <p className="mr-auto text-xs text-muted-foreground">{t("template.shared")}</p>
            <button type="button" onClick={startNew} className={`${button.sm.primary} inline-flex items-center gap-1`}>
              <G.add size={14} aria-hidden />
              {t("task.template.new")}
            </button>
          </div>
          <ErrorText error={error} />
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
                  {tpl.canEdit && (
                    <>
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
                    </>
                  )}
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
          const res = await api("DELETE", `/templates/${target.id}`);
          if (!res.ok) return setError(res.error);
          await onChanged();
        }}
      />
    </Drawer>
  );
}
