// /kb 與 /kb/:pageId：頁面清單在左側欄（components/app/PageSidebar.tsx），這裡只顯示目前的頁面或總覽。
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { notifyTreeChanged } from "../../lib/tree-events";
import { useApi } from "../../lib/use-api";
import { KbOverview } from "./KbOverview";
import { PageView, type SpaceRef } from "./KbWorkspace";

interface Space {
  id: string;
  kind: "team" | "project";
  projectId: string | null;
  name: string | null;
}

export function KbPage({ me, pageId }: { me: Me; pageId: string | null }) {
  const { state } = useApi<{ spaces: Space[] }>("/kb/spaces");
  const hrefFor = (id: string) => (id ? `/kb/${id}` : "/kb");

  if (state.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-[900px] px-4 py-6">
        <Skeleton rows={8} />
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className="mx-auto w-full max-w-[900px] px-4 py-6">
        <LoadError error={state.error} />
      </main>
    );
  }

  const spaces: SpaceRef[] = state.data.spaces.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.kind === "team" ? t("kb.teamKnowledge") : (s.name ?? ""),
    rootHref: s.kind === "team" || !s.projectId ? "/kb" : `/projects/${s.projectId}?tab=kb`,
  }));

  return (
    <main className="mx-auto flex w-full max-w-[1000px] flex-col gap-4 px-4 pb-6">
      {pageId ? <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={spaces} onTreeChanged={notifyTreeChanged} /> : <KbOverview />}
    </main>
  );
}
