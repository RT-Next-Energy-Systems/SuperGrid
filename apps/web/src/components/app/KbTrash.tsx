// 垃圾桶：列出各空間已刪除的頁面，可還原或永久刪除。放在知識庫總覽頁（/kb）的頂列。
import { G } from "./glyphs";
import { useCallback, useEffect, useState } from "react";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { notifyTreeChanged } from "../../lib/tree-events";
import { ConfirmDialog } from "./ConfirmDialog";
import { PageIcon } from "./PageTree";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover } from "./Popover";

interface SpaceRef { id: string; kind: "team" | "project"; name: string | null }
const iconBtn = "inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function TrashPopover({ anchor, spaces, onClose, onChanged }: { anchor: HTMLElement | null; spaces: SpaceRef[]; onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<{ id: string; title: string; kind: string; icon: string | null; spaceName: string }[] | null>(null);
  const [confirm, setConfirm] = useState<{ ids: string[]; title: string } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const editable = spaces;
  // 確認對話框是浮層外的兄弟節點，點它會被 Popover 當成「點外面」而整個卸載，所以確認中不關浮層。

  const load = useCallback(async () => {
    const all = await Promise.all(
      editable.map(async (s) => {
        const r = await api<{ pages: { id: string; title: string; kind: string; icon: string | null }[] }>("GET", `/kb/spaces/${s.id}/trash`);
        return r.ok ? r.data.pages.map((p) => ({ ...p, spaceName: s.kind === "team" ? t("kb.teamKnowledge") : (s.name ?? "") })) : [];
      }),
    );
    const flat = all.flat();
    setItems(flat);
    setPicked((prev) => new Set([...prev].filter((id) => flat.some((p) => p.id === id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces]);
  useEffect(() => { void load(); }, [load]);

  const total = items?.length ?? 0;
  const allPicked = total > 0 && picked.size === total;
  const toggle = (id: string) => setPicked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const restoreMany = async (ids: string[]) => {
    await Promise.all(ids.map((id) => api("POST", `/kb/pages/${id}/restore`)));
    await load(); onChanged(); notifyTreeChanged();
  };

  return (
    <>
      <Popover anchor={anchor} open onClose={() => { if (!confirm) onClose(); }} width={340} label={t("side.trash")}>
        <div className="flex h-8 items-center gap-2 px-2">
          {total > 0 && <Checkbox checked={allPicked ? true : picked.size > 0 ? "indeterminate" : false} onCheckedChange={() => setPicked(allPicked ? new Set() : new Set(items!.map((p) => p.id)))} aria-label={t("side.selectAll")} />}
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{picked.size > 0 ? t("side.selected", { n: picked.size }) : t("side.trash")}</p>
          {picked.size > 0 && (
            <>
              <button type="button" aria-label={t("side.restoreSelected")} title={t("side.restoreSelected")} className={iconBtn} onClick={() => { const ids = [...picked]; setPicked(new Set()); void restoreMany(ids); }}><G.undo size={16} aria-hidden /></button>
              <button type="button" aria-label={t("side.deleteForever")} title={t("side.deleteForever")} className={iconBtn} onClick={() => setConfirm({ ids: [...picked], title: "" })}><G.remove size={16} aria-hidden /></button>
            </>
          )}
        </div>
        {items === null && <p className="px-2 py-2 text-xs text-muted-foreground">…</p>}
        {items?.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t("side.trashEmpty")}</p>}
        <ul className="flex flex-col">
          {items?.map((p) => (
            <li key={p.id} className="flex h-9 items-center gap-1 rounded-md px-1 hover:bg-accent">
              <Checkbox checked={picked.has(p.id)} onCheckedChange={() => toggle(p.id)} aria-label={p.title || t("kb.untitled")} />
              <PageIcon page={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{p.title || t("kb.untitled")}</span>
                <span className="block truncate text-xs text-muted-foreground">{p.spaceName}</span>
              </span>
              <button type="button" aria-label={t("side.restore", { title: p.title || t("kb.untitled") })} title={t("side.restore", { title: p.title || t("kb.untitled") })} className={iconBtn} onClick={() => void restoreMany([p.id])}>
                <G.undo size={16} aria-hidden />
              </button>
              <button type="button" aria-label={t("side.deleteForever")} title={t("side.deleteForever")} className={iconBtn} onClick={() => setConfirm({ ids: [p.id], title: p.title })}>
                <G.remove size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Popover>
      <ConfirmDialog
        open={confirm !== null}
        message={confirm && confirm.ids.length > 1 ? t("side.deleteForeverManyConfirm", { n: confirm.ids.length }) : t("side.deleteForeverConfirm", { title: confirm?.title || t("kb.untitled") })}
        confirmLabel={t("side.deleteForever")}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const target = confirm!;
          setConfirm(null);
          await Promise.all(target.ids.map((id) => api("DELETE", `/kb/pages/${id}/permanent`)));
          setPicked(new Set());
          await load();
        }}
      />
    </>
  );
}

