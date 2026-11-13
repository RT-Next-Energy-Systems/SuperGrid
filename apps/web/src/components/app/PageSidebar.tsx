// 側邊欄的頁面區（對齊 Notion 的左側頁面欄，KB-31、KB-32）：我的最愛、各空間的頁面樹、垃圾桶。
// 頁面樹：展開與收合（記住狀態）、游標移上去出現「⋯」與「+」、拖曳排序與放進其他頁面底下、行內改名。
import { ChevronRight, Copy, Database, FileText, Link2, MoreHorizontal, Plus, SquarePen, Star, StarOff, Trash2, Undo2 } from "lucide-react";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { match, navigate, usePath, useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { notifyTreeChanged, onTreeChanged } from "../../lib/tree-events";
import { ConfirmDialog } from "./ConfirmDialog";
import { MenuItem, MenuSeparator, Popover } from "./Popover";

interface SpaceRef { id: string; kind: "team" | "project"; projectId: string | null; name: string | null }
interface PageNode { id: string; title: string; kind: "page" | "database"; icon: string | null; parentId: string | null; position: number }
interface Fav { id: string; title: string; kind: string; icon: string | null }
interface SpaceTree { canEdit: boolean; pages: PageNode[] }

const focus = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
const iconBtn = `inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground ${focus}`;

function readSet(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
function writeSet(key: string, v: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...v]));
  } catch {
    /* 無痕模式 */
  }
}

function useKbTree() {
  const [spaces, setSpaces] = useState<SpaceRef[]>([]);
  const [trees, setTrees] = useState<Record<string, SpaceTree>>({});
  const [favorites, setFavorites] = useState<Fav[]>([]);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const id = ++seq.current;
    const sp = await api<{ spaces: SpaceRef[] }>("GET", "/kb/spaces");
    if (!sp.ok || id !== seq.current) return;
    const [pages, favs] = await Promise.all([
      Promise.all(sp.data.spaces.map(async (s) => [s.id, await api<SpaceTree>("GET", `/kb/spaces/${s.id}/pages`)] as const)),
      api<{ favorites: Fav[] }>("GET", "/kb/favorites"),
    ]);
    if (id !== seq.current) return;
    setSpaces(sp.data.spaces);
    setTrees(Object.fromEntries(pages.filter(([, r]) => r.ok).map(([sid, r]) => [sid, (r as { ok: true; data: SpaceTree }).data])));
    setFavorites(favs.ok ? favs.data.favorites : []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    const off = onTreeChanged(() => void load());
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => { off(); window.removeEventListener("focus", onFocus); };
  }, [load]);

  return { spaces, trees, favorites, loaded, reload: load };
}

function PageIcon({ page }: { page: { kind: string; icon: string | null } }) {
  if (page.icon) return <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center text-sm leading-none">{page.icon}</span>;
  const Icon = page.kind === "database" ? Database : FileText;
  return <Icon size={16} strokeWidth={1.5} aria-hidden className="mx-0.5 shrink-0 text-muted-foreground" />;
}

type DropPos = "before" | "after" | "inside";

