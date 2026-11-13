// 專案的知識庫分頁（KB-5）：專案空間的頁面樹 + 編輯器。編輯器較大，延遲載入。
import { useState } from "react";
import { LoadError, Skeleton } from "../../components/app/ui";
import type { Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { KbLayout, PageView, SpaceTree } from "../kb/KbWorkspace";
import type { ProjectDetail } from "./types";

export function ProjectKb({ project, me }: { project: ProjectDetail; me: Me }) {
  const { state } = useApi<{ id: string; canEdit: boolean }>(`/projects/${project.id}/kb-space`);
  const search = useSearch();
  const pageId = search.get("page") || null;
  const [refresh, setRefresh] = useState(0);
  const hrefFor = (id: string) => `/projects/${project.id}/kb?page=${id}`;
  if (state.status === "loading") return <Skeleton rows={6} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  const space = { id: state.data.id, label: project.name };
  return (
    <KbLayout tree={<SpaceTree space={space} selectedId={pageId} hrefFor={hrefFor} refreshKey={refresh} autoOpen />}>
      {pageId ? <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={[space]} onTreeChanged={() => setRefresh((r) => r + 1)} /> : null}
    </KbLayout>
  );
}
