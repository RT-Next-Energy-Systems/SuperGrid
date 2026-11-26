// 資料庫一列的屬性面板（KB-14）：側邊預覽與列頁面頂部共用。屬性逐行編輯，下方是這一列自己的頁面內容（編輯器）。
import { Checkbox } from "@/components/ui/checkbox";
import { useCallback, useMemo, useState } from "react";
import { t, errorMessage } from "../../../i18n";
import { type ApiError, api } from "../../../lib/api";
import { showToast } from "../../../lib/toast";
import { useApi } from "../../../lib/use-api";
import { Skeleton, LoadError } from "../../../components/app/ui";
import { CellView, InlineInput, PropertyEditorPopover, editMode } from "./cells";
import { TypeIcon } from "./common";
import { DbContext, type DbContextValue, type PersonInfo } from "./context";
import { makeOps } from "./ops";
import { type DbMeta, type Property, type Refs, type Row, typeLabel } from "./types";

interface RowDetail {
  id: string;
  title: string;
  canEdit: boolean;
  databaseTitle: string;
  cells: Record<string, any>;
  properties: Property[];
  users: { id: string; name: string; image: string | null }[];
  refs: { rows: Refs["rows"] };
}

function Field({ rowId, prop, value, refs, canEdit, onSave }: { rowId: string; prop: Property; value: any; refs: Refs; canEdit: boolean; onSave: (v: unknown) => void }) {
  const [editing, setEditing] = useState(false);
  const [el, setEl] = useState<HTMLElement | null>(null);
  const mode = editMode(prop, canEdit);
  const commit = (v: unknown) => { setEditing(false); if (JSON.stringify(v) !== JSON.stringify(value ?? null)) onSave(v); };
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] items-start gap-2 text-sm sm:grid-cols-[180px_minmax(0,1fr)]">
      <div className="flex h-8 items-center gap-2 text-muted-foreground" title={typeLabel(prop.type)}>
        <TypeIcon type={prop.type} />
        <span className="truncate">{prop.name}</span>
      </div>
      <div
        ref={setEl}
        role={mode === "none" ? undefined : "button"}
        tabIndex={mode === "none" ? undefined : 0}
        aria-label={prop.name}
        onClick={() => { if (mode === "toggle") onSave(!value); else if (mode !== "none" && !editing) setEditing(true); }}
        onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && mode !== "none") { e.preventDefault(); if (mode === "toggle") onSave(!value); else setEditing(true); } }}
        className={`flex min-h-8 min-w-0 items-center rounded-md px-2 py-1 ${mode === "none" ? "" : "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"}`}
      >
        {editing && mode === "inline" ? (
          <InlineInput prop={prop} value={value} onCommit={commit} onCancel={() => setEditing(false)} />
        ) : mode === "toggle" ? (
          <Checkbox checked={!!value} aria-readonly="true" tabIndex={-1} aria-label={prop.name} className="pointer-events-none size-4" />
        ) : (
          <CellView prop={prop} value={value} refs={refs} wrap rowId={rowId} />
        )}
        {value === null || value === undefined || value === "" ? (!editing && mode !== "none" && mode !== "toggle" ? <span className="text-muted-foreground">{t("db.empty")}</span> : null) : null}
        {editing && mode === "popover" && <PropertyEditorPopover rowId={rowId} prop={prop} value={value} anchor={el} onChange={onSave} onClose={() => setEditing(false)} />}
      </div>
    </div>
  );
}

export function RowProperties({ databaseId, rowId, onChanged }: { databaseId: string; rowId: string; onChanged?: () => void }) {
  const detail = useApi<RowDetail>(`/kb/databases/${databaseId}/rows/${rowId}`);
  const metaState = useApi<DbMeta>(`/kb/databases/${databaseId}`);
  const people = useApi<{ users: PersonInfo[] }>("/users");
  const report = useCallback((e: ApiError) => showToast({ message: errorMessage(e), tone: "error" }), []);
  const reloadAll = useCallback(async () => { await Promise.all([detail.reload(), metaState.reload()]); onChanged?.(); }, [detail, metaState, onChanged]);

  const meta = metaState.state.status === "ready" ? metaState.state.data : null;
  const d = detail.state.status === "ready" ? detail.state.data : null;
  const refs: Refs = useMemo(() => ({ users: Object.fromEntries((d?.users ?? []).map((u) => [u.id, { name: u.name, image: u.image }])), rows: d?.refs.rows ?? {} }), [d]);

  const ctx: DbContextValue | null = useMemo(() => {
    if (!meta || !d) return null;
    const ops = makeOps(meta, () => void metaState.reload(), report);
    return {
      meta,
      canEdit: d.canEdit,
      refs,
      people: people.state.status === "ready" ? people.state.data.users : [],
      async setCells(id, cells) {
        const res = await api("PATCH", `/kb/databases/${databaseId}/rows/${id}`, { cells });
        if (!res.ok) { report(res.error); return false; }
        await reloadAll();
        return true;
      },
      async setTitle(id, title) {
        const res = await api("PATCH", `/kb/databases/${databaseId}/rows/${id}`, { title });
        if (!res.ok) { report(res.error); return false; }
        await reloadAll();
        return true;
      },
      ...ops,
      openRow: () => {},
      reportError: report,
      refresh: reloadAll,
      async runButton(id, propertyId) {
        const res = await api("POST", `/kb/databases/${databaseId}/rows/${id}/buttons/${propertyId}`);
        if (!res.ok) { report(res.error); return false; }
        await reloadAll();
        return true;
      },
      rowsById: new Map<string, Row>(),
    };
  }, [meta, d, refs, people, report, databaseId, reloadAll, metaState]);

  if (detail.state.status === "error") return <LoadError error={detail.state.error} httpStatus={detail.state.httpStatus} />;
  if (!ctx || !d || !meta) return <Skeleton rows={4} height="h-8" />;
  const visible = d.properties.filter((p) => p.type !== "title");
  return (
    <DbContext.Provider value={ctx}>
      <div className="flex flex-col gap-0.5 border-b border-border pb-3">
        {visible.length === 0 && <p className="px-2 text-sm text-muted-foreground">{t("db.noProperties")}</p>}
        {visible.map((p) => (
          <Field key={p.id} rowId={rowId} prop={p} value={d.cells[p.id]} refs={refs} canEdit={d.canEdit} onSave={(v) => void ctx.setCells(rowId, { [p.id]: v })} />
        ))}
      </div>
    </DbContext.Provider>
  );
}