function Tree({
  space, tree, parentId, depth, selectedId, open, toggle, favIds, onChanged, drag, setDrag, drop, setDrop, menuFor, renaming, setRenaming, createChild,
}: {
  space: SpaceRef; tree: SpaceTree; parentId: string | null; depth: number; selectedId: string | null;
  open: Set<string>; toggle: (id: string) => void; favIds: Set<string>; onChanged: () => void;
  drag: string | null; setDrag: (id: string | null) => void;
  drop: { id: string; pos: DropPos } | null; setDrop: (d: { id: string; pos: DropPos } | null) => void;
  menuFor: (page: PageNode, el: HTMLElement) => void;
  renaming: string | null; setRenaming: (id: string | null) => void;
  createChild: (parentId: string) => void;
}) {
  const children = tree.pages.filter((p) => p.parentId === parentId).sort((a, b) => a.position - b.position);
  if (children.length === 0) {
    return depth > 0 ? <p style={{ paddingLeft: 12 + depth * 14 }} className="h-7 text-xs leading-7 text-muted-foreground">{t("side.noSubpages")}</p> : null;
  }

  function descendants(id: string, acc = new Set<string>()): Set<string> {
    for (const p of tree.pages) if (p.parentId === id && !acc.has(p.id)) { acc.add(p.id); descendants(p.id, acc); }
    return acc;
  }

  async function performDrop(target: PageNode, pos: DropPos) {
    if (!drag || drag === target.id) return;
    if (descendants(drag).has(target.id)) return;
    let body: { parentId: string | null; beforeId: string | null };
    if (pos === "inside") body = { parentId: target.id, beforeId: null };
    else {
      const siblings = tree.pages.filter((p) => p.parentId === target.parentId && p.id !== drag).sort((a, b) => a.position - b.position);
      const at = siblings.findIndex((p) => p.id === target.id);
      body = { parentId: target.parentId, beforeId: pos === "before" ? target.id : (siblings[at + 1]?.id ?? null) };
    }
    const res = await api("POST", `/kb/pages/${drag}/move`, body);
    if (!res.ok) return void showToast({ message: t("side.moveFailed"), tone: "error" });
    if (pos === "inside") {
      const o = readSet("sg:tree-open");
      o.add(target.id);
      writeSet("sg:tree-open", o);
    }
    onChanged();
    notifyTreeChanged();
  }

  return (
    <ul role={depth === 0 ? "tree" : "group"} className="flex flex-col">
      {children.map((p) => {
        const hasChildren = tree.pages.some((c) => c.parentId === p.id);
        const expanded = open.has(p.id);
        const active = selectedId === p.id;
        const isDrop = drop?.id === p.id ? drop.pos : null;
        return (
          <li key={p.id} role="treeitem" aria-expanded={p.kind === "page" ? expanded : undefined} aria-selected={active}>
            <div
              draggable={tree.canEdit && renaming !== p.id}
              onDragStart={(e: DragEvent) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.id); setDrag(p.id); }}
              onDragEnd={() => { setDrag(null); setDrop(null); }}
              onDragOver={(e: DragEvent) => {
                if (!drag || drag === p.id || descendants(drag).has(p.id)) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                const pos: DropPos = p.kind === "page" && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after";
                if (drop?.id !== p.id || drop.pos !== pos) setDrop({ id: p.id, pos });
              }}
              onDrop={(e: DragEvent) => { e.preventDefault(); const pos = isDrop ?? "inside"; setDrop(null); void performDrop(p, pos); setDrag(null); }}
              style={{ paddingLeft: 4 + depth * 14 }}
              className={`group relative flex h-7 items-center gap-0.5 rounded-md pr-1 ${active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent"} ${drag === p.id ? "opacity-50" : ""} ${isDrop === "inside" ? "ring-2 ring-ring" : ""}`}
            >
              {isDrop === "before" && <span aria-hidden className="absolute -top-px left-2 right-1 h-0.5 rounded bg-primary" />}
              {isDrop === "after" && <span aria-hidden className="absolute -bottom-px left-2 right-1 h-0.5 rounded bg-primary" />}
              <button
                type="button"
                aria-label={expanded ? t("nav.collapse") : t("nav.expand")}
                onClick={() => toggle(p.id)}
                disabled={p.kind !== "page"}
                className={`${iconBtn} ${p.kind !== "page" ? "invisible" : ""}`}
              >
                <ChevronRight size={14} aria-hidden className={`transition-transform duration-120 ease-out ${expanded ? "rotate-90" : ""}`} />
              </button>
              <PageIcon page={p} />
              {renaming === p.id ? (
                <input
                  autoFocus
                  defaultValue={p.title}
                  aria-label={t("kb.titlePlaceholder")}
                  maxLength={200}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={async (e) => {
                    const title = e.currentTarget.value.trim();
                    setRenaming(null);
                    if (title !== p.title) { await api("PATCH", `/kb/pages/${p.id}`, { title }); onChanged(); notifyTreeChanged(); }
                  }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setRenaming(null); }}
                  className="min-w-0 flex-1 rounded-sm bg-background px-1 text-sm outline-none ring-1 ring-ring"
                />
              ) : (
                <a
                  href={`/kb/${p.id}`}
                  onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(`/kb/${p.id}`); }}
                  className={`min-w-0 flex-1 truncate text-sm ${focus} rounded-sm`}
                  title={p.title || t("kb.untitled")}
                >
                  {p.title || <span className="text-muted-foreground">{t("kb.untitled")}</span>}
                </a>
              )}
              {favIds.has(p.id) && <Star size={12} aria-label={t("side.favorite")} className="shrink-0 fill-current text-muted-foreground" />}
              <span className="flex shrink-0 items-center opacity-0 focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                <button type="button" aria-label={t("side.more")} title={t("side.more")} aria-haspopup="menu" onClick={(e) => menuFor(p, e.currentTarget)} className={iconBtn}>
                  <MoreHorizontal size={16} aria-hidden />
                </button>
                {tree.canEdit && p.kind === "page" && (
                  <button type="button" aria-label={t("kb.newSubpageIn", { title: p.title || t("kb.untitled") })} title={t("kb.newSubpage")} onClick={() => createChild(p.id)} className={iconBtn}>
                    <Plus size={16} aria-hidden />
                  </button>
                )}
              </span>
            </div>
            {expanded && p.kind === "page" && (
              <Tree space={space} tree={tree} parentId={p.id} depth={depth + 1} selectedId={selectedId} open={open} toggle={toggle} favIds={favIds} onChanged={onChanged}
                drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={menuFor} renaming={renaming} setRenaming={setRenaming} createChild={createChild} />
            )}
            {hasChildren && !expanded && null}
          </li>
        );
      })}
    </ul>
  );
}

