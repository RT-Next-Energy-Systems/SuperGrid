// 知識庫頁面樹（KB-31、KB-32、KB-38）：團隊知識（側邊欄、總覽）與專案知識（專案的知識庫分頁、側邊欄、總覽）
// 共用同一組元件與邏輯：展開與收合（記住狀態）、拖曳排序與移階層、行內改名、⋯選單、新增頁面與資料庫、垃圾桶復原。
// 沒有資料夾；任何頁面都可以有無限層子頁面。團隊空間最上層是部門，部門由「設定 › 部門」管理，這裡不能新增、改名或刪除。
import { type DragEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { geo, InlineRename } from "@kit/UI";
import { copyText } from "../../lib/clipboard";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { notifyTreeChanged, onTreeChanged } from "../../lib/tree-events";
import { G } from "./glyphs";
import { MenuItem, MenuSeparator, Popover } from "./Popover";
import { ExpandChevron, Reveal } from "./Reveal";
import { Link } from "./ui";
import { ImportDrawer, LinkDrawer } from "../../pages/kb/ImportLink";

export interface TreeSpace {
  id: string;
  kind: "team" | "project";
  projectId: string | null;
  name: string | null;
}
export interface PageNode {
  id: string;
  title: string;
  kind: "page" | "department" | "database";
  icon: string | null;
  /** 頁面封面（KB-46）：專案知識庫的頁面卡片用（Issue #70）。 */
  cover?: string | null;
  /** KB-43、KB-44：鎖定與單頁權限的標示。 */
  locked?: boolean;
  restricted?: "private" | "read" | "custom" | null;
  parentId: string | null;
  position: number;
  updatedAt?: string;
}
export interface Fav {
  id: string;
  title: string;
  kind: string;
  icon: string | null;
}
export interface SpaceTreeData {
  canEdit: boolean;
  pages: PageNode[];
}

export const focusRing = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const iconBtn = `hit-ext inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground touch-compact pointer-coarse:h-11 pointer-coarse:w-9 ${focusRing}`;

export function readSet(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function writeSet(key: string, v: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...v]));
  } catch {
    /* 無痕模式 */
  }
}

