// 各種檢視共用的小元件與型別（KB-14）：屬性圖示、列選單、卡片、新增按鈕。
import {
  Pointer, ListTree, BookmarkPlus, AtSign, Calendar, CheckSquare, Paperclip, CircleDot, Clock, Copy, ExternalLink, Fingerprint, Hash, Link2, List, ListChecks,
  MoreHorizontal, Phone, Plus, Sigma, SquareFunction, Trash2, Type, User, UserPen, Link as LinkIcon,
} from "lucide-react";
import { useState } from "react";
import { MenuItem, Popover } from "../../../components/app/Popover";
import { t } from "../../../i18n";
import { CellView } from "./cells";
import { useDb } from "./context";
import { type FileRef, type Property, type PropertyType, type Refs, type Row, type View, type ViewConfig, isEmptyCell, visibleProps } from "./types";

const ICONS: Record<PropertyType, typeof Type> = {
  title: Type,
  text: Type,
  number: Hash,
  select: CircleDot,
  multi_select: ListChecks,
  status: CircleDot,
  date: Calendar,
  person: User,
  checkbox: CheckSquare,
  url: LinkIcon,
  email: AtSign,
  phone: Phone,
  files: Paperclip,
  unique_id: Hash,
  button: Pointer,
  relation: Link2,
  rollup: Sigma,
  formula: SquareFunction,
  created_time: Clock,
  last_edited_time: Clock,
  created_by: UserPen,
  last_edited_by: UserPen,
};

export function TypeIcon({ type, size = 16 }: { type: PropertyType; size?: number }) {
  const Icon = ICONS[type] ?? Fingerprint;
  return <Icon size={size} aria-hidden className="shrink-0 text-muted-foreground" />;
}

export interface ViewProps {
  view: View;
  config: ViewConfig;
  props: Property[];
  rows: Row[];
  refs: Refs;
  canEdit: boolean;
  /** 沒有排序與分組時才允許手動排序。 */
  manualOrder: boolean;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  addRow: (cells?: Record<string, unknown>) => Promise<string | null>;
  deleteRows: (ids: string[]) => void;
  duplicateRow: (id: string) => void;
  moveRow: (id: string, targetId: string | null, after: boolean) => void;
  updateConfig: (patch: Partial<ViewConfig>) => void;
  reloadMeta: () => void;
  saveTemplate: (rowId: string) => void;
  /** 啟用子項目後的父項目屬性 id；未啟用為 null。 */
  subItems: { parentPropertyId: string; childPropertyId: string } | null;
}

/** 列的快速選單：開啟、複製、刪除。 */
export function RowMenu({ rowId, anchor, onClose, onDuplicate, onDelete, onAddSub, onSaveTemplate }: { rowId: string; anchor: HTMLElement | null; onClose: () => void; onDuplicate: () => void; onDelete: () => void; onAddSub?: () => void; onSaveTemplate?: () => void }) {
  const { openRow, canEdit } = useDb();
  return (
    <Popover anchor={anchor} open onClose={onClose} width={180} label={t("db.rowMenu")}>
      <MenuItem icon={<ExternalLink size={16} />} onClick={() => { openRow(rowId); onClose(); }}>{t("db.openRow")}</MenuItem>
      {canEdit && onAddSub && <MenuItem icon={<ListTree size={16} />} onClick={() => { onAddSub(); onClose(); }}>{t("db.addSubItem")}</MenuItem>}
      {canEdit && onSaveTemplate && <MenuItem icon={<BookmarkPlus size={16} />} onClick={() => { onSaveTemplate(); onClose(); }}>{t("db.saveTemplate")}</MenuItem>}
      {canEdit && <MenuItem icon={<Copy size={16} />} onClick={() => { onDuplicate(); onClose(); }}>{t("db.duplicateRow")}</MenuItem>}
      {canEdit && <MenuItem danger icon={<Trash2 size={16} />} onClick={() => { onDelete(); onClose(); }}>{t("db.deleteRow")}</MenuItem>}
    </Popover>
  );
}

export function RowMenuButton({ rowId, onDuplicate, onDelete, onAddSub, onSaveTemplate, className = "" }: { rowId: string; onDuplicate: () => void; onDelete: () => void; onAddSub?: () => void; onSaveTemplate?: () => void; className?: string }) {
  const [el, setEl] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={setEl}
        type="button"
        aria-label={t("db.rowMenu")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        className={`inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${className}`}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && <RowMenu rowId={rowId} anchor={el} onClose={() => setOpen(false)} onDuplicate={onDuplicate} onDelete={onDelete} onAddSub={onAddSub} onSaveTemplate={onSaveTemplate} />}
    </>
  );
}

export function AddRowButton({ onClick, label, className = "" }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground transition-colors duration-120 ease-out hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${className}`}>
      <Plus size={16} aria-hidden />
      {label ?? t("db.newRow")}
    </button>
  );
}

/** 看板與圖庫的卡片：標題加上檢視顯示的屬性。 */
export function RowCard({
  row, props, config, refs, draggable, onDragStart, onDragEnd, dragging, footer,
}: {
  row: Row; props: Property[]; config: ViewConfig; refs: Refs; draggable?: boolean; dragging?: boolean;
  onDragStart?: (e: React.DragEvent) => void; onDragEnd?: () => void; footer?: React.ReactNode;
}) {
  const { openRow, setCells, canEdit, meta } = useDb();
  const visible = visibleProps(props, config);
  const title = visible[0]!;
  const previewProp = config.cardPreview ? props.find((p) => p.id === config.cardPreview && p.type === "files") : undefined;
  const firstImage = previewProp ? ((row.cells[previewProp.id] as FileRef[] | null) ?? []).find((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.mime)) : undefined;
  const preview = firstImage ? `/api/kb/attachments/${firstImage.id}?inline=1` : null;
  const rest = visible.slice(1).filter((p) => !isEmptyCell(row.cells[p.id]) || p.type === "checkbox");
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={() => openRow(row.id)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) openRow(row.id); }}
      aria-label={t("db.openRowNamed", { title: String(row.cells[title.id] || t("kb.untitled")) })}
      className={`group relative flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-left text-sm shadow-xs transition-colors duration-120 ease-out hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${dragging ? "opacity-50" : ""}`}
    >
      {preview && <img src={preview} alt="" loading="lazy" className="-mx-3 -mt-3 mb-1 h-32 w-[calc(100%+1.5rem)] rounded-t-lg object-cover" />}
      <span className="line-clamp-2 break-words font-medium">{String(row.cells[title.id] || "") || <span className="text-muted-foreground">{t("kb.untitled")}</span>}</span>
      {rest.map((p) => (
        <div key={p.id} className="flex min-w-0 items-center gap-2 text-xs" title={p.name}>
          {p.type === "checkbox" ? (
            <label className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
              <input type="checkbox" checked={!!row.cells[p.id]} disabled={!canEdit} onChange={(e) => void setCells(row.id, { [p.id]: e.target.checked })} className="size-4 accent-[var(--primary)]" />
              {p.name}
            </label>
          ) : (
            <>
              {["number", "text", "formula", "rollup", "url", "email", "phone", "date"].includes(p.type) && <span className="shrink-0 text-muted-foreground">{p.name}</span>}
              <CellView prop={p} value={row.cells[p.id]} refs={refs} rowId={row.id} />
            </>
          )}
        </div>
      ))}
      {footer}
      <span className="sr-only">{meta.title}</span>
    </div>
  );
}