function TrashPopover({ anchor, spaces, trees, onClose, onChanged }: { anchor: HTMLElement | null; spaces: SpaceRef[]; trees: Record<string, SpaceTree>; onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<{ id: string; title: string; kind: string; icon: string | null; spaceName: string }[] | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; title: string } | null>(null);
  const editable = spaces.filter((s) => trees[s.id]?.canEdit);

  const load = useCallback(async () => {
    const all = await Promise.all(
      editable.map(async (s) => {
        const r = await api<{ pages: { id: string; title: string; kind: string; icon: string | null }[] }>("GET", `/kb/spaces/${s.id}/trash`);
        return r.ok ? r.data.pages.map((p) => ({ ...p, spaceName: s.kind === "team" ? t("kb.team") : (s.name ?? "") })) : [];
      }),
    );
    setItems(all.flat());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces, trees]);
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

export function PageSidebar() {
  const { spaces, trees, favorites, loaded, reload } = useKbTree();
  const path = usePath();
  const search = useSearch();
  const selectedId = match("/kb/:pageId", path)?.pageId ?? (path.endsWith("/kb") ? search.get("page") : null);
  const [open, setOpen] = useState<Set<string>>(() => readSet("sg:tree-open"));
  const [closedSpaces, setClosedSpaces] = useState<Set<string>>(() => readSet("sg:tree-closed-spaces"));
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ page: PageNode; el: HTMLElement } | null>(null);
  const [trashEl, setTrashEl] = useState<HTMLElement | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  // 目前頁面的祖先自動展開。
  useEffect(() => {
    if (!selectedId) return;
    const all = Object.values(trees).flatMap((tr) => tr.pages);
    const byId = new Map(all.map((p) => [p.id, p]));
    const next = new Set(open);
    let changed = false;
    for (let cur = byId.get(selectedId)?.parentId; cur; cur = byId.get(cur)?.parentId) {
      if (!next.has(cur)) { next.add(cur); changed = true; }
    }
    if (changed) { setOpen(next); writeSet("sg:tree-open", next); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, trees]);

  const toggle = (id: string) => {
    const next = new Set(open);
    next.has(id) ? next.delete(id) : next.add(id);
    setOpen(next);
    writeSet("sg:tree-open", next);
  };
  const toggleSpace = (id: string) => {
    const next = new Set(closedSpaces);
    next.has(id) ? next.delete(id) : next.add(id);
    setClosedSpaces(next);
    writeSet("sg:tree-closed-spaces", next);
  };

  async function createPage(spaceId: string, parentId: string | null) {
    const res = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/pages`, { title: "", ...(parentId ? { parentId } : {}) });
    if (!res.ok) return void showToast({ message: t("side.createFailed"), tone: "error" });
    if (parentId) { const next = new Set(open); next.add(parentId); setOpen(next); writeSet("sg:tree-open", next); }
    await reload();
    notifyTreeChanged();
    navigate(`/kb/${res.data.id}`);
  }

  async function trashPage(page: PageNode) {
    const res = await api("DELETE", `/kb/pages/${page.id}`);
    if (!res.ok) return void showToast({ message: t("side.trashFailed"), tone: "error" });
    await reload();
    notifyTreeChanged();
    if (selectedId === page.id) navigate("/kb");
    showToast({
      message: t("side.trashed", { title: page.title || t("kb.untitled") }),
      action: { label: t("db.undo"), run: async () => { await api("POST", `/kb/pages/${page.id}/restore`); await reload(); notifyTreeChanged(); } },
    });
  }

  const spaceOf = (page: PageNode) => spaces.find((s) => trees[s.id]?.pages.some((p) => p.id === page.id));
  const menuSpace = menu ? spaceOf(menu.page) : undefined;
  const menuCanEdit = menuSpace ? trees[menuSpace.id]!.canEdit : false;

  if (!loaded) return null;
  const teamSpace = spaces.find((s) => s.kind === "team");

  return (
    <div className="mt-2 flex flex-col gap-0.5">
      {favorites.length > 0 && (
        <section aria-label={t("side.favorites")} className="mb-1 flex flex-col">
          <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("side.favorites")}</h2>
          <ul>
            {favorites.map((f) => (
              <li key={f.id}>
                <a
                  href={`/kb/${f.id}`}
                  aria-current={selectedId === f.id ? "page" : undefined}
                  onClick={(e) => { if (e.metaKey || e.ctrlKey || e.button !== 0) return; e.preventDefault(); navigate(`/kb/${f.id}`); }}
                  className={`flex h-7 items-center gap-1 rounded-md px-2 text-sm hover:bg-sidebar-accent ${focus} ${selectedId === f.id ? "bg-sidebar-accent font-medium" : ""}`}
                >
                  <PageIcon page={f} />
                  <span className="truncate">{f.title || t("kb.untitled")}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {spaces.map((s) => {
        const tree = trees[s.id];
        if (!tree) return null;
        const label = s.kind === "team" ? t("kb.team") : (s.name ?? "");
        const closed = closedSpaces.has(s.id);
        // 沒有頁面的專案空間不佔位置。
        if (s.kind === "project" && tree.pages.length === 0) return null;
        return (
          <section key={s.id} aria-label={label} className="flex flex-col">
            <div className="group flex h-7 items-center rounded-md pr-1 hover:bg-sidebar-accent">
              <button type="button" onClick={() => toggleSpace(s.id)} aria-expanded={!closed} className={`flex min-w-0 flex-1 items-center gap-1 px-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground ${focus} rounded-md`}>
                <ChevronRight size={12} aria-hidden className={`shrink-0 transition-transform duration-120 ease-out ${closed ? "" : "rotate-90"}`} />
                <span className="truncate">{label}</span>
              </button>
              {tree.canEdit && (
                <button type="button" aria-label={t("kb.newPage")} title={t("kb.newPage")} onClick={() => void createPage(s.id, null)} className={`${iconBtn} opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100`}>
                  <Plus size={16} aria-hidden />
                </button>
              )}
            </div>
            {!closed && (
              <>
                <Tree space={s} tree={tree} parentId={null} depth={0} selectedId={selectedId} open={open} toggle={toggle} favIds={favIds} onChanged={reload}
                  drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={(page, el) => setMenu({ page, el })} renaming={renaming} setRenaming={setRenaming}
                  createChild={(pid) => void createPage(s.id, pid)} />
                {tree.pages.length === 0 && s.kind === "team" && <p className="px-2 py-1 text-xs text-muted-foreground">{t("side.empty")}</p>}
              </>
            )}
          </section>
        );
      })}

      <div className="mt-1 flex flex-col gap-0.5">
        {teamSpace && trees[teamSpace.id]?.canEdit && (
          <button type="button" onClick={() => void createPage(teamSpace.id, null)} className={`flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground ${focus}`}>
            <Plus size={16} aria-hidden /> {t("kb.newPage")}
          </button>
        )}
        <button type="button" ref={setTrashEl} aria-haspopup="dialog" onClick={() => setShowTrash((v) => !v)} className={`flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground ${focus}`}>
          <Trash2 size={16} aria-hidden /> {t("side.trash")}
        </button>
      </div>

      {menu && (
        <Popover anchor={menu.el} open onClose={() => setMenu(null)} width={220} label={t("side.more")}>
          <MenuItem
            icon={favIds.has(menu.page.id) ? <StarOff size={16} /> : <Star size={16} />}
            onClick={async () => { const m = menu.page; setMenu(null); await api(favIds.has(m.id) ? "DELETE" : "POST", `/kb/pages/${m.id}/favorite`); await reload(); }}
          >
            {favIds.has(menu.page.id) ? t("side.unfavorite") : t("side.addFavorite")}
          </MenuItem>
          <MenuItem icon={<Link2 size={16} />} onClick={() => { const url = `${window.location.origin}/kb/${menu.page.id}`; setMenu(null); void navigator.clipboard?.writeText(url).then(() => showToast({ message: t("side.linkCopied") })); }}>{t("side.copyLink")}</MenuItem>
          {menuCanEdit && (
            <>
              <MenuItem icon={<SquarePen size={16} />} onClick={() => { setRenaming(menu.page.id); setMenu(null); }}>{t("side.rename")}</MenuItem>
              {menu.page.kind === "page" && (
                <MenuItem icon={<Copy size={16} />} onClick={async () => { const m = menu.page; setMenu(null); const r = await api<{ id: string }>("POST", `/kb/pages/${m.id}/duplicate`); if (r.ok) { await reload(); notifyTreeChanged(); navigate(`/kb/${r.data.id}`); } }}>{t("side.duplicate")}</MenuItem>
              )}
              <MenuSeparator />
              <MenuItem danger icon={<Trash2 size={16} />} onClick={() => { const m = menu.page; setMenu(null); void trashPage(m); }}>{t("side.moveToTrash")}</MenuItem>
            </>
          )}
        </Popover>
      )}
      {showTrash && <TrashPopover anchor={trashEl} spaces={spaces} trees={trees} onClose={() => setShowTrash(false)} onChanged={reload} />}
    </div>
  );
}

export type { ApiError };
