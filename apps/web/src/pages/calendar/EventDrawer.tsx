// 日曆事件的抽屜（CAL-6、CAL-8）：檢視、新增、編輯 SuperGrid 事件；任務、專案日期、Google 事件只能查看並前往來源。
// 用全站唯一的 Drawer（design.md 7.2）；刪除可復原，所以直接刪並給「復原」提示（UX-2）。
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addHours, format, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { button } from "../../components/app/styles";
import { Switch } from "../../components/app/Switch";
import { Drawer, ErrorText, Field, Link } from "../../components/app/ui";
import { G } from "../../components/app/glyphs";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { type FeedItem, itemEnd, itemStart, itemTimeText } from "./model";

type Scope = "personal" | "team" | "project";

export interface Draft {
  scope: Scope;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  projectId: string;
  departmentId: string;
  pushToGoogle: boolean;
}

export function draftAt(at: Date, allDay: boolean, defaults: Partial<Draft> = {}): Draft {
  const end = addHours(at, 1);
  return {
    scope: "personal",
    title: "",
    description: "",
    location: "",
    allDay,
    startDate: format(at, "yyyy-MM-dd"),
    startTime: format(at, "HH:mm"),
    endDate: format(allDay ? at : end, "yyyy-MM-dd"),
    endTime: format(end, "HH:mm"),
    projectId: "",
    departmentId: "",
    pushToGoogle: false,
    ...defaults,
  };
}

function draftOf(i: FeedItem): Draft {
  const s = itemStart(i);
  const e = itemEnd(i);
  return {
    scope: (i.scope ?? "personal") as Scope,
    title: i.title,
    description: i.description,
    location: i.location,
    allDay: i.allDay,
    startDate: format(s, "yyyy-MM-dd"),
    startTime: format(s, "HH:mm"),
    endDate: format(e, "yyyy-MM-dd"),
    endTime: format(e, "HH:mm"),
    projectId: i.projectId ?? "",
    departmentId: i.departmentId ?? "",
    pushToGoogle: i.pushToGoogle,
  };
}

/** 草稿 → API 的時間：全天用當天 00:00Z（伺服器以日期字串比較）；有時間的用本地時間轉 ISO。 */
function toBody(d: Draft) {
  let start: string;
  let end: string;
  if (d.allDay) {
    if (!d.startDate || !d.endDate) return null;
    start = `${d.startDate}T00:00:00.000Z`;
    end = `${d.endDate}T00:00:00.000Z`;
  } else {
    const s = parseISO(`${d.startDate}T${d.startTime}`);
    const e = parseISO(`${d.endDate}T${d.endTime}`);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
    start = s.toISOString();
    end = e.toISOString();
  }
  return {
    scope: d.scope,
    title: d.title,
    description: d.description,
    location: d.location,
    allDay: d.allDay,
    start,
    end,
    projectId: d.scope === "project" ? d.projectId || null : null,
    departmentId: d.scope === "team" ? d.departmentId || null : null,
    pushToGoogle: d.pushToGoogle,
  };
}

export type DrawerState = { mode: "view"; item: FeedItem } | { mode: "new"; draft: Draft } | null;

