// 側邊欄的頁面區（對齊 Notion 的左側頁面欄，KB-31、KB-32）：我的最愛、各空間的頁面樹、垃圾桶。
// 頁面樹：展開與收合（記住狀態）、游標移上去出現「⋯」與「+」、拖曳排序與放進其他頁面底下、行內改名。
import { BookOpen, Building2, ChevronRight, Copy, Database, FileText, Folder, FolderOpen, FolderPlus, Link2, MoreHorizontal, Plus, SquarePen, Star, StarOff, Trash2 } from "lucide-react";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { match, navigate, usePath, useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { notifyTreeChanged, onTreeChanged } from "../../lib/tree-events";
import { Link } from "./ui";
import { MenuItem, MenuSeparator, Popover } from "./Popover";

interface SpaceRef { id: string; kind: "team" | "project"; projectId: string | null; name: string | null }
interface PageNode { id: string; title: string; kind: "page" | "folder" | "department" | "database"; icon: string | null; parentId: string | null; position: number }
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

export function PageIcon({ page, open }: { page: { kind: string; icon: string | null }; open?: boolean }) {
  if (page.icon) return <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center text-sm leading-none">{page.icon}</span>;
  const Icon = page.kind === "database" ? Database : page.kind === "department" ? Building2 : page.kind === "folder" ? (open ? FolderOpen : Folder) : FileText;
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
  createChild: (parentId: string, el: HTMLElement) => void;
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
        // 沒有子頁面的頁面不顯示箭頭；資料夾一律可展開（空的會顯示「沒有子頁面」）。
        const canExpand = p.kind === "folder" || p.kind === "department" || (p.kind === "page" && hasChildren);
        const expanded = open.has(p.id);
        const active = selectedId === p.id;
        const isDrop = drop?.id === p.id ? drop.pos : null;
        return (
          <li key={p.id} role="treeitem" aria-expanded={p.kind !== "database" && (p.kind === "folder" || p.kind === "department" || hasChildren) ? expanded : undefined} aria-selected={active}>
            <div
              draggable={tree.canEdit && renaming !== p.id && p.kind !== "department"}
              onDragStart={(e: DragEvent) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.id); setDrag(p.id); }}
              onDragEnd={() => { setDrag(null); setDrop(null); }}
              onDragOver={(e: DragEvent) => {
                if (!drag || drag === p.id || descendants(drag).has(p.id)) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                const pos: DropPos = (p.kind === "page" || p.kind === "folder" || p.kind === "department") && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after";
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
                disabled={!canExpand}
                tabIndex={canExpand ? 0 : -1}
                aria-hidden={!canExpand}
                className={`${iconBtn} ${canExpand ? "" : "invisible"}`}
              >
                <ChevronRight size={14} aria-hidden className={`transition-transform duration-120 ease-out ${expanded ? "rotate-90" : ""}`} />
              </button>
              <PageIcon page={p} open={expanded} />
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
                  onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); if (p.kind === "folder" || p.kind === "department") toggle(p.id); else navigate(`/kb/${p.id}`); }}
                  className={`min-w-0 flex-1 truncate text-sm ${focus} rounded-sm`}
                  title={p.title || t("kb.untitled")}
                >
                  {p.title || <span className="text-muted-foreground">{t("kb.untitled")}</span>}
                </a>
              )}
              {favIds.has(p.id) && <Star size={12} aria-label={t("side.favorite")} className="shrink-0 fill-current text-muted-foreground" />}
              <span className="flex shrink-0 items-center opacity-0 focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                {p.kind !== "department" && (
                  <button type="button" aria-label={t("side.more")} title={t("side.more")} aria-haspopup="menu" onClick={(e) => menuFor(p, e.currentTarget)} className={iconBtn}>
                    <MoreHorizontal size={16} aria-hidden />
                  </button>
                )}
                {tree.canEdit && (p.kind === "page" || p.kind === "folder" || p.kind === "department") && (
                  <button type="button" aria-label={t("kb.newSubpageIn", { title: p.title || t("kb.untitled") })} title={t("kb.newSubpage")} aria-haspopup="menu" onClick={(e) => createChild(p.id, e.currentTarget)} className={iconBtn}>
                    <Plus size={16} aria-hidden />
                  </button>
                )}
              </span>
            </div>
            {expanded && p.kind !== "database" && (
              <Tree space={space} tree={tree} parentId={p.id} depth={depth + 1} selectedId={selectedId} open={open} toggle={toggle} favIds={favIds} onChanged={onChanged}
                drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={menuFor} renaming={renaming} setRenaming={setRenaming} createChild={createChild} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PageSidebar({ rail = false, onRepeat }: { rail?: boolean; onRepeat?: () => void }) {
  const { spaces, trees, favorites, loaded, reload } = useKbTree();
  const path = usePath();
  const search = useSearch();
  const selectedId = match("/kb/:pageId", path)?.pageId ?? (path.endsWith("/kb") ? search.get("page") : null);
  const [open, setOpen] = useState<Set<string>>(() => readSet("sg:tree-open"));
  const [closedSpaces, setClosedSpaces] = useState<Set<string>>(() => readSet("sg:tree-closed-spaces"));
  const [kbOpen, setKbOpen] = useState(() => !readSet("sg:kb-closed").has("1"));
  const toggleKb = () => {
    setKbOpen((v) => {
      writeSet("sg:kb-closed", v ? new Set(["1"]) : new Set());
      return !v;
    });
  };
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const [addMenu, setAddMenu] = useState<{ spaceId: string; parentId: string | null; el: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ page: PageNode; el: HTMLElement } | null>(null);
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

  async function createPage(spaceId: string, parentId: string | null, kind: "page" | "folder" = "page") {
    const res = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/pages`, { title: "", kind, ...(parentId ? { parentId } : {}) });
    if (!res.ok) return void showToast({ message: t("side.createFailed"), tone: "error" });
    if (parentId) { const next = new Set(open); next.add(parentId); setOpen(next); writeSet("sg:tree-open", next); }
    await reload();
    notifyTreeChanged();
    if (kind === "folder") setRenaming(res.data.id);
    else navigate(`/kb/${res.data.id}`);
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

  if (rail) {
    const active = path.startsWith("/kb");
    return (
      <Link
        href="/kb"
        aria-current={path === "/kb" ? "page" : undefined}
        title={t("nav.kb")}
        onClick={() => {
          if (active) onRepeat?.();
        }}
        className={`flex h-8 items-center justify-center rounded-md text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focus} ${active ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : ""}`}
      >
        <BookOpen size={16} aria-hidden />
        <span className="sr-only">{t("nav.kb")}</span>
      </Link>
    );
  }
  if (!loaded) return null;

  const teamSpace = spaces.find((s) => s.kind === "team");
  const projectSpaces = spaces.filter((s) => s.kind === "project" && (trees[s.id]?.pages.length || trees[s.id]?.canEdit));
  const treeFor = (s: SpaceRef, tree: SpaceTree) => (
    <Tree space={s} tree={tree} parentId={null} depth={0} selectedId={selectedId} open={open} toggle={toggle} favIds={favIds} onChanged={reload}
      drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={(page, el) => setMenu({ page, el })} renaming={renaming} setRenaming={setRenaming}
      createChild={(pid, el) => setAddMenu({ spaceId: s.id, parentId: pid, el })} />
  );
  const groupLabel = "flex h-7 min-w-0 flex-1 items-center px-2 text-left text-xs font-medium text-muted-foreground";
  const rowBtn = `flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focus}`;
  const addBtn = `${iconBtn} opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100`;

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center">
        <Link href="/kb" aria-current={path === "/kb" ? "page" : undefined} onClick={() => { if (path === "/kb") onRepeat?.(); }} className={`${rowBtn} flex-1 ${path === "/kb" ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : ""}`}>
          <BookOpen size={16} aria-hidden className="shrink-0" />
          {t("nav.kb")}
        </Link>
        <button
          type="button"
          onClick={toggleKb}
          aria-expanded={kbOpen}
          aria-label={kbOpen ? t("nav.collapse") : t("nav.expand")}
          className={`ml-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent ${focus}`}
        >
          <ChevronRight size={16} aria-hidden className={`transition-transform duration-120 ease-out ${kbOpen ? "rotate-90" : ""}`} />
        </button>
      </div>

      {kbOpen && (
        <div className="ml-4 flex flex-col gap-2 border-l border-sidebar-border pb-1 pl-1 pt-1">
          {favorites.length > 0 && (
            <section aria-label={t("side.favorites")} className="flex flex-col">
              <h2 className={groupLabel}>{t("side.favorites")}</h2>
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

          {teamSpace && trees[teamSpace.id] && (
            <section aria-label={t("kb.teamKnowledge")} className="flex flex-col">
              <div className="group flex h-7 items-center pr-1">
                <h2 className={groupLabel}>{t("kb.teamKnowledge")}</h2>
              </div>
              {treeFor(teamSpace, trees[teamSpace.id]!)}
              {trees[teamSpace.id]!.pages.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("dept.empty")}</p>}
            </section>
          )}

          {projectSpaces.length > 0 && (
            <section aria-label={t("kb.projectKnowledge")} className="flex flex-col">
              <h2 className={groupLabel}>{t("kb.projectKnowledge")}</h2>
              {projectSpaces.map((s) => {
                const tree = trees[s.id]!;
                const closed = closedSpaces.has(s.id);
                return (
                  <div key={s.id} className="flex flex-col">
                    <div className="group flex h-7 items-center rounded-md pr-1 hover:bg-sidebar-accent">
                      <button type="button" onClick={() => toggleSpace(s.id)} aria-expanded={!closed} className={`flex h-7 min-w-0 flex-1 items-center gap-1 px-1 text-left text-sm ${focus} rounded-md`}>
                        <span className="inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground">
                          <ChevronRight size={14} aria-hidden className={`transition-transform duration-120 ease-out ${closed ? "" : "rotate-90"}`} />
                        </span>
                        <span className="truncate">{s.name ?? ""}</span>
                      </button>
                      {tree.canEdit && (
                        <button type="button" aria-label={t("kb.newPage")} title={t("kb.newPage")} aria-haspopup="menu" onClick={(e) => setAddMenu({ spaceId: s.id, parentId: null, el: e.currentTarget })} className={addBtn}>
                          <Plus size={16} aria-hidden />
                        </button>
                      )}
                    </div>
                    {!closed && <div className="ml-2">{treeFor(s, tree)}</div>}
                  </div>
                );
              })}
            </section>
          )}

        </div>
      )}

      {addMenu && (
        <Popover anchor={addMenu.el} open onClose={() => setAddMenu(null)} width={200} label={t("kb.newPage")}>
          <MenuItem icon={<FileText size={16} />} onClick={() => { const a = addMenu; setAddMenu(null); void createPage(a.spaceId, a.parentId, "page"); }}>{t("kb.newPage")}</MenuItem>
          <MenuItem icon={<FolderPlus size={16} />} onClick={() => { const a = addMenu; setAddMenu(null); void createPage(a.spaceId, a.parentId, "folder"); }}>{t("kb.newFolder")}</MenuItem>
        </Popover>
      )}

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
    </div>
  );
}

export type { ApiError };
