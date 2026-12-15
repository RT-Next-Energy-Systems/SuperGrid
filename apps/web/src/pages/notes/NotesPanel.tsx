// 便利貼（#99、NOTE-1 至 NOTE-3）：個人頁與專案分頁共用同一個模組，只差資料範圍與權限。
// 建立與列表的方式比照任務（WorkItems）：清單＋篩選放網址、點列開抽屜編輯、標題列「⋯」套用共用範本（TSK-9）。
import { PickerMenu } from "@kit/UI";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Input } from "@/components/ui/input";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { MarkdownField, type MentionMember } from "../../components/app/MarkdownField";
import { Pager, usePage } from "../../components/app/Pager";
import { Popover } from "../../components/app/Popover";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { type ItemTemplate, TemplateMenu } from "../../components/app/TemplateLibrary";
import { Drawer, DrawerFooter, ErrorText, Field, LoadError, Skeleton, useDrawerHeaderSlot } from "../../components/app/ui";
import { errorMessage, t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { formatRelative } from "../../lib/format";
import { navigate, useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";

type Priority = "low" | "medium" | "high" | "urgent";

export interface Note {
  id: string;
  projectId: string | null;
  title: string;
  body: string;
  status: "open" | "done";
  priority: Priority | null;
  labels: { name: string; color?: string | null }[];
  createdAt: string;
  updatedAt: string;
  owner: { id: string; name: string; avatarUrl: string | null };
}

export type NotesScope = { kind: "personal" } | { kind: "project"; projectId: string; editable: boolean; members: MentionMember[] };

const STATES = ["open", "done", "all"] as const;
type StateFilter = (typeof STATES)[number];

function setParams(changes: Record<string, string | null>) {
  const next = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(changes)) {
    if (v) next.set(k, v);
    else next.delete(k);
  }
  if (!("page" in changes)) next.delete("page");
  navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
}

/**
 * header 讓個人頁把篩選與「新增」放進自己的頂列（patterns.md 第 2 節：頂部只留一條）；
 * 沒給時（專案分頁，頂列是專案的）就放在清單上方的一列。
 */
export function NotesPanel({ scope, header }: { scope: NotesScope; header?: (controls: ReactNode) => ReactNode }) {
  const { isDesktop, isPhone } = useDevice();
  const search = useSearch();
  const base = scope.kind === "project" ? `/projects/${scope.projectId}/notes` : "/notes";
  const editable = scope.kind === "personal" || scope.editable;
  const members = scope.kind === "project" ? scope.members : undefined;
  const state: StateFilter = STATES.find((s) => s === search.get("state")) ?? "open";
  const q = search.get("q") ?? "";
  const label = search.get("label") ?? "";
  const openId = search.get("note");
  const [query, setQuery] = useState(q);
  const [creating, setCreating] = useState(false);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  // 搜尋框打字時延遲寫回網址，避免每個字都重新載入。
  useEffect(() => setQuery(q), [q]);
  useEffect(() => {
    if (query === q) return;
    const id = setTimeout(() => setParams({ q: query.trim() || null }), 300);
    return () => clearTimeout(id);
  }, [query, q]);

  const params = new URLSearchParams({ state, ...(q ? { q } : {}), ...(label ? { label } : {}) });
  const { state: list, reload } = useApi<{ notes: Note[] }>(`${base}?${params}`);
  // 標籤選單要列出所有標籤，不受目前的標籤篩選影響。
  const { state: allNotes, reload: reloadAll } = useApi<{ notes: Note[] }>(`${base}?state=all`);
  const labels = useMemo(() => {
    const names = new Set<string>();
    if (allNotes.status === "ready") for (const n of allNotes.data.notes) for (const l of n.labels) names.add(l.name);
    if (label) names.add(label);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [allNotes, label]);

  const notes = list.status === "ready" ? list.data.notes : [];
  const pg = usePage(notes.length);
  const open = notes.find((n) => n.id === openId) ?? null;
  const { state: single } = useApi<{ note: Note }>(openId && list.status === "ready" && !open ? `${base}/${openId}` : null);
  const shownNote = open ?? (single.status === "ready" ? single.data.note : null);

  const refresh = () => Promise.all([reload(), reloadAll()]);
  const setOpen = (id: string | null) => setParams({ note: id, page: search.get("page") });

  async function patch(note: Note, changes: Partial<Pick<Note, "status" | "priority">>) {
    const res = await api("PATCH", `${base}/${note.id}`, changes);
    if (!res.ok) return showToast({ tone: "error", message: errorMessage(res.error) });
    await refresh();
    if (changes.status === "done" && state === "open") {
      showToast({
        message: t("note.doneToast", { title: note.title }),
        action: { label: t("toast.undo"), run: async () => void (await api("PATCH", `${base}/${note.id}`, { status: note.status }), await refresh()) },
      });
    }
  }

  const stateOptions = STATES.map((s) => ({ value: s, label: t(`note.filter.${s}`) }));
  const statusOptions = (["open", "done"] as const).map((s) => ({ value: s, label: t(`note.status.${s}`), icon: <StatusIcon status={s === "open" ? "todo" : "done"} /> }));
  const priorityOptions = ([null, "low", "medium", "high", "urgent"] as const).map((p) => ({ value: p ?? "none", label: t(`task.priority.${p ?? "none"}`), icon: <PriorityIcon priority={p} /> }));
  const activeFilters = (state !== "open" ? 1 : 0) + (q ? 1 : 0) + (label ? 1 : 0);
  const newLabel = t("note.new");

  const filterFields = (
    <>
      <Input type="search" aria-label={t("nav.search")} placeholder={t("nav.search")} value={query} onChange={(e) => setQuery(e.target.value)} className={isDesktop ? "w-44" : "w-full"} />
      <Select size="sm" aria-label={t("task.labels")} value={label} onChange={(e) => setParams({ label: e.target.value || null })} className={isDesktop ? "max-w-40" : "w-full"}>
        <option value="">{t("note.filter.allLabels")}</option>
        {labels.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </Select>
    </>
  );

  const controls = (
    <>
      {isDesktop ? (
        <>
          <Segmented label={t("task.status")} value={state} onChange={(v) => setParams({ state: v === "open" ? null : v })} options={stateOptions} />
          {filterFields}
        </>
      ) : (
        <>
          <button
            ref={setFilterAnchor}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={filterOpen}
            aria-label={activeFilters > 0 ? `${t("filters.title")} (${activeFilters})` : t("filters.title")}
            className={`${button.sm.secondary} shrink-0`}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <G.filter size={16} aria-hidden />
            <span className="phone-sr-only">{t("filters.title")}</span>
            {activeFilters > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeFilters}</span>}
          </button>
          <Popover anchor={filterAnchor} open={filterOpen} onClose={() => setFilterOpen(false)} label={t("filters.title")} width={288}>
            <div className="flex flex-col gap-3 p-2">
              <Field label={t("task.status")}>
                <Segmented label={t("task.status")} value={state} onChange={(v) => setParams({ state: v === "open" ? null : v })} options={stateOptions} />
              </Field>
              {filterFields}
            </div>
          </Popover>
        </>
      )}
      {editable && (
        <button type="button" aria-label={newLabel} onClick={() => setCreating(true)} className={`${button.sm.primary} ml-auto shrink-0`}>
          <G.add size={16} aria-hidden />
          <span className="phone-sr-only">{newLabel}</span>
        </button>
      )}
    </>
  );

  return (
    <>
      {header ? header(controls) : <div className="flex items-center gap-2">{controls}</div>}
      <section className="@container flex flex-col gap-3">
        {list.status === "loading" && <Skeleton rows={6} height="h-11" />}
        {list.status === "error" && <LoadError error={list.error} onRetry={() => void reload()} />}
        {list.status === "ready" && notes.length === 0 && (
          <EmptyState
            action={
              activeFilters > 0 ? (
                <button type="button" className={button.sm.secondary} onClick={() => setParams({ state: null, q: null, label: null })}>
                  {t("overview.clearFilter")}
                </button>
              ) : undefined
            }
          >
            {activeFilters > 0 ? t("note.emptyFiltered") : t("note.empty")}
          </EmptyState>
        )}
        {list.status === "ready" && notes.length > 0 && (
          <ul className="rounded-card border border-border bg-card">
            {notes.slice(pg.from, pg.to).map((note) => (
              <li
                key={note.id}
                onClick={() => setOpen(note.id)}
                className="flex min-h-11 cursor-pointer items-center gap-3 border-b px-3 transition-colors duration-120 ease-out last:border-b-0 hover:bg-accent/50"
              >
                {!isPhone && (
                  <span onClick={(e) => e.stopPropagation()} className="inline-flex shrink-0">
                    <PickerMenu aria-label={t("task.priority")} value={note.priority ?? "none"} disabled={!editable} options={priorityOptions} onChange={(v) => void patch(note, { priority: v === "none" ? null : (v as Priority) })} icon={<PriorityIcon priority={note.priority} />} />
                  </span>
                )}
                <span onClick={(e) => e.stopPropagation()} className="inline-flex shrink-0">
                  <PickerMenu aria-label={t("task.status")} value={note.status} disabled={!editable} options={statusOptions} onChange={(v) => void patch(note, { status: v as Note["status"] })} icon={<StatusIcon status={note.status === "open" ? "todo" : "done"} />} />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(note.id);
                  }}
                  className="ml-1 min-w-0 flex-1 rounded-md py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className={`block truncate text-sm font-medium ${note.status === "done" ? "text-muted-foreground line-through" : ""}`}>{note.title}</span>
                  {note.body && <span className="block truncate text-xs text-muted-foreground">{note.body.replace(/[#>*`_[\]-]/g, "").trim()}</span>}
                </button>
                <span className="flex shrink-0 items-center gap-2">
                  {note.labels.slice(0, 2).map((l) => (
                    <span key={l.name} className="hidden items-center rounded-full border bg-background px-2 py-0.5 text-xs text-muted-foreground md:inline-flex">
                      {l.name}
                    </span>
                  ))}
                  {scope.kind === "project" && <Avatar name={note.owner.name} src={note.owner.avatarUrl} />}
                  {!isPhone && <span className="w-16 text-right text-xs text-muted-foreground tabular-nums">{formatRelative(note.updatedAt)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Pager {...pg} total={notes.length} />
      </section>

      <Drawer open={creating} title={newLabel} onClose={() => setCreating(false)}>
        {creating && (
          <NoteForm
            base={base}
            editable={editable}
            members={members}
            onDone={async () => {
              setCreating(false);
              await refresh();
            }}
          />
        )}
      </Drawer>
      <Drawer open={Boolean(openId)} title={shownNote?.title ?? ""} onClose={() => setOpen(null)}>
        {openId && !shownNote && single.status === "error" && <LoadError error={single.error} httpStatus={single.httpStatus} />}
        {openId && !shownNote && single.status !== "error" && <Skeleton rows={5} height="h-9" />}
        {shownNote && (
          <NoteForm
            key={shownNote.id}
            base={base}
            note={shownNote}
            editable={editable}
            members={members}
            onDone={async () => {
              setOpen(null);
              await refresh();
            }}
            onDeleted={async () => {
              setOpen(null);
              await refresh();
              showToast({
                message: t("note.deleted", { title: shownNote.title }),
                action: { label: t("toast.undo"), run: async () => void (await api("POST", `${base}/${shownNote.id}/restore`), await refresh()) },
              });
            }}
          />
        )}
      </Drawer>
    </>
  );
}

function parseLabels(text: string) {
  return text
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({ name }));
}

function NoteForm({
  base,
  note,
  editable,
  members,
  onDone,
  onDeleted,
}: {
  base: string;
  note?: Note;
  editable: boolean;
  members?: MentionMember[];
  onDone: () => Promise<void> | void;
  onDeleted?: () => Promise<void> | void;
}) {
  const formId = useId();
  const headerSlot = useDrawerHeaderSlot();
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [status, setStatus] = useState<Note["status"]>(note?.status ?? "open");
  const [priority, setPriority] = useState<string>(note?.priority ?? "");
  const [labels, setLabels] = useState(note?.labels.map((l) => l.name).join(", ") ?? "");
  const [templateId, setTemplateId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  function applyTemplate(tpl: ItemTemplate) {
    setTemplateId(tpl.id);
    if (tpl.title) setTitle(tpl.title);
    setBody(tpl.body);
    setPriority(tpl.priority ?? "");
    setLabels(tpl.labels.map((l) => l.name).join(", "));
  }

  async function save() {
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    const payload = { title: title.trim(), body, status, priority: priority || null, labels: parseLabels(labels) };
    const res = note ? await api("PATCH", `${base}/${note.id}`, payload) : await api("POST", base, payload);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    await onDone();
  }

  async function remove() {
    if (!note) return;
    const res = await api("DELETE", `${base}/${note.id}`);
    if (!res.ok) return setError(res.error);
    await onDeleted?.();
  }

  const menu = editable ? (
    <TemplateMenu showApply={!note} selectedId={templateId} onApply={applyTemplate} members={members} draft={() => ({ title, body, priority, labels })} />
  ) : null;

  return (
    <>
      {menu && headerSlot ? createPortal(menu, headerSlot) : null}
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t("task.title")} htmlFor={`${formId}-title`} required>
          <Input id={`${formId}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={256} required autoFocus={!note} readOnly={!editable} />
        </Field>
        <Field label={t("note.body")} htmlFor={`${formId}-body`}>
          <MarkdownField id={`${formId}-body`} value={body} onChange={setBody} members={members} disabled={!editable} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("task.status")} htmlFor={`${formId}-status`}>
            <Select id={`${formId}-status`} value={status} disabled={!editable} onChange={(e) => setStatus(e.target.value as Note["status"])}>
              <option value="open">{t("note.status.open")}</option>
              <option value="done">{t("note.status.done")}</option>
            </Select>
          </Field>
          <Field label={t("task.priority")} htmlFor={`${formId}-priority`}>
            <Select id={`${formId}-priority`} value={priority} disabled={!editable} onChange={(e) => setPriority(e.target.value)}>
              <option value="">{t("task.priority.none")}</option>
              {(["low", "medium", "high", "urgent"] as const).map((p) => (
                <option key={p} value={p}>
                  {t(`task.priority.${p}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t("task.labels")} htmlFor={`${formId}-labels`} hint={t("task.labelsHint")}>
          <Input id={`${formId}-labels`} value={labels} onChange={(e) => setLabels(e.target.value)} readOnly={!editable} />
        </Field>
        {note && (
          <p className="text-xs text-muted-foreground">
            {t("note.meta", { name: note.owner.name, time: formatRelative(note.updatedAt) })}
          </p>
        )}
        <ErrorText error={error} />
        {editable && (
          <DrawerFooter>
            {note && (
              <button type="button" className={`${button.ghost} mr-auto text-danger hover:bg-danger-soft hover:text-danger`} disabled={saving} onClick={() => void remove()}>
                {t("note.delete")}
              </button>
            )}
            <button type="submit" form={formId} className={button.primary} disabled={saving || !title.trim()}>
              {note ? t("task.save") : t("task.create")}
            </button>
          </DrawerFooter>
        )}
      </form>
    </>
  );
}
