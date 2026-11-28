// 專案的知識庫分頁（KB-5、KB-38）：與團隊知識庫共用同一組元件與邏輯（PageTree、PageView）。
import { useEffect, useMemo, useState } from "react";
import { Reveal } from "../../components/app/Reveal";
import { useDevice } from "../../lib/device";
import { EmptyState } from "../../components/app/StateView";
import { AddMenu, GroupRow, PageTree, type TreeSpace, useKbData } from "../../components/app/PageTree";
import { projectKbHref } from "../../components/app/PageSidebar";
import { button } from "../../components/app/styles";
import { G } from "../../components/app/glyphs";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { KbLayout, PageView } from "../kb/KbWorkspace";
import type { ProjectDetail } from "./types";

function Workspace({ project, me, spaceId }: { project: ProjectDetail; me: Me; spaceId: string }) {
  const { spaces, trees, favorites, loaded, reload } = useKbData();
  const search = useSearch();
  const pageId = search.get("page") || null;
  const [mobileTree, setMobileTree] = useState(false);
  // 電腦與平板橫式（≥1024）樹永遠並排展開；手機與平板直式選了頁面後自動收起，按鈕可再叫出來（display-modes.md M15）。
  const { isDesktop, isTabletLandscape } = useDevice();
  const wide = isDesktop || isTabletLandscape;
  useEffect(() => {
    setMobileTree(false);
  }, [pageId]);
  const [addEl, setAddEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(true);
  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const hrefFor = projectKbHref(project.id);
  const tree = trees[spaceId];
  const space: TreeSpace = spaces.find((s) => s.id === spaceId) ?? { id: spaceId, kind: "project", projectId: project.id, name: project.name };

  if (!loaded || !tree) return <Skeleton rows={6} />;

  const treeNode = (
    <>
      <GroupRow label={project.name} glyph="project" href={`/projects/${project.id}?tab=kb`} open={open} onToggle={() => setOpen((v) => !v)} onAdd={tree.canEdit ? (el) => setAddEl(el) : undefined} />
      <Reveal open={open}>{tree.pages.length === 0 ? <EmptyState compact>{t("side.empty")}</EmptyState> : <PageTree space={space} tree={tree} selectedId={pageId} hrefFor={hrefFor} favIds={favIds} reload={reload} />}</Reveal>
      {addEl && <AddMenu anchor={addEl} spaceId={spaceId} spaceKind="project" parentId={null} hrefFor={hrefFor} onClose={() => setAddEl(null)} />}
    </>
  );

  return (
    <KbLayout
      tree={
        <>
          {/* 手機：選了頁面後把樹收起來，內容才有空間；按鈕可以再叫出來 */}
          {pageId && (
            <button type="button" className={`${button.sm.secondary} self-start lg:hidden`} aria-expanded={mobileTree} onClick={() => setMobileTree((v) => !v)}>
              <G.page size={16} aria-hidden />
              {t("nav.kb")}
            </button>
          )}
          <Reveal open={!pageId || mobileTree || wide}>{treeNode}</Reveal>
        </>
      }
    >
      {pageId ? (
        <PageView key={pageId} embedded pageId={pageId} me={me} hrefFor={hrefFor} spaces={[{ id: spaceId, label: project.name, kind: "project", rootHref: `/projects/${project.id}?tab=kb` }]} onTreeChanged={() => void reload()} />
      ) : (
        <p className="px-2 py-6 text-sm text-muted-foreground">{t("kb.choosePage")}</p>
      )}
    </KbLayout>
  );
}

export function ProjectKb({ project, me }: { project: ProjectDetail; me: Me }) {
  const { state } = useApi<{ id: string; canEdit: boolean }>(`/projects/${project.id}/kb-space`);
  if (state.status === "loading") return <Skeleton rows={6} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  return <Workspace project={project} me={me} spaceId={state.data.id} />;
}
