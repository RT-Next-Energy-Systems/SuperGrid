// 側邊欄的頁面區（對齊 Notion 的左側頁面欄，KB-31、KB-32、KB-38）：我的最愛、團隊知識（部門為第一層）、專案知識。
// 樹的邏輯與元件在 PageTree.tsx，團隊知識、專案知識、/kb 總覽、專案的知識庫分頁共用同一份。
import { useEffect, useMemo, useState } from "react";
import { EmptyState, Skeleton } from "./StateView";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { match, navigate, usePath, useSearch } from "../../lib/router";
import { G } from "./glyphs";
import { AddMenu, focusRing, GroupRow, PageIcon, PageTree, readSet, type TreeSpace, useKbData, writeSet } from "./PageTree";
import { ExpandChevron, Reveal } from "./Reveal";
import { Link } from "./ui";

export { PageIcon };

const rowBtn = `flex h-8 shrink-0 w-full items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focusRing}`;
// flex-1 在直向容器裡的 flex-basis: 0% 會蓋過 h-7（群組標題被壓成 16px）；min-h-7 保證高度。
const groupLabel = "flex h-7 min-h-7 min-w-0 flex-1 !shrink-0 items-center px-2 text-left text-xs font-medium text-muted-foreground";

export const teamHref = (id: string) => (id ? `/kb/${id}` : "/kb");
export const projectKbHref = (projectId: string) => (id: string) => (id ? `/projects/${projectId}?tab=kb&page=${id}` : `/projects/${projectId}?tab=kb`);
export const hrefForSpace = (s: TreeSpace) => (s.kind === "team" || !s.projectId ? teamHref : projectKbHref(s.projectId));

