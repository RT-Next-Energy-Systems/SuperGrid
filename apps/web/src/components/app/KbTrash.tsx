// 垃圾桶：列出各空間已刪除的頁面，可還原或永久刪除。放在知識庫總覽頁（/kb）的頂列。
import { Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { notifyTreeChanged } from "../../lib/tree-events";
import { ConfirmDialog } from "./ConfirmDialog";
import { PageIcon } from "./PageSidebar";
import { Popover } from "./Popover";

interface SpaceRef { id: string; kind: "team" | "project"; name: string | null }
const iconBtn = "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function TrashPopover({ anchor, spaces, onClose, onChanged }: { anchor: HTMLElement | null; spaces: SpaceRef[]; onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<{ id: string; title: string; kind: string; icon: string | null; spaceName: string }[] | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; title: string } | null>(null);
  const editable = spaces;

  const load = useCallback(async () => {
    const all = await Promise.all(
      editable.map(async (s) => {
        const r = await api<{ pages: { id: string; title: string; kind: string; icon: string | null }[] }>("GET", `/kb/spaces/${s.id}/trash`);
        return r.ok ? r.data.pages.map((p) => ({ ...p, spaceName: s.kind === "team" ? t("kb.teamKnowledge") : (s.name ?? "") })) : [];
      }),
    );
    setItems(all.flat());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces]);
  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <Popover anchor={anchor} open onClose={onClose} width={340} label={t("side.trash")}>
        <p className="px-2 py-1 text-xs text-muted-foreground">{t("side.trash")}</p>
        {items === null && <p className="px-2 py-2 text-xs text-muted-foreground">…</p>}
        {items?.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t("side.trashEmpty")}</p>}
        <ul className="flex flex-col">
          {items?.map((p) => (
            <li key={p.id} className="flex h-9 items-center gap-1 rounded-md px-1 hover:bg-accent">
              <PageIcon page={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{p.title || t("kb.untitled")}</span>
                <span className="block truncate text-xs text-muted-foreground">{p.spaceName}</span>
              </span>
              <button type="button" aria-label={t("side.restore", { title: p.title || t("kb.untitled") })} title={t("side.restore", { title: p.title || t("kb.untitled") })} className={iconBtn} onClick={async () => { await api("POST", `/kb/pages/${p.id}/restore`); await load(); onChanged(); notifyTreeChanged(); }}>
                <Undo2 size={16} aria-hidden />
              </button>
              <button type="button" aria-label={t("side.deleteForever")} title={t("side.deleteForever")} className={iconBtn} onClick={() => setConfirm({ id: p.id, title: p.title })}>
                <Trash2 size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Popover>
      <ConfirmDialog
        open={confirm !== null}
        message={t("side.deleteForeverConfirm", { title: confirm?.title || t("kb.untitled") })}
        confirmLabel={t("side.deleteForever")}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const target = confirm!;
          setConfirm(null);
          await api("DELETE", `/kb/pages/${target.id}/permanent`);
          await load();
        }}
      />
    </>
  );
}

