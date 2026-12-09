// 知識庫的頁面檢視（KB-37，對齊 Notion、參考 Docmost）。用於 /kb/:pageId 與專案的知識庫分頁，兩處完全相同。
// 頂部列：左側可點擊的麵包屑（部門或專案／父頁面／目前頁面），右側是最後編輯、最愛、版本紀錄、「⋯」選單。
// 標題區：大圖示、無邊框大標題；空白頁可一鍵轉成資料庫（七種檢視）或按 / 插入區塊。
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { geo, Landmark, useScrollStrip } from "@kit/UI";
import { EmojiPicker } from "../../components/app/EmojiPicker";
import { G, viewGlyph } from "../../components/app/glyphs";
import { PageBar } from "../../components/app/PageBar";
import { MoveToPopover, type PageNode, PageIcon, usePageActions } from "../../components/app/PageTree";
import { MenuItem, MenuSearch, MenuSeparator, Popover } from "../../components/app/Popover";
import { Segmented } from "../../components/app/Segmented";
import { showToast } from "../../lib/toast";
import { copyText } from "../../lib/clipboard";
import { Drawer, ErrorText, Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { formatRelative } from "../../lib/format";
import { navigate } from "../../lib/router";
import { onTreeChanged } from "../../lib/tree-events";
import { useApi } from "../../lib/use-api";
import type { Editor } from "@tiptap/core";
import { type EditorPresence, KbEditor } from "./Editor";
import { CoverBanner, CoverPicker } from "./Cover";
import { PageAccessPanel } from "./PageAccessPanel";
import { countWords } from "../../lib/wordCount";
import { SaveTemplatePanel, TemplateStarter } from "./Templates";
import { VersionDiff } from "./VersionDiff";
import { EmptyState } from "../../components/app/StateView";
import { exportFileName, toMarkdown } from "./exportMarkdown";
import { OutlineButton, OutlineRail, useOutline } from "./OutlineRail";
import { SourceBanner } from "./SourceBanner";
import { titleEnterToBody } from "../../lib/keys";

// 資料庫的介面較大，只在開啟資料庫或列時才載入。
const DatabaseView = lazy(() => import("./database/DatabaseView").then((m) => ({ default: m.DatabaseView })));
const RowProperties = lazy(() => import("./database/RowPanel").then((m) => ({ default: m.RowProperties })));

interface PageDetail {
  id: string;
  title: string;
  spaceId: string;
  projectId: string | null;
  parentId: string | null;
  kind: "page" | "database" | "row" | "department";
  icon: string | null;
  databaseId: string | null;
  canEdit: boolean;
  /** KB-46：頁面外觀，每頁各自記住。 */
  cover: string | null;
  fullWidth: boolean;
  smallText: boolean;
  font?: "default" | "serif" | "mono";
  /** KB-43：頁面已鎖定；有編輯權限者可解鎖（canToggleLock）。 */
  locked: boolean;
  canToggleLock: boolean;
  /** KB-44：這一頁受單頁權限限制（private／read／custom），沒有為 null；canManageAccess 才能改。 */
  restricted: "private" | "read" | "custom" | null;
  canManageAccess: boolean;
  favorite: boolean;
  updatedAt: string;
  lastEditedByName: string | null;
  backlinks: { id: string; title: string | null; forbidden: boolean }[];
  /** KB-54：連結其他頁面。sync 與來源共用同一份內容；copy 是建立時複製的一份。 */
  link: { mode: "sync" | "copy"; sourceId: string | null; sourceTitle: string | null; spaceId?: string; projectId?: string | null; status: "ok" | "forbidden" | "deleted" } | null;
  /** KB-55：從 repo 匯入的 Markdown 的路徑，可重新同步。 */
  importSource: { path: string } | null;
}

export interface SpaceRef {
  id: string;
  label: string;
  kind: "team" | "project";
  /** 專案空間的根（專案知識庫分頁）。團隊空間為 /kb。 */
  rootHref: string;
}

const DB_VIEWS = ["table", "board", "list", "calendar", "timeline", "gallery", "form"] as const;
const iconBtn = "ctl inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:text-foreground";

function Versions({ pageId, canEdit, onRestored }: { pageId: string; canEdit: boolean; onRestored: () => void }) {
  const { state } = useApi<{ versions: { id: string; title: string; createdAt: string; createdBy: string | null }[] }>(`/kb/pages/${pageId}/versions`);
  // KB-45：點一個版本先看雙欄差異（快照 vs 目前），確認後才還原。
  const [selected, setSelected] = useState<string | null>(null);
  if (state.status === "loading") return <Skeleton rows={4} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  if (selected) return <VersionDiff pageId={pageId} versionId={selected} canEdit={canEdit} onBack={() => setSelected(null)} onRestored={onRestored} />;
  return (
    <ul className="flex flex-col">
      {state.data.versions.length === 0 && <EmptyState>{t("kb.versions.empty")}</EmptyState>}
      {state.data.versions.map((v) => (
        <li key={v.id} className="border-b border-border last:border-b-0">
          <button type="button" onClick={() => setSelected(v.id)} className="flex min-h-12 w-full items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{v.title || t("kb.untitled")}</span>
              <span className="text-xs text-muted-foreground">
                {formatRelative(v.createdAt)} {v.createdBy}
              </span>
            </span>
            <G.chevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 麵包屑：部門或專案／父頁面…／目前頁面；每一層都可點。手機只留目前頁面（右邊 5 顆 44px 的動作鈕已佔掉約 220px，再放上層會把目前頁面的標題擠到 6px）。 */
function Breadcrumb({ page, space, pages, hrefFor }: { page: PageDetail; space: SpaceRef | undefined; pages: PageNode[]; hrefFor: (id: string) => string }) {
  const crumbs = useMemo(() => {
    const byId = new Map(pages.map((p) => [p.id, p]));
    const chain: { id: string; title: string; icon: string | null; kind: string }[] = [];
    for (let cur = page.parentId ? byId.get(page.parentId) : undefined; cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      chain.unshift({ id: cur.id, title: cur.title, icon: cur.icon, kind: cur.kind });
    }
    return chain;
  }, [page.parentId, pages]);
  const items: { key: string; label: string; href: string | null; icon: React.ReactNode }[] = [];
  if (space?.kind === "project") items.push({ key: "space", label: space.label, href: space.rootHref, icon: <G.project size={14} aria-hidden /> });
  else if (space?.kind === "team") items.push({ key: "space", label: space.label, href: space.rootHref, icon: <G.kb size={14} aria-hidden /> });
  for (const c of crumbs) items.push({ key: c.id, label: c.title || t("kb.untitled"), href: hrefFor(c.id), icon: <PageIcon page={c} /> });
  items.push({ key: page.id, label: page.title || t("kb.untitled"), href: null, icon: <PageIcon page={page} /> });
  // 手機（display-modes.md 第 7 節）：顯示目前頁面，有上層時附一鍵回上層箭頭；平板以上顯示完整路徑（上一層最寬 96px、目前頁面可截斷，不能被擠成 0 寬）。
  const parent = items.length > 1 ? items[items.length - 2] : undefined;
  const stripRef = useRef<HTMLElement>(null);
  const overflow = useScrollStrip(stripRef, '[aria-current="page"]', page.id, items.length);
  return (
    <Landmark as="nav" ref={stripRef} data-overflow={overflow} label={t("page.breadcrumb")} className="ui-scrollstrip no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden overscroll-x-contain text-sm">
      {parent?.href && (
        <Link
          href={parent.href}
          aria-label={parent.label}
          title={parent.label}
          className="hit-ext mr-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:hidden"
        >
          <G.chevronLeft size={16} aria-hidden />
        </Link>
      )}
      <ol className="flex min-w-0 items-center">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          const hide = i < items.length - 1 ? "hidden sm:flex" : "flex";
          return (
            <li key={it.key} className={`${hide} min-w-0 items-center ${last ? "shrink" : "shrink-0"}`}>
              {it.href ? (
                <Link href={it.href} className="inline-flex h-7 max-w-24 items-center gap-1 sm:max-w-40 rounded-md px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  {it.icon}
                  <span className="truncate">{it.label}</span>
                </Link>
              ) : (
                <span aria-current="page" className="inline-flex h-7 min-w-0 max-w-56 items-center gap-1 px-1.5 font-medium">
                  {it.icon}
                  <span className="truncate">{it.label}</span>
                </span>
              )}
              {!last && <G.chevronRight size={14} aria-hidden className="shrink-0 text-muted-foreground" />}
            </li>
          );
        })}
      </ol>
    </Landmark>
  );
}

export function PageView({
  pageId,
  me,
  hrefFor,
  spaces,
  onTreeChanged,
  embedded = false,
}: {
  pageId: string;
  me: Me;
  hrefFor: (id: string) => string;
  spaces: SpaceRef[];
  onTreeChanged: () => void;
  /** 嵌在專案分頁內：專案已有第一層頂列，這一條疊在它下方，不能也黏在最頂端蓋住專案的分頁。 */
  embedded?: boolean;
}) {
  const { state, reload } = useApi<PageDetail>(`/kb/pages/${pageId}`);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [empty, setEmpty] = useState(false);
  const [menuEl, setMenuEl] = useState<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [presence, setPresence] = useState<EditorPresence>({ online: [], connected: true });
  const [contentEl, setContentEl] = useState<HTMLDivElement | null>(null);
  const { device } = useDevice();
  const outline = useOutline(contentEl);
  const page = state.status === "ready" ? state.data : null;
  useEffect(() => {
    if (!page || page.kind === "department") return;
    try {
      const raw = localStorage.getItem("sg:kb-recent");
      const list: { id: string; title: string; icon: string | null; kind: PageDetail["kind"] }[] = raw ? JSON.parse(raw) : [];
      const next = [{ id: page.id, title: page.title, icon: page.icon, kind: page.kind }, ...list.filter((r) => r.id !== page.id)].slice(0, 5);
      localStorage.setItem("sg:kb-recent", JSON.stringify(next));
      window.dispatchEvent(new Event("sg:kb-recent"));
    } catch {
      /* ignore storage errors */
    }
  }, [page?.id, page?.title, page?.icon, page?.kind]);
  const { state: tree, reload: reloadTree } = useApi<{ canEdit: boolean; pages: PageNode[] }>(page ? `/kb/spaces/${page.spaceId}/pages` : null);
  const space = spaces.find((s) => s.id === page?.spaceId);

  // 修改後：重新載入這頁與頁面樹，並通知側邊欄等其他樹。注意這裡不能呼叫自己（曾經的無限遞迴）。
  const changed = useCallback(async () => {
    await Promise.all([reload(), reloadTree()]);
    onTreeChanged();
  }, [reload, reloadTree, onTreeChanged]);
  // 其他地方（側邊欄、總覽）改了樹時，這頁的麵包屑與標題跟著更新；只重新載入，不再通知，避免來回觸發。
  useEffect(() => onTreeChanged_(() => void Promise.all([reload(), reloadTree()])), [reload, reloadTree]);
  const editorRef = useRef<Editor | null>(null);
  const [accessOpen, setAccessOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [coverAnchor, setCoverAnchor] = useState<HTMLElement | null>(null);
  const [coverOpen, setCoverOpen] = useState(false);

  /** 封面與版面設定（KB-46）：存在頁面上，所有人看到的一樣。 */
  async function patchAppearance(patch: { cover?: string | null; fullWidth?: boolean; smallText?: boolean; font?: "default" | "serif" | "mono" }) {
    const res = await api("PATCH", `/kb/pages/${p.id}`, patch);
    if (!res.ok) {
      setError(res.error);
      return res.error;
    }
    await changed();
    return null;
  }

  // KB-43：鎖定與解鎖。鎖定期間內容、標題、位置與刪除都被拒絕，直到解鎖。
  async function toggleLock() {
    const res = await api("PUT", `/kb/pages/${p.id}/lock`, { locked: !p.locked });
    if (!res.ok) return setError(res.error);
    setEditorKey((k) => k + 1);
    await changed();
  }

  // KB-42：匯出 .md（純前端，由編輯器目前的內容轉換）與列印（瀏覽器原生，另存 PDF）。
  function pageMarkdown(title: string) {
    const json = editorRef.current?.getJSON();
    if (!json) return null;
    return toMarkdown(json, title, { pageTitle: (id) => treeData.pages.find((x) => x.id === id)?.title || undefined, pageHref: (id) => `${window.location.origin}${hrefFor(id)}`, labels: { database: t("kb.export.database"), toc: t("kb.export.toc"), page: t("kb.export.page"), task: t("kb.export.task") } });
  }

  function exportMarkdown() {
    const md = pageMarkdown(p.title);
    if (md === null) return;
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(p.title);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const actions = usePageActions(hrefFor, async () => {
    await Promise.all([reload(), reloadTree()]);
  });

  useEffect(() => {
    if (page) setTitle(page.title);
  }, [page?.id, page?.title]);
  useEffect(() => {
    setEmpty(false);
    setPresence({ online: [], connected: true });
  }, [pageId]);

  if (state.status === "loading") return <Skeleton rows={8} />;
  if (state.status === "error") return <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />;
  const p = state.data;
  const pages = tree.status === "ready" ? tree.data.pages : [];
  const treeData = tree.status === "ready" ? tree.data : { canEdit: p.canEdit, pages: [] };

  async function saveTitle() {
    if (title === p.title) return;
    const res = await api("PATCH", `/kb/pages/${p.id}`, { title });
    if (!res.ok) return setError(res.error);
    await changed();
  }

  async function toDatabase(type: (typeof DB_VIEWS)[number]) {
    const res = await api("POST", `/kb/pages/${p.id}/to-database`, { type });
    if (!res.ok) return setError(res.error);
    setEmpty(false);
    await changed();
  }

  const canConvert = p.kind === "page" && p.canEdit && empty && !pages.some((x) => x.parentId === p.id);
  const home = space?.rootHref ?? "/kb";

  return (
    <article className="flex min-w-0 flex-col">
      <PageBar secondary={embedded} frozen={embedded}>
        <Breadcrumb page={p} space={space} pages={pages} hrefFor={hrefFor} />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {/* KB-43、KB-44：鎖定與限制要看得出來（圖示加文字，不只靠顏色）。 */}
          {p.locked && (
            <span className="mr-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <G.lock size={14} strokeWidth={1.5} aria-hidden />
              <span className="max-sm:sr-only">{t("kb.locked")}</span>
            </span>
          )}
          {p.restricted && (
            <span className="mr-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <G.person size={14} strokeWidth={1.5} aria-hidden />
              <span className="max-sm:sr-only">{t(`kb.access.mode.${p.restricted}`)}</span>
            </span>
          )}
          {/* KB-11：在線成員有名稱，不只靠顏色；離線時顯示狀態（平時不顯示多餘的狀態，design.md 第 9 節） */}
          {p.kind !== "database" && presence.online.length > 0 && (
            <span className="mr-1 flex items-center gap-1" role="img" aria-label={t("kb.onlineMembers", { names: presence.online.map((o) => o.name).join("、") })}>
              {presence.online.slice(0, 6).map((o, i) => (
                <span key={`${o.name}${i}`} title={o.name} className={`${i >= 2 ? "max-sm:hidden " : ""}inline-flex size-5.5 items-center justify-center rounded-full text-xs text-background ui-geo-series`} style={geo({ series: o.color })}>
                  {o.name.charAt(0)}
                </span>
              ))}
            </span>
          )}
          {p.kind !== "database" && !presence.connected && <span className="mr-1 whitespace-nowrap text-xs text-muted-foreground">{t("kb.offline")}</span>}
          {p.kind !== "database" && device !== "desktop" && <OutlineButton items={outline.items} active={outline.active} goTo={outline.goTo} />}
          {/* 最後編輯：窄螢幕隱藏；完整資訊在版本紀錄 */}
          <span className="mr-1 hidden whitespace-nowrap text-xs text-muted-foreground lg:inline">
            {p.lastEditedByName ? t("page.lastEditedBy", { time: formatRelative(p.updatedAt), name: p.lastEditedByName }) : t("page.lastEdited", { time: formatRelative(p.updatedAt) })}
          </span>
          <button
            type="button"
            className={iconBtn}
            aria-pressed={p.favorite}
            aria-label={p.favorite ? t("side.unfavorite") : t("side.addFavorite")}
            title={p.favorite ? t("side.unfavorite") : t("side.addFavorite")}
            onClick={() => void actions.toggleFavorite(p.id, p.favorite)}
          >
            <G.favorite size={16} strokeWidth={1.5} aria-hidden className={p.favorite ? "fill-current" : ""} />
          </button>
          {device !== "phone" && p.kind !== "database" && p.kind !== "row" && (
            <button type="button" className={iconBtn} aria-label={t("kb.versions")} title={t("kb.versions")} onClick={() => setVersionsOpen(true)}>
              <G.history size={16} strokeWidth={1.5} aria-hidden />
            </button>
          )}
          <button ref={setMenuEl} type="button" className={iconBtn} aria-haspopup="menu" aria-label={t("side.more")} title={t("side.more")} onClick={() => setMenuOpen((v) => !v)}>
            <G.more size={16} aria-hidden />
          </button>
        </div>
      </PageBar>

      {menuOpen && menuEl && (
        <Popover anchor={menuEl} open onClose={() => setMenuOpen(false)} width={240} label={t("side.more")}>
          <MenuSearch placeholder={t("kb.block.searchActions")} />
          {p.canEdit && p.kind !== "row" && p.kind !== "department" && (
            <MenuItem icon={<G.move size={16} />} onClick={() => (setMenuOpen(false), setMoveOpen(true))}>
              {t("page.moveTo")}
            </MenuItem>
          )}
          <MenuItem icon={<G.link size={16} />} onClick={() => (setMenuOpen(false), actions.copyLink(p.id))}>
            {t("side.copyLink")}
          </MenuItem>
          {/* Notion 的「複製頁面內容」：整頁內容以 Markdown 放進剪貼簿 */}
          {p.kind === "page" && (
            <MenuItem icon={<G.copy size={16} />} onClick={() => { setMenuOpen(false); const md = pageMarkdown(""); if (md) void copyText(md.trim()).then((ok) => ok && showToast({ message: t("kb.copyContent.done") })); }}>
              {t("kb.copyContent")}
            </MenuItem>
          )}
          {p.canToggleLock && (p.kind === "page" || p.kind === "database") && (
            <MenuItem icon={<G.lock size={16} />} onClick={() => (setMenuOpen(false), void toggleLock())}>
              {p.locked ? t("kb.unlock") : t("kb.lock")}
            </MenuItem>
          )}
          {p.canManageAccess && (p.kind === "page" || p.kind === "database") && (
            <MenuItem icon={<G.person size={16} />} onClick={() => (setMenuOpen(false), setAccessOpen(true))}>
              {t("kb.access.menu")}
            </MenuItem>
          )}
          {device === "phone" && p.kind !== "database" && p.kind !== "row" && (
            <MenuItem icon={<G.history size={16} />} onClick={() => (setMenuOpen(false), setVersionsOpen(true))}>
              {t("kb.versions")}
            </MenuItem>
          )}
          {device === "phone" && !p.cover && p.canEdit && p.kind === "page" && (
            <MenuItem icon={<G.image size={16} />} onClick={() => (setMenuOpen(false), setCoverOpen(true))}>
              {t("kb.cover.add")}
            </MenuItem>
          )}
          {p.kind === "page" && (
            <>
              <MenuSeparator />
              {/* 頁面字型（Notion 的 Style）：預設、襯線、等寬 */}
              <div className="px-2 py-1">
                {p.canEdit ? (
                  <Segmented label={t("kb.font")} value={p.font ?? "default"} onChange={(font) => void patchAppearance({ font })} options={[{ value: "default", label: t("kb.font.default") }, { value: "serif", label: t("kb.font.serif") }, { value: "mono", label: t("kb.font.mono") }]} />
                ) : (
                  <p className="text-xs text-muted-foreground">{t("kb.font")}：{t(`kb.font.${p.font ?? "default"}`)}</p>
                )}
              </div>
              <MenuItem icon={<G.text size={16} />} disabled={!p.canEdit} trailing={p.smallText ? <G.check size={16} aria-hidden /> : undefined} onClick={() => (setMenuOpen(false), void patchAppearance({ smallText: !p.smallText }))}>
                {t("kb.layout.smallText")}
              </MenuItem>
              <p className="px-2 py-1 text-xs text-muted-foreground" data-testid="word-count">
                {t("kb.layout.wordCount", { n: countWords(editorRef.current?.getText() ?? "") })}
              </p>
              <MenuSeparator />
              <MenuItem icon={<G.duplicate size={16} />} onClick={() => (setMenuOpen(false), setTemplateOpen(true))}>
                {t("kb.template.save")}
              </MenuItem>
              <MenuItem icon={<G.download size={16} />} onClick={() => (setMenuOpen(false), exportMarkdown())}>
                {t("kb.export.markdown")}
              </MenuItem>
              <MenuItem icon={<G.print size={16} />} onClick={() => (setMenuOpen(false), setTimeout(() => window.print(), 50))}>
                {t("kb.export.print")}
              </MenuItem>
            </>
          )}
          {p.canEdit && p.kind === "page" && (
            <MenuItem icon={<G.duplicate size={16} />} onClick={() => (setMenuOpen(false), void actions.duplicate(p.id))}>
              {t("side.duplicate")}
            </MenuItem>
          )}
          {p.canEdit && p.kind !== "department" && (
            <>
              <MenuSeparator />
              <MenuItem danger icon={<G.remove size={16} />} onClick={() => (setMenuOpen(false), void actions.trash({ id: p.id, title: p.title }, () => navigate(p.kind === "row" && p.databaseId ? hrefFor(p.databaseId) : home)))}>
                {t("side.moveToTrash")}
              </MenuItem>
            </>
          )}
          {/* 最後編輯（Notion 選單底部的資訊） */}
          <MenuSeparator />
          <p className="px-2 py-1 text-xs text-muted-foreground">
            {p.lastEditedByName ? t("page.lastEditedBy", { time: formatRelative(p.updatedAt), name: p.lastEditedByName }) : t("page.lastEdited", { time: formatRelative(p.updatedAt) })}
          </p>
        </Popover>
      )}
      {templateOpen && menuEl && <SaveTemplatePanel pageId={p.id} anchor={menuEl} onClose={() => setTemplateOpen(false)} />}
      {accessOpen && menuEl && <PageAccessPanel pageId={p.id} anchor={menuEl} onClose={() => setAccessOpen(false)} onSaved={() => void changed()} />}
      {moveOpen && menuEl && space && (
        <MoveToPopover anchor={menuEl} space={{ id: space.id, kind: space.kind, projectId: p.projectId, name: space.label }} tree={treeData} page={p} onClose={() => setMoveOpen(false)} onPick={(pid) => (setMoveOpen(false), void actions.moveTo(p.id, pid))} />
      )}

      <div className={`relative ${p.smallText ? "kb-small" : ""} ${p.font && p.font !== "default" ? `kb-font-${p.font}` : ""}`}>
      <div ref={setContentEl} className={`mx-auto flex w-full max-w-none flex-col gap-3 px-1 pb-24 pt-8 sm:px-4 lg:pl-12 lg:pr-8`}>
        {p.cover && p.kind === "page" && (
          <div className="-mt-8">
            <CoverBanner pageId={p.id} cover={p.cover} canEdit={p.canEdit} onChange={(cover) => patchAppearance({ cover })} />
          </div>
        )}
        <div className="group/title flex flex-col gap-1">
          {device !== "phone" && !p.cover && p.canEdit && p.kind === "page" && (
            <button
              ref={setCoverAnchor}
              type="button"
              onClick={() => setCoverOpen(true)}
              className="inline-flex h-7 w-fit items-center gap-1 rounded-md px-2 text-xs text-muted-foreground opacity-0 transition-opacity duration-120 hover:bg-accent focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/title:opacity-100 pointer-coarse:opacity-100"
            >
              <G.image size={14} aria-hidden />
              {t("kb.cover.add")}
            </button>
          )}
          {coverOpen && (coverAnchor ?? menuEl) && <CoverPicker pageId={p.id} anchor={coverAnchor ?? menuEl} current={p.cover} onClose={() => setCoverOpen(false)} onPick={(cover) => patchAppearance({ cover })} />}
          <EmojiPicker
            large
            icon={p.icon}
            canEdit={p.canEdit}
            onPick={async (icon) => {
              const res = await api("PATCH", `/kb/pages/${p.id}`, { icon });
              if (!res.ok) return setError(res.error);
              await changed();
            }}
          />
          <input
            aria-label={t("kb.titlePlaceholder")}
            placeholder={t("kb.titlePlaceholder")}
            value={title}
            readOnly={!p.canEdit || p.kind === "department"}
            autoFocus={p.canEdit && !p.title && p.kind !== "department"}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void saveTitle()}
            // 像 Notion：標題按 Enter 接著寫內文（選字中的 Enter 不算）。
            onKeyDown={(e) => titleEnterToBody(e, () => editorRef.current?.commands.focus("start"))}
            className="kb-title w-full min-w-0 border-0 bg-transparent text-3xl font-bold leading-tight outline-none placeholder:text-muted-foreground/60 sm:text-4xl"
            maxLength={200}
          />
        </div>
        <ErrorText error={error} />

        {(p.link || p.importSource) && (
          <SourceBanner
            page={p}
            hrefFor={hrefFor}
            markdown={() => pageMarkdown(p.title)}
            onChanged={async () => {
              setEditorKey((k) => k + 1);
              await changed();
            }}
          />
        )}

        {p.kind === "row" && p.databaseId && (
          <>
            <Link href={hrefFor(p.databaseId)} className="self-start text-xs text-muted-foreground hover:text-foreground hover:underline">
              {t("db.backToDatabase")}
            </Link>
            <Suspense fallback={<Skeleton rows={3} height="h-8" />}>
              <RowProperties databaseId={p.databaseId} rowId={p.id} />
            </Suspense>
          </>
        )}

        {canConvert && (
          <div className="flex flex-col gap-2 pb-1" aria-label={t("page.emptyHint")}>
            <p className="text-sm text-muted-foreground">{t("page.emptyHint")}</p>
            <div className="flex flex-wrap gap-1.5">
              {DB_VIEWS.map((v) => {
                const Icon = viewGlyph(v);
                return (
                  <button key={v} type="button" onClick={() => void toDatabase(v)} className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <Icon size={16} strokeWidth={1.5} aria-hidden className="text-muted-foreground" />
                    {t(`db.view.${v}` as const)}
                  </button>
                );
              })}
            </div>
            <TemplateStarter pageId={p.id} spaceId={p.spaceId} onApplied={() => (setEmpty(false), setEditorKey((k) => k + 1), void changed())} />
          </div>
        )}

        {p.kind === "database" ? (
          <Suspense fallback={<Skeleton rows={6} height="h-8" />}>
            <DatabaseView databaseId={p.id} me={me} hrefFor={hrefFor} onTreeChanged={() => void changed()} />
          </Suspense>
        ) : (
          <KbEditor
            key={`${p.id}:${editorKey}`}
            pageId={p.id}
            roomId={p.link?.mode === "sync" && p.link.status === "ok" && p.link.sourceId ? p.link.sourceId : p.id}
            user={{ id: me.id, name: me.name }}
            canEdit={p.canEdit}
            spaceId={p.spaceId}
            canCreatePage={p.kind === "page" || p.kind === "department"}
            hrefFor={hrefFor}
            onEmptyChange={setEmpty}
            onPresence={setPresence}
            editorRef={editorRef}
          />
        )}

        {p.backlinks.length > 0 && (
          <section className="mt-8 flex flex-col gap-1 border-t border-border pt-4">
            <h2 className="text-xs font-medium text-muted-foreground">{t("kb.backlinks")}</h2>
            <ul className="flex flex-col">
              {p.backlinks.map((b) => (
                <li key={b.id} className="flex min-h-8 items-center pointer-coarse:min-h-11">
                  {b.forbidden ? (
                    <span className="text-sm text-muted-foreground">{t("kb.noPermission")}</span>
                  ) : (
                    <Link href={hrefFor(b.id)} className="text-sm text-foreground hover:underline">
                      {b.title || t("kb.untitled")}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {p.kind !== "database" && device === "desktop" && <OutlineRail items={outline.items} active={outline.active} goTo={outline.goTo} />}
      </div>

      <Drawer open={versionsOpen} title={t("kb.versions")} onClose={() => setVersionsOpen(false)}>
        <Versions
          pageId={p.id}
          canEdit={p.canEdit}
          onRestored={() => {
            setVersionsOpen(false);
            setEditorKey((k) => k + 1);
          }}
        />
      </Drawer>
    </article>
  );
}

// onTreeChanged 這個名稱已被 prop 使用，這裡以別名引入事件訂閱。
function onTreeChanged_(fn: () => void) {
  return onTreeChanged(fn);
}

export function KbLayout({ tree, children }: { tree: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid min-h-[60dvh] gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-6">
      <Landmark as="aside" label={t("side.pageTree")} className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-[calc(var(--pagebar-h,44px)+8px)] lg:max-h-[calc(100dvh-120px)] lg:self-start lg:overflow-y-auto lg:overflow-x-hidden lg:pb-1">{tree}</Landmark>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
