// 任務抽屜的「引用的頁面」（TSK-8、KB-53）：自動列出引用這個任務的知識庫頁面（頁面裡的任務晶片），
// 也可手動綁定規格頁。只會列出使用者有權限看的頁面。
import { useEffect, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { EmptyState } from "../../components/app/StateView";
import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { useApi } from "../../lib/use-api";

interface RefPage {
  id: string;
  title: string;
  icon: string | null;
  manual: boolean;
  mention: boolean;
}

export function TaskPages({ projectId, itemId, editable }: { projectId: string; itemId: string; editable: boolean }) {
  const { state, reload } = useApi<{ pages: RefPage[] }>(`/projects/${projectId}/work-items/${itemId}/pages`);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    let stale = false;
    const timer = setTimeout(() => void api<{ pages: { id: string; title: string }[] }>("GET", `/kb/search?q=${encodeURIComponent(q.trim())}`).then((r) => !stale && r.ok && setFound(r.data.pages.slice(0, 8))), 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, open]);
  const pages = state.status === "ready" ? state.data.pages : [];
  return (
    <section className="flex flex-col gap-1.5" aria-label={t("task.pages")}>
      <div className="flex items-center gap-2">
        <h3 className="text-xs text-muted-foreground">{t("task.pages")}</h3>
        {editable && (
          <button ref={setAnchor} type="button" onClick={() => setOpen(true)} className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            <G.add size={12} aria-hidden />
            {t("task.pages.bind")}
          </button>
        )}
      </div>
      {state.status === "ready" && pages.length === 0 && <EmptyState compact>{t("task.pages.empty")}</EmptyState>}
      <ul className="flex flex-col gap-1">
        {pages.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm">
            <G.page size={14} aria-hidden className="shrink-0 text-muted-foreground" />
            <Link href={`/kb/${p.id}`} className="min-w-0 flex-1 truncate hover:underline">
              {p.icon ? `${p.icon} ` : ""}
              {p.title || t("kb.untitled")}
            </Link>
            {p.manual && <span className="shrink-0 text-xs text-muted-foreground">{t("task.pages.manual")}</span>}
            {p.manual && editable && (
              <button
                type="button"
                aria-label={t("task.pages.unbind", { title: p.title || t("kb.untitled") })}
                className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent focus-visible:outline-none"
                onClick={async () => {
                  await api("DELETE", `/projects/${projectId}/work-items/${itemId}/pages/${p.id}`);
                  void reload();
                }}
              >
                <G.close size={12} aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
      {open && (
        <Popover anchor={anchor} open onClose={() => setOpen(false)} width={300} label={t("task.pages.bind")}>
          <div className="flex flex-col gap-1 p-1">
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("nav.searchPlaceholder")} aria-label={t("task.pages.bind")} className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
            <ul className="flex max-h-56 flex-col overflow-y-auto">
              {found.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={async () => {
                      await api("PUT", `/projects/${projectId}/work-items/${itemId}/pages/${f.id}`);
                      setOpen(false);
                      void reload();
                    }}
                  >
                    <G.page size={16} aria-hidden className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{f.title || t("kb.untitled")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Popover>
      )}
    </section>
  );
}