export function PageSidebar({ rail = false, onRepeat, collapsible = true }: { rail?: boolean; onRepeat?: () => void; collapsible?: boolean }) {
  const { spaces, trees, favorites, loaded, reload } = useKbData();
  const { touch } = useDevice();
  const path = usePath();
  const search = useSearch();
  const kbMatch = match("/kb/:pageId", path)?.pageId ?? null;
  const projectRoute = match("/projects/:id/:tab?", path);
  const projectKbOpen = projectRoute && (projectRoute.tab === "kb" || search.get("tab") === "kb") ? projectRoute.id : null;
  const projectPage = projectKbOpen ? search.get("page") : null;
  const [closedSpaces, setClosedSpaces] = useState<Set<string>>(() => readSet("sg:tree-closed-spaces"));
  const [kbOpen, setKbOpen] = useState(() => !readSet("sg:kb-closed").has("1"));
  const toggleKb = () => {
    setKbOpen((v) => {
      writeSet("sg:kb-closed", v ? new Set(["1"]) : new Set());
      return !v;
    });
  };
  const [addMenu, setAddMenu] = useState<{ space: TreeSpace; el: HTMLElement } | null>(null);
  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const [recent, setRecent] = useState<{ id: string; title: string; icon: string | null; kind: "page" | "database" | "row" | "department" }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("sg:kb-recent") ?? "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    const sync = () => {
      try {
        setRecent(JSON.parse(localStorage.getItem("sg:kb-recent") ?? "[]"));
      } catch {
        setRecent([]);
      }
    };
    window.addEventListener("sg:kb-recent", sync);
    return () => window.removeEventListener("sg:kb-recent", sync);
  }, []);

  // 最近瀏覽存在 localStorage：移到垃圾桶、已刪除、或同一台瀏覽器上別的帳號看過的頁面不顯示，標題與圖示以目前的頁面樹為準；
  // 資料庫的列不在頁面樹裡，照原樣保留。
  const shownRecent = useMemo(() => {
    if (!loaded) return recent;
    const known = new Map(Object.values(trees).flatMap((tr) => tr.pages.map((p) => [p.id, p] as const)));
    return recent.flatMap((r) => {
      if (r.kind === "row") return [r];
      const p = known.get(r.id);
      return p ? [{ ...r, title: p.title, icon: p.icon }] : [];
    });
  }, [recent, trees, loaded]);

  const toggleSpace = (id: string) => {
    const next = new Set(closedSpaces);
    next.has(id) ? next.delete(id) : next.add(id);
    setClosedSpaces(next);
    writeSet("sg:tree-closed-spaces", next);
  };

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
        className={`flex h-8 ${touch ? "!h-11" : ""} items-center justify-center rounded-md text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focusRing} ${active ? "nav-active" : ""}`}
      >
        <G.kb size={16} aria-hidden />
        <span className="sr-only">{t("nav.kb")}</span>
      </Link>
    );
  }
  // 桌面第二層（collapsible=false）載入中顯示骨架，避免第二層只剩標題的空欄。
  if (!loaded) return collapsible ? null : <Skeleton rows={6} height="h-7" />;

  const teamSpace = spaces.find((s) => s.kind === "team");
  const projectSpaces = spaces.filter((s) => s.kind === "project" && (trees[s.id]?.pages.length || trees[s.id]?.canEdit));

  const body = (
    <div className="flex flex-col gap-2 pb-1 pt-1">
      {favorites.length > 0 && (
        <section aria-label={t("side.favorites")} className="flex flex-col">
          <h2 className={groupLabel}>{t("side.favorites")}</h2>
          <ul>
            {favorites.map((f) => (
              <li key={f.id}>
                <a
                  href={`/kb/${f.id}`}
                  aria-current={kbMatch === f.id ? "page" : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(`/kb/${f.id}`);
                  }}
                  className={`flex h-7 items-center gap-1 rounded-md px-2 text-sm hover:bg-sidebar-accent ${focusRing} ${kbMatch === f.id ? "nav-active" : ""}`}
                >
                  <PageIcon page={f} />
                  <span className="truncate">{f.title || t("kb.untitled")}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {shownRecent.length > 0 && (
        <section aria-label={t("side.recent")} className="flex flex-col">
          <h2 className={groupLabel}>{t("side.recent")}</h2>
          <ul>
            {shownRecent.map((r) => (
              <li key={r.id}>
                <a
                  href={`/kb/${r.id}`}
                  aria-current={kbMatch === r.id ? "page" : undefined}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(`/kb/${r.id}`);
                  }}
                  className={`flex h-7 items-center gap-1 rounded-md px-2 text-sm hover:bg-sidebar-accent ${focusRing} ${kbMatch === r.id ? "nav-active" : ""}`}
                >
                  <PageIcon page={r} />
                  <span className="truncate">{r.title || t("kb.untitled")}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {teamSpace && trees[teamSpace.id] && (
        <section aria-label={t("kb.teamKnowledge")} className="flex flex-col">
          <h2 className={groupLabel}>{t("kb.teamKnowledge")}</h2>
          <PageTree space={teamSpace} tree={trees[teamSpace.id]!} selectedId={kbMatch} hrefFor={teamHref} favIds={favIds} reload={reload} />
          {trees[teamSpace.id]!.pages.length === 0 && <EmptyState compact>{t("dept.empty")}</EmptyState>}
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
                <GroupRow label={s.name ?? ""} glyph="project" href={s.projectId ? `/projects/${s.projectId}?tab=kb` : undefined} open={!closed} onToggle={() => toggleSpace(s.id)} onAdd={tree.canEdit ? (el) => setAddMenu({ space: s, el }) : undefined} />
                <Reveal open={!closed}>
                  <div className="ml-2">
                    <PageTree space={s} tree={tree} selectedId={s.projectId === projectKbOpen ? projectPage : null} hrefFor={hrefForSpace(s)} favIds={favIds} reload={reload} />
                  </div>
                </Reveal>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-0.5">
      {collapsible ? (
        <>
          {/* 「知識庫」入口在上方導覽群組（#94），這裡只放收合開關與頁面樹。 */}
          <button
            type="button"
            onClick={toggleKb}
            aria-expanded={kbOpen}
            aria-label={kbOpen ? t("nav.collapseKb") : t("nav.expandKb")}
            className={`flex ${touch ? "h-11" : "h-7"} w-full items-center justify-between rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-sidebar-accent ${focusRing}`}
          >
            {t("side.pages")}
            <ExpandChevron open={kbOpen} />
          </button>

          <Reveal open={kbOpen}>{body}</Reveal>
        </>
      ) : (
        body
      )}

      {addMenu && <AddMenu anchor={addMenu.el} spaceId={addMenu.space.id} spaceKind={addMenu.space.kind} parentId={null} hrefFor={hrefForSpace(addMenu.space)} onClose={() => setAddMenu(null)} />}
    </div>
  );
}