/** 全部空間與最愛（側邊欄、總覽用）。頁面樹變動或視窗取得焦點時重新載入。 */
export function useKbData() {
  const [spaces, setSpaces] = useState<TreeSpace[]>([]);
  const [trees, setTrees] = useState<Record<string, SpaceTreeData>>({});
  const [favorites, setFavorites] = useState<Fav[]>([]);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const id = ++seq.current;
    const sp = await api<{ spaces: TreeSpace[] }>("GET", "/kb/spaces");
    if (!sp.ok || id !== seq.current) return;
    const [pages, favs] = await Promise.all([
      Promise.all(sp.data.spaces.map(async (s) => [s.id, await api<SpaceTreeData>("GET", `/kb/spaces/${s.id}/pages`)] as const)),
      api<{ favorites: Fav[] }>("GET", "/kb/favorites"),
    ]);
    if (id !== seq.current) return;
    setSpaces(sp.data.spaces);
    setTrees(Object.fromEntries(pages.filter(([, r]) => r.ok).map(([sid, r]) => [sid, (r as { ok: true; data: SpaceTreeData }).data])));
    setFavorites(favs.ok ? favs.data.favorites : []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    const off = onTreeChanged(() => void load());
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      off();
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  return { spaces, trees, favorites, loaded, reload: load };
}

/** 單一空間的頁面樹與最愛（專案知識庫分頁用）。 */
export function useSpaceData(space: TreeSpace | null) {
  const { spaces, trees, favorites, loaded, reload } = useKbData();
  const tree = space ? (trees[space.id] ?? null) : null;
  return { tree, favorites, loaded, reload, spaces };
}

export function PageIcon({ page }: { page: { kind: string; icon: string | null } }) {
  if (page.icon) return <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center text-sm leading-none">{page.icon}</span>;
  const Icon = page.kind === "database" ? G.database : page.kind === "department" ? G.department : G.page;
  return <Icon size={16} strokeWidth={1.5} aria-hidden className="mx-0.5 shrink-0 text-muted-foreground" />;
}

/** 新增頁面或資料庫；成功後回傳新頁面的 id。團隊空間一律要指定父頁面（部門或頁面）。 */
export async function createIn(spaceId: string, parentId: string | null, kind: "page" | "database") {
  const path = kind === "page" ? `/kb/spaces/${spaceId}/pages` : `/kb/spaces/${spaceId}/databases`;
  const res = await api<{ id: string }>("POST", path, { title: "", ...(parentId ? { parentId } : {}) });
  if (!res.ok) {
    showToast({ message: t("side.createFailed"), tone: "error" });
    return null;
  }
  notifyTreeChanged();
  return res.data.id;
}

/** 頁面的共用動作：最愛、複製連結、建立副本、移至垃圾桶（可復原）、移動至。 */
export function usePageActions(hrefFor: (id: string) => string, afterChange: () => void | Promise<void>) {
  const changed = async () => {
    await afterChange();
    notifyTreeChanged();
  };
  return {
    async toggleFavorite(id: string, isFav: boolean) {
      await api(isFav ? "DELETE" : "POST", `/kb/pages/${id}/favorite`);
      await changed();
    },
    copyLink(id: string) {
      const url = `${window.location.origin}${hrefFor(id)}`;
      void copyText(url).then((ok) => ok && showToast({ message: t("side.linkCopied") }));
    },
    async duplicate(id: string) {
      const r = await api<{ id: string }>("POST", `/kb/pages/${id}/duplicate`);
      if (!r.ok) return showToast({ message: t("side.createFailed"), tone: "error" });
      await changed();
      navigate(hrefFor(r.data.id));
    },
    async trash(page: { id: string; title: string }, after?: () => void) {
      const res = await api("DELETE", `/kb/pages/${page.id}`);
      if (!res.ok) return void showToast({ message: t("side.trashFailed"), tone: "error" });
      // 先離開（導向別處）再重新整理樹，頁面才不會在刪除後的瞬間閃出「找不到資料」。
      after?.();
      await changed();
      showToast({
        message: t("side.trashed", { title: page.title || t("kb.untitled") }),
        action: {
          label: t("db.undo"),
          run: async () => {
            await api("POST", `/kb/pages/${page.id}/restore`);
            await changed();
          },
        },
      });
    },
    async moveTo(id: string, parentId: string | null) {
      const res = await api("POST", `/kb/pages/${id}/move`, { parentId, beforeId: null });
      if (!res.ok) return void showToast({ message: t("side.moveFailed"), tone: "error" });
      await changed();
    },
  };
}

/** 「移動至」：列出可以放進去的頁面（不含自己與自己的子頁面）。 */
export function MoveToPopover({
  anchor,
  space,
  tree,
  page,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  space: TreeSpace;
  tree: SpaceTreeData;
  page: { id: string };
  onPick: (parentId: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const blocked = useMemo(() => {
    const set = new Set([page.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of tree.pages) if (p.parentId && set.has(p.parentId) && !set.has(p.id)) (set.add(p.id), (grew = true));
    }
    return set;
  }, [tree, page.id]);
  const byId = useMemo(() => new Map(tree.pages.map((p) => [p.id, p])), [tree]);
  const pathOf = (p: PageNode) => {
    const parts: string[] = [];
    for (let cur = p.parentId ? byId.get(p.parentId) : undefined; cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) parts.unshift(cur.title || t("kb.untitled"));
    return parts.join(" / ");
  };
  const options = tree.pages
    .filter((p) => (p.kind === "page" || p.kind === "department") && !blocked.has(p.id))
    .filter((p) => (p.title || t("kb.untitled")).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover anchor={anchor} open onClose={onClose} width={260} label={t("page.moveTo")}>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("page.moveToSearch")}
        aria-label={t("page.moveToSearch")}
        className="mb-1 h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {space.kind === "project" && q === "" && (
        <MenuItem icon={<G.project size={16} />} onClick={() => onPick(null)}>
          {space.name ?? t("kb.moveRoot")}
        </MenuItem>
      )}
      {options.map((p) => (
        <MenuItem key={p.id} icon={<PageIcon page={p} />} onClick={() => onPick(p.id)} trailing={pathOf(p) ? <span className="max-w-24 truncate text-xs text-muted-foreground">{pathOf(p)}</span> : undefined}>
          {p.title || t("kb.untitled")}
        </MenuItem>
      ))}
      {options.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">{t("kb.noMatch")}</p>}
    </Popover>
  );
}

type DropPos = "before" | "after" | "inside";

/** 可摺疊的分組列（專案名、團隊知識）：箭頭、圖示、名稱，游標移上去出現「＋」（頁面或資料庫）。 */
export function GroupRow({
  label,
  glyph,
  href,
  open,
  onToggle,
  onAdd,
  addLabel,
  children,
  size = "compact",
}: {
  label: string;
  glyph: "project" | "department" | "kb";
  href?: string;
  open: boolean;
  onToggle: () => void;
  onAdd?: (anchor: HTMLElement) => void;
  /** 「＋」直接執行（不開選單）時的標籤，例如團隊知識的「新增分類」；沒給時「＋」開新增選單。 */
  addLabel?: string;
  children?: ReactNode;
  size?: "compact" | "roomy";
}) {
  const Icon = G[glyph];
  const rowH = size === "roomy" ? "h-9" : "h-7";
  return (
    <div className={`group flex items-center rounded-md hover:bg-sidebar-accent ${rowH} pointer-coarse:h-11`}>
      {href ? (
        <>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={t(open ? "nav.collapseItem" : "nav.expandItem", { title: label })}
            className={`hit-ext ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent ${focusRing}`}
          >
            <ExpandChevron open={open} size={14} />
          </button>
          <Link href={href} className={`flex min-w-0 flex-1 items-center gap-1 px-1 text-left text-sm ${rowH} pointer-coarse:h-11 ${focusRing} rounded-md`}>
            <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
          </Link>
        </>
      ) : (
        <button type="button" onClick={onToggle} aria-expanded={open} className={`flex min-w-0 flex-1 items-center gap-1 px-1 text-left text-sm ${rowH} pointer-coarse:h-11 ${focusRing} rounded-md`}>
          <span className="inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground">
            <ExpandChevron open={open} size={14} />
          </span>
          <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
          <span className="truncate">{label}</span>
        </button>
      )}
      {children}
      {onAdd && (
        <button type="button" aria-label={addLabel ?? t("kb.newPage")} title={addLabel ?? t("kb.newPage")} aria-haspopup={addLabel ? undefined : "menu"} onClick={(e) => onAdd(e.currentTarget)} className={`${iconBtn} mr-1 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100`}>
          <G.add size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

function Rows({
  space, tree, parentId, depth, selectedId, open, toggle, expand, favIds, hrefFor, onChanged, drag, setDrag, drop, setDrop, menuFor, renaming, setRenaming, createChild, roomy,
}: {
  space: TreeSpace; tree: SpaceTreeData; parentId: string | null; depth: number; selectedId: string | null;
  open: Set<string>; toggle: (id: string) => void; expand: (id: string | null) => void; favIds: Set<string>; hrefFor: (id: string) => string; onChanged: () => void;
  drag: string | null; setDrag: (id: string | null) => void;
  drop: { id: string; pos: DropPos } | null; setDrop: (d: { id: string; pos: DropPos } | null) => void;
  menuFor: (page: PageNode, el: HTMLElement) => void;
  renaming: string | null; setRenaming: (id: string | null) => void;
  createChild: (parentId: string, el: HTMLElement) => void;
  roomy: boolean;
}) {
  const children = tree.pages.filter((p) => p.parentId === parentId).sort((a, b) => a.position - b.position);
  if (children.length === 0) {
    return depth > 0 ? <p style={geo({ indent: 12 + depth * 14 })} className="ui-geo-indent h-7 text-xs leading-7 text-muted-foreground">{t("side.noSubpages")}</p> : null;
  }

  function descendants(id: string, acc = new Set<string>()): Set<string> {
    for (const p of tree.pages) if (p.parentId === id && !acc.has(p.id)) (acc.add(p.id), descendants(p.id, acc));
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
    if (pos === "inside") expand(target.id);
    onChanged();
    notifyTreeChanged();
  }

  // 觸控裝置的按鈕至少 40px（index.css）：列也要夠高，不然相鄰列的按鈕會互相重疊。
  const rowH = roomy ? "h-9 pointer-coarse:h-11" : "h-7 pointer-coarse:h-11";
  return (
    <ul role={depth === 0 ? "tree" : "group"} className="flex flex-col">
      {children.map((p) => {
        // 部門與一般頁面都可展開（空的會顯示「沒有子頁面」）；資料庫不能有子頁面。
        const canExpand = p.kind === "department" || p.kind === "page";
        const expanded = open.has(p.id);
        const active = selectedId === p.id;
        const isDrop = drop?.id === p.id ? drop.pos : null;
        const draggedDept = drag ? tree.pages.find((x) => x.id === drag)?.kind === "department" : false;
        return (
          <li key={p.id} role="treeitem" aria-expanded={canExpand ? expanded : undefined} aria-selected={active}>
            <div
              draggable={tree.canEdit && renaming !== p.id && p.kind !== "department"}
              onDragStart={(e: DragEvent) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", p.id);
                setDrag(p.id);
              }}
              onDragEnd={() => (setDrag(null), setDrop(null))}
              onDragOver={(e: DragEvent) => {
                if (!drag || drag === p.id || descendants(drag).has(p.id) || draggedDept) return;
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                let pos: DropPos = (p.kind === "page" || p.kind === "department") && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after";
                // 團隊空間最上層只能放部門：不能排到部門之間。
                if (space.kind === "team" && p.kind === "department") pos = "inside";
                e.preventDefault();
                if (drop?.id !== p.id || drop.pos !== pos) setDrop({ id: p.id, pos });
              }}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                const pos = isDrop ?? "inside";
                setDrop(null);
                void performDrop(p, pos);
                setDrag(null);
              }}
              style={geo({ indent: 4 + depth * (roomy ? 20 : 14) })}
              className={`ui-geo-indent group relative flex ${rowH} items-center gap-0.5 rounded-md pr-1 ${active ? "nav-active" : "text-sidebar-foreground hover:bg-sidebar-accent"} ${drag === p.id ? "opacity-50" : ""} ${isDrop === "inside" ? "ring-2 ring-ring" : ""}`}
            >
              {isDrop === "before" && <span aria-hidden className="absolute -top-px left-2 right-1 h-0.5 rounded bg-primary" />}
              {isDrop === "after" && <span aria-hidden className="absolute -bottom-px left-2 right-1 h-0.5 rounded bg-primary" />}
              <button
                type="button"
                aria-label={t(expanded ? "nav.collapseItem" : "nav.expandItem", { title: p.title || t("kb.untitled") })}
                aria-expanded={canExpand ? expanded : undefined}
                onClick={() => toggle(p.id)}
                disabled={!canExpand}
                tabIndex={canExpand ? 0 : -1}
                aria-hidden={!canExpand}
                className={`${iconBtn} ${canExpand ? "" : "invisible"}`}
              >
                <ExpandChevron open={expanded} size={14} />
              </button>
              <PageIcon page={p} />
              {renaming === p.id ? (
                <InlineRename
                  value={p.title}
                  aria-label={t("kb.titlePlaceholder")}
                  placeholder={t("kb.titlePlaceholder")}
                  maxLength={200}
                  editing
                  onEditingChange={(editing) => !editing && setRenaming(null)}
                  onSave={async (title) => {
                    await api("PATCH", `/kb/pages/${p.id}`, { title });
                    onChanged();
                    notifyTreeChanged();
                  }}
                  className="flex-1"
                />
              ) : (
                <a
                  href={hrefFor(p.id)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(hrefFor(p.id));
                  }}
                  // 連結撐滿整列高度（觸控裝置的列是 44px），點列上任何位置都能開頁，不只是文字那一行。
                  className={`flex min-w-0 flex-1 items-center self-stretch text-sm ${focusRing} rounded-sm`}
                  title={p.title || t("kb.untitled")}
                >
                  <span className="min-w-0 truncate">{p.title || <span className="text-muted-foreground">{t("kb.untitled")}</span>}</span>
                </a>
              )}
              {favIds.has(p.id) && <G.favorite size={12} aria-label={t("side.favorite")} className="shrink-0 fill-current text-muted-foreground" />}
              {p.locked && <G.lock size={12} aria-label={t("kb.locked")} className="shrink-0 text-muted-foreground" />}
              {p.restricted && <G.person size={12} aria-label={t(`kb.access.mode.${p.restricted}`)} className="shrink-0 text-muted-foreground" />}
              <span className="flex shrink-0 items-center opacity-0 focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                {p.kind !== "department" && (
                  <button type="button" aria-label={t("side.more")} title={t("side.more")} aria-haspopup="menu" onClick={(e) => menuFor(p, e.currentTarget)} className={iconBtn}>
                    <G.more size={16} aria-hidden />
                  </button>
                )}
                {tree.canEdit && (p.kind === "page" || p.kind === "department") && (
                  <button type="button" aria-label={t("kb.newSubpageIn", { title: p.title || t("kb.untitled") })} title={t("kb.newSubpage")} aria-haspopup="menu" onClick={(e) => createChild(p.id, e.currentTarget)} className={iconBtn}>
                    <G.add size={16} aria-hidden />
                  </button>
                )}
              </span>
            </div>
            {canExpand && (
              <Reveal open={expanded}>
                <Rows space={space} tree={tree} parentId={p.id} depth={depth + 1} selectedId={selectedId} open={open} toggle={toggle} expand={expand} favIds={favIds} hrefFor={hrefFor} onChanged={onChanged}
                  drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={menuFor} renaming={renaming} setRenaming={setRenaming} createChild={createChild} roomy={roomy} />
              </Reveal>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** 「新增頁面／新增資料庫」選單；選了就建立並跳到新頁面。 */
export function AddMenu({ anchor, spaceId, spaceKind = "team", parentId, onClose, hrefFor, onCreated }: { anchor: HTMLElement; spaceId: string; /** 匯入 repo 的 Markdown 只有專案空間可用。 */ spaceKind?: TreeSpace["kind"]; parentId: string | null; onClose: () => void; hrefFor: (id: string) => string; onCreated?: (parentId: string | null) => void }) {
  // 匯入與連結（KB-54、KB-55）是兩個抽屜：選單關閉後抽屜才開，所以狀態放在這裡，抽屜關閉才通知外層卸載。
  const [panel, setPanel] = useState<"import" | "github" | "link" | null>(null);
  if (panel === "import") return <ImportDrawer spaceId={spaceId} spaceKind={spaceKind} parentId={parentId} hrefFor={hrefFor} onClose={onClose} />;
  if (panel === "github") return <ImportDrawer spaceId={spaceId} spaceKind={spaceKind} parentId={parentId} hrefFor={hrefFor} onClose={onClose} initialSource="repo" />;
  if (panel === "link") return <LinkDrawer spaceId={spaceId} parentId={parentId} hrefFor={hrefFor} onClose={onClose} />;
  async function go(kind: "page" | "database") {
    onClose();
    const id = await createIn(spaceId, parentId, kind);
    if (!id) return;
    onCreated?.(parentId);
    navigate(hrefFor(id));
  }
  return (
    <Popover anchor={anchor} open onClose={onClose} width={200} label={t("kb.newPage")}>
      <MenuItem icon={<G.page size={16} />} onClick={() => void go("page")}>{t("kb.newPage")}</MenuItem>
      <MenuItem icon={<G.database size={16} />} onClick={() => void go("database")}>{t("db.newDatabase")}</MenuItem>
      <MenuSeparator />
      <MenuItem icon={<G.upload size={16} />} onClick={() => setPanel("import")}>{t("kb.import")}</MenuItem>
      {spaceKind === "project" && <MenuItem icon={<G.sync size={16} />} onClick={() => setPanel("github")}>{t("kb.syncGithub")}</MenuItem>}
      <MenuItem icon={<G.link size={16} />} onClick={() => setPanel("link")}>{t("kb.link")}</MenuItem>
    </Popover>
  );
}

/** 一個空間的頁面樹。團隊知識與專案知識都用它。 */
export function PageTree({
  space, tree, selectedId, hrefFor, favIds, reload, roomy = false,
}: {
  space: TreeSpace;
  tree: SpaceTreeData;
  selectedId: string | null;
  hrefFor: (id: string) => string;
  favIds: Set<string>;
  reload: () => void | Promise<void>;
  roomy?: boolean;
}) {
  const [open, setOpen] = useState<Set<string>>(() => readSet("sg:tree-open"));
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const [addMenu, setAddMenu] = useState<{ parentId: string; el: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ page: PageNode; el: HTMLElement } | null>(null);
  const [moveMenu, setMoveMenu] = useState<{ page: PageNode; el: HTMLElement } | null>(null);
  const actions = usePageActions(hrefFor, reload);

  // 目前頁面的祖先自動展開。
  useEffect(() => {
    if (!selectedId) return;
    const byId = new Map(tree.pages.map((p) => [p.id, p]));
    const next = new Set(readSet("sg:tree-open"));
    let changed = false;
    for (let cur = byId.get(selectedId)?.parentId; cur; cur = byId.get(cur)?.parentId) {
      if (!next.has(cur)) {
        next.add(cur);
        changed = true;
      }
    }
    if (changed) {
      setOpen(next);
      writeSet("sg:tree-open", next);
    }
  }, [selectedId, tree]);

  const toggle = (id: string) => {
    const next = new Set(open);
    next.has(id) ? next.delete(id) : next.add(id);
    setOpen(next);
    writeSet("sg:tree-open", next);
  };
  const expand = (id: string | null) => {
    if (!id) return;
    const next = new Set(open);
    next.add(id);
    setOpen(next);
    writeSet("sg:tree-open", next);
  };

  const menuPage = menu?.page;
  return (
    <>
      <Rows space={space} tree={tree} parentId={null} depth={0} selectedId={selectedId} open={open} toggle={toggle} expand={expand} favIds={favIds} hrefFor={hrefFor} onChanged={reload}
        drag={drag} setDrag={setDrag} drop={drop} setDrop={setDrop} menuFor={(page, el) => setMenu({ page, el })} renaming={renaming} setRenaming={setRenaming}
        createChild={(parentId, el) => setAddMenu({ parentId, el })} roomy={roomy} />
      {addMenu && <AddMenu anchor={addMenu.el} spaceId={space.id} spaceKind={space.kind} parentId={addMenu.parentId} hrefFor={hrefFor} onClose={() => setAddMenu(null)} onCreated={expand} />}
      {menu && menuPage && (
        <Popover anchor={menu.el} open onClose={() => setMenu(null)} width={220} label={t("side.more")}>
          <MenuItem
            icon={favIds.has(menuPage.id) ? <G.unfavorite size={16} /> : <G.favorite size={16} />}
            onClick={() => (setMenu(null), void actions.toggleFavorite(menuPage.id, favIds.has(menuPage.id)))}
          >
            {favIds.has(menuPage.id) ? t("side.unfavorite") : t("side.addFavorite")}
          </MenuItem>
          <MenuItem icon={<G.link size={16} />} onClick={() => (setMenu(null), actions.copyLink(menuPage.id))}>{t("side.copyLink")}</MenuItem>
          {tree.canEdit && (
            <>
              <MenuItem icon={<G.edit size={16} />} onClick={() => (setRenaming(menuPage.id), setMenu(null))}>{t("side.rename")}</MenuItem>
              <MenuItem icon={<G.move size={16} />} onClick={() => (setMoveMenu({ page: menuPage, el: menu.el }), setMenu(null))}>{t("page.moveTo")}</MenuItem>
              {menuPage.kind === "page" && <MenuItem icon={<G.duplicate size={16} />} onClick={() => (setMenu(null), void actions.duplicate(menuPage.id))}>{t("side.duplicate")}</MenuItem>}
              <MenuSeparator />
              <MenuItem danger icon={<G.remove size={16} />} onClick={() => (setMenu(null), void actions.trash(menuPage, () => { if (selectedId === menuPage.id) navigate(hrefFor("")); }))}>{t("side.moveToTrash")}</MenuItem>
            </>
          )}
        </Popover>
      )}
      {moveMenu && <MoveToPopover anchor={moveMenu.el} space={space} tree={tree} page={moveMenu.page} onClose={() => setMoveMenu(null)} onPick={(pid) => (setMoveMenu(null), expand(pid), void actions.moveTo(moveMenu.page.id, pid))} />}
    </>
  );
}
