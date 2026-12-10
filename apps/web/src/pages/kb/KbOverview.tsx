// /kb：知識庫總覽（KB-35、KB-37、KB-38）。團隊知識（部門為第一層，由「設定 › 部門」管理）與專案知識用同一個可摺疊的頁面樹：
// 部門與專案同一層，箭頭展開與摺疊，游標移上去可新增頁面或資料庫；含子頁的頁面都可展開摺疊。沒有資料夾。
// 有搜尋時改成平面清單並顯示所在路徑。
import { Input } from "@/components/ui/input";
import { ScrollStrip } from "../../components/app/ScrollStrip";
import { useMemo, useState } from "react";
import { EmptyState } from "../../components/app/StateView";
import { TrashPopover } from "../../components/app/KbTrash";
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { PageBarFilters } from "../../components/app/PageBarFilters";
import { AddMenu, createIn, GroupRow, PageIcon, PageTree, readSet, type TreeSpace, useKbData, writeSet } from "../../components/app/PageTree";
import { hrefForSpace, teamHref } from "../../components/app/PageSidebar";
import { G } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { button } from "../../components/app/styles";
import { Link, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { navigate } from "../../lib/router";
import { formatRelative } from "../../lib/format";
import { useDevice } from "../../lib/device";

type Kind = "all" | "page" | "database";

const OPEN_KEY = "sg:overview-closed";

export function KbOverview() {
  const { isDesktop } = useDevice();
  const { spaces, trees, favorites, loaded, reload } = useKbData();
  const [trashEl, setTrashEl] = useState<HTMLElement | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [closed, setClosed] = useState<Set<string>>(() => readSet(OPEN_KEY));
  const [addMenu, setAddMenu] = useState<{ space: TreeSpace; el: HTMLElement } | null>(null);
  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  const toggle = (id: string) => {
    const next = new Set(closed);
    next.has(id) ? next.delete(id) : next.add(id);
    setClosed(next);
    writeSet(OPEN_KEY, next);
  };

  if (!loaded) return <Skeleton rows={8} />;

  const team = spaces.find((s) => s.kind === "team");
  const projects = spaces.filter((s) => s.kind === "project" && (trees[s.id]?.pages.length || trees[s.id]?.canEdit));
  const q = query.trim().toLowerCase();
  const filtering = q !== "" || kind !== "all";

  // 搜尋：跨空間的平面清單。
  const flat = filtering
    ? spaces.flatMap((s) => {
        const pages = trees[s.id]?.pages ?? [];
        const byId = new Map(pages.map((p) => [p.id, p]));
        return pages
          .filter((p) => p.kind !== "department" && (kind === "all" || p.kind === kind) && (q === "" || (p.title || t("kb.untitled")).toLowerCase().includes(q)))
          .map((p) => {
            const parts: string[] = [s.kind === "team" ? "" : (s.name ?? "")];
            const chain: string[] = [];
            for (let cur = p.parentId ? byId.get(p.parentId) : undefined; cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) chain.unshift(cur.title || t("kb.untitled"));
            return { page: p, space: s, path: [...parts, ...chain].filter(Boolean).join(" / ") };
          });
      })
    : [];

  const editableSpaces = spaces.filter((s) => trees[s.id]?.canEdit);
  const teamOpen = !closed.has("team");
  const projectsOpen = !closed.has("projects");

  return (
    <div className="flex flex-col gap-3">
      <PageBar>
        <PageTitle>
          <Link href="/kb" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("nav.kb")}
          </Link>
        </PageTitle>
        <div className="relative min-w-0 flex-1 basis-24 sm:max-w-xs">
          <G.search size={16} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("kb.searchPages")} aria-label={t("kb.searchPages")} className="h-8 pl-8" />
        </div>
        <PageBarFilters activeCount={kind === "all" ? 0 : 1}>
        <ScrollStrip active={kind}>
          <Segmented
            label={t("kb.filterType")}
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: t("kb.all") },
              { value: "page", label: t("kb.typePage") },
              { value: "database", label: t("kb.typeDatabase") },
            ]}
          />
        </ScrollStrip>
        </PageBarFilters>
        <button type="button" ref={setTrashEl} aria-haspopup="dialog" aria-label={t("side.trash")} className={`${button.sm.ghost} ml-auto`} onClick={() => setShowTrash((v) => !v)}>
          <G.remove size={16} aria-hidden />
          <span className="phone-sr-only">{t("side.trash")}</span>
        </button>
      </PageBar>
      {showTrash && <TrashPopover anchor={trashEl} spaces={editableSpaces} onClose={() => setShowTrash(false)} onChanged={() => void reload()} />}

      {filtering ? (
        flat.length === 0 ? (
          <EmptyState>{t("kb.noMatch")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {flat.map(({ page, space, path }) => (
              <li key={page.id}>
                <a
                  href={hrefForSpace(space)(page.id)}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(hrefForSpace(space)(page.id));
                  }}
                  className="flex min-h-9 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
                >
                  <PageIcon page={page} />
                  <span className="min-w-0 truncate">{page.title || t("kb.untitled")}</span>
                  {path && <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:inline">{path}</span>}
                  {page.updatedAt && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatRelative(page.updatedAt)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )
      ) : isDesktop ? (
        // 桌面的左欄已有同一份頁面樹，內容區不重複（kit 1.4.0）。
        <EmptyState>{t("kb.selectPage")}</EmptyState>
      ) : (
        <>
          {team && trees[team.id] && (
            <section aria-label={t("kb.teamKnowledge")} className="flex flex-col">
              <GroupRow
                label={t("kb.teamKnowledge")}
                glyph="kb"
                size="roomy"
                open={teamOpen}
                onToggle={() => toggle("team")}
                // 團隊知識的分類：部門會自動成為分類（設定 › 部門），這裡也能直接新增一個不是部門的分類（KB-35、issue #62）。
                addLabel={t("kb.newCategory")}
                onAdd={() =>
                  void createIn(team.id, null, "page").then((id) => {
                    if (id) navigate(teamHref(id));
                  })
                }
              />
              {teamOpen &&
                (trees[team.id]!.pages.length === 0 ? (
                  <EmptyState compact>{t("dept.empty")}</EmptyState>
                ) : (
                  <div className="ml-3 border-l border-border pl-1">
                    <PageTree space={team} tree={trees[team.id]!} selectedId={null} hrefFor={teamHref} favIds={favIds} reload={reload} roomy />
                  </div>
                ))}
            </section>
          )}

          {projects.length > 0 && (
            <section aria-label={t("kb.projectKnowledge")} className="flex flex-col">
              <GroupRow label={t("kb.projectKnowledge")} glyph="project" size="roomy" open={projectsOpen} onToggle={() => toggle("projects")} />
              {projectsOpen && (
                <div className="ml-3 flex flex-col border-l border-border pl-1">
                  {projects.map((s) => {
                    const tree = trees[s.id]!;
                    const open = !closed.has(s.id);
                    return (
                      <div key={s.id} className="flex flex-col">
                        <GroupRow label={s.name ?? ""} glyph="project" href={s.projectId ? `/projects/${s.projectId}?tab=kb` : undefined} size="roomy" open={open} onToggle={() => toggle(s.id)} onAdd={tree.canEdit ? (el) => setAddMenu({ space: s, el }) : undefined} />
                        {open && (
                          <div className="ml-3 border-l border-border pl-1">
                            {tree.pages.length === 0 ? (
                              <EmptyState compact>{t("side.empty")}</EmptyState>
                            ) : (
                              <PageTree space={s} tree={tree} selectedId={null} hrefFor={hrefForSpace(s)} favIds={favIds} reload={reload} roomy />
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {addMenu && <AddMenu anchor={addMenu.el} spaceId={addMenu.space.id} spaceKind={addMenu.space.kind} parentId={null} hrefFor={hrefForSpace(addMenu.space)} onClose={() => setAddMenu(null)} />}
    </div>
  );
}