export function EventDrawer({
  state,
  onClose,
  onSaved,
  projects,
  departments,
  googleLinked,
  onLinkGoogle,
}: {
  state: DrawerState;
  onClose: () => void;
  onSaved: () => void;
  projects: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  googleLinked: boolean;
  onLinkGoogle: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState<string>("");
  const [error, setError] = useState<ApiError | null>(null);
  const [rangeError, setRangeError] = useState(false);
  const [busy, setBusy] = useState(false);

  const item = state?.mode === "view" ? state.item : null;
  const editable = state?.mode === "new" || Boolean(item?.eventId && item.editable);
  useEffect(() => {
    const d = state?.mode === "new" ? state.draft : state?.item && state.item.eventId ? draftOf(state.item) : null;
    setDraft(d);
    setInitial(d ? JSON.stringify(d) : "");
    setError(null);
    setRangeError(false);
  }, [state]);

  const dirty = draft !== null && JSON.stringify(draft) !== initial;
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const title = state?.mode === "new" ? t("cal.event.new") : editable ? t("cal.event.edit") : t("cal.event.detail");

  async function save() {
    if (!draft) return;
    const body = toBody(draft);
    if (!body || new Date(body.end) < new Date(body.start)) return setRangeError(true);
    setRangeError(false);
    setBusy(true);
    setError(null);
    const res = state?.mode === "new" ? await api("POST", "/calendar/events", body) : await api("PATCH", `/calendar/events/${item!.eventId}`, body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved();
    onClose();
  }

  async function remove() {
    if (!item?.eventId || busy) return;
    const id = item.eventId;
    setBusy(true);
    const res = await api("DELETE", `/calendar/events/${id}`);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onClose();
    onSaved();
    showToast({
      message: t("cal.event.deleted", { title: item.title }),
      action: {
        label: t("cal.event.undo"),
        run: async () => {
          await api("POST", `/calendar/events/${id}/restore`);
          onSaved();
        },
      },
    });
  }

  // 唯讀：任務、專案日期、Google 事件、別人的事件。
  const readOnly = item && !editable && (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className={`cal-${item.layer} mt-1 h-10 w-1 shrink-0 rounded-full bg-(--cal-fg)`} />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className={`text-lg font-medium ${item.done ? "line-through" : ""}`}>{item.title}</h3>
          <p className="text-sm text-muted-foreground">
            {[item.allDay ? `${itemTimeText(item)}・${t("cal.allDay")}` : itemTimeText(item), t(`cal.layer.${item.layer}`), item.projectName].filter(Boolean).join("・")}
          </p>
          {item.location && <p className="text-sm">{item.location}</p>}
          {item.ownerName && item.eventId && <p className="text-xs text-muted-foreground">{t("cal.event.by", { name: item.ownerName })}</p>}
        </div>
      </div>
      {item.description && <p className="text-sm whitespace-pre-wrap">{item.description}</p>}
      <p className="text-xs text-muted-foreground">{item.layer === "google" ? t("cal.google.readonly") : item.eventId ? t("cal.event.readonly") : item.workItemId ? t("cal.event.task") : t("cal.event.projectDate")}</p>
      {item.href &&
        (item.layer === "google" ? (
          <a href={item.href} target="_blank" rel="noopener noreferrer" className={`${button.secondary} w-fit`}>
            <G.external size={16} aria-hidden />
            {t("cal.google.open")}
          </a>
        ) : (
          <Link href={item.href} className={`${button.secondary} w-fit`} onClick={onClose}>
            {item.workItemId ? t("cal.event.openTask") : t("cal.event.openProject")}
          </Link>
        ))}
    </div>
  );

  const form = draft && editable && (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label={t("cal.event.title")} htmlFor="cal-title" required>
        <Input id="cal-title" required autoFocus={state?.mode === "new"} maxLength={200} placeholder={t("cal.event.titlePlaceholder")} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field label={t("cal.event.scope")}>
        <Segmented<Scope>
          label={t("cal.event.scope")}
          value={draft.scope}
          onChange={(scope) => set({ scope })}
          options={[
            { value: "personal", label: t("cal.layer.personal") },
            { value: "team", label: t("cal.layer.team") },
            { value: "project", label: t("cal.layer.project") },
          ]}
        />
        <p className="text-xs text-muted-foreground">{t(`cal.event.scope.${draft.scope}`)}</p>
      </Field>
      {draft.scope === "project" && (
        <Field label={t("cal.event.project")} htmlFor="cal-project" required>
          <Select id="cal-project" required value={draft.projectId} onChange={(e) => set({ projectId: e.target.value })}>
            <option value="">{t("cal.event.projectPick")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {draft.scope === "team" && departments.length > 0 && (
        <Field label={t("cal.event.department")} htmlFor="cal-dept">
          <Select id="cal-dept" value={draft.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
            <option value="">{t("cal.event.departmentAll")}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="flex min-h-11 items-center justify-between gap-2">
        <span className="text-sm">{t("cal.allDay")}</span>
        <Switch checked={draft.allDay} onChange={(allDay) => set({ allDay, endDate: allDay && draft.endDate < draft.startDate ? draft.startDate : draft.endDate })} label={t("cal.allDay")} />
      </div>
      {(["start", "end"] as const).map((k) => (
        <div key={k} className={`grid grid-cols-1 gap-2 ${draft.allDay ? "" : "sm:grid-cols-2"}`}>
          <Field label={`${t(`cal.event.${k}`)}・${t("cal.event.date")}`} htmlFor={`cal-${k}-date`}>
            <Input
              id={`cal-${k}-date`}
              type="date"
              required
              value={k === "start" ? draft.startDate : draft.endDate}
              onChange={(e) => {
                const v = e.target.value;
                if (k === "start") set({ startDate: v, endDate: draft.endDate < v ? v : draft.endDate });
                else set({ endDate: v });
              }}
            />
          </Field>
          {!draft.allDay && (
            <Field label={t("cal.event.time")} htmlFor={`cal-${k}-time`}>
              <Input id={`cal-${k}-time`} type="time" required value={k === "start" ? draft.startTime : draft.endTime} onChange={(e) => set(k === "start" ? { startTime: e.target.value } : { endTime: e.target.value })} />
            </Field>
          )}
        </div>
      ))}
      {rangeError && <p className="text-xs text-danger">{t("cal.event.endBeforeStart")}</p>}
      <Field label={t("cal.event.location")} htmlFor="cal-location">
        <Input id="cal-location" maxLength={200} value={draft.location} onChange={(e) => set({ location: e.target.value })} />
      </Field>
      <Field label={t("cal.event.description")} htmlFor="cal-desc">
        <Textarea id="cal-desc" rows={4} maxLength={10_000} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      {(state?.mode === "new" || item?.ownerId === undefined || item?.ownerId === null || item?.editable) && (
        <div className="flex flex-col gap-1">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <span className="text-sm">{t("cal.event.google")}</span>
            <Switch checked={draft.pushToGoogle} disabled={!googleLinked} onChange={(pushToGoogle) => set({ pushToGoogle })} label={t("cal.event.google")} />
          </div>
          {googleLinked ? (
            <p className="text-xs text-muted-foreground">{t("cal.event.googleHint")}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-muted-foreground">{t("cal.event.googleNeedsLink")}</p>
              <button type="button" className={button.sm.secondary} onClick={onLinkGoogle}>
                {t("cal.google.link")}
              </button>
            </div>
          )}
        </div>
      )}
      <ErrorText error={error} />
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button type="submit" className={`${button.primary} w-full sm:w-auto`} disabled={busy || !draft.title.trim() || (draft.scope === "project" && !draft.projectId)}>
          {state?.mode === "new" ? t("cal.event.create") : t("cal.event.save")}
        </button>
        {item?.eventId && (
          <button type="button" className={`${button.danger} w-full sm:ml-auto sm:w-auto`} disabled={busy} onClick={() => void remove()}>
            <G.remove size={16} aria-hidden />
            {t("cal.event.delete")}
          </button>
        )}
      </div>
    </form>
  );

  return (
    <Drawer open={state !== null} title={title} onClose={onClose} dirty={dirty}>
      {readOnly}
      {form}
    </Drawer>
  );
}
