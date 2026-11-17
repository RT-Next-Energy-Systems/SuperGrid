// 專案的知識庫分頁（KB-5、KB-38）：與團隊知識庫共用同一組元件與邏輯（PageTree、PageView）。
import { useMemo, useState } from "react";
import { EmptyState } from "../../components/app/StateView";
import { AddMenu, GroupRow, PageTree, type TreeSpace, useKbData } from "../../components/app/PageTree";
import { projectKbHref } from "../../components/app/PageSidebar";
import { button } from "../../components/app/styles";
import { G } from "../../components/app/glyphs";
import { Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { KbLayout, PageView } from "../kb/KbWorkspace";
import { ComponentLibrary } from "./ComponentLibrary";
import type { ProjectDetail } from "./types";

function Workspace({ project, me, spaceId }: { project: ProjectDetail; me: Me; spaceId: string }) {
  const { spaces, trees, favorites, loaded, reload } = useKbData();
  const search = useSearch();
  // KiCad 元件庫專案（PRJ-12）：知識庫第一個是內建的「元件」頁面（page=components；頁面 id 都是 UUID，不會撞名），預設就開它。
  const special = project.kind === "kicad_library";
  const pageId = search.get("page") || (special ? "components" : null);
  const showComponents = special && pageId === "components";
  const [mobileTree, setMobileTree] = useState(false);
  const [addEl, setAddEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(true);
  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const hrefFor = projectKbHref(project.id);
  const tree = trees[spaceId];
  const space: TreeSpace = spaces.find((s) => s.id === spaceId) ?? { id: spaceId, kind: "project", projectId: project.id, name: project.name };

  if (!loaded || !tree) return <Skeleton rows={6} />;

  const treeNode = (
    <>
      {special && (
        <Link
          href={hrefFor("components")}
          aria-current={showComponents ? "page" : undefined}
          className={`mb-0.5 flex h-7 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-sidebar-accent pointer-coarse:h-10 ${showComponents ? "bg-sidebar-accent font-medium" : ""}`}
        >
          <G.component size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
          {t("kicad.components")}
        </Link>
      )}
      <GroupRow label={project.name} glyph="project" open={open} onToggle={() => setOpen((v) => !v)} onAdd={tree.canEdit ? (el) => setAddEl(el) : undefined} />
      {open && (tree.pages.length === 0 ? <EmptyState compact>{t("side.empty")}</EmptyState> : <PageTree space={space} tree={tree} selectedId={showComponents ? null : pageId} hrefFor={hrefFor} favIds={favIds} reload={reload} />)}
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
          <div className={pageId && !mobileTree ? "hidden lg:block" : ""}>{treeNode}</div>
        </>
      }
    >
      {showComponents ? (
        <ComponentLibrary project={project} />
      ) : pageId ? (
        <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={[{ id: spaceId, label: project.name, kind: "project", rootHref: `/projects/${project.id}?tab=kb` }]} onTreeChanged={() => void reload()} />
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
