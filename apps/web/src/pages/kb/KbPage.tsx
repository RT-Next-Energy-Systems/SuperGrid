// /kb 與 /kb/:pageId：桌面的頁面清單放在內容左欄（kit 桌面側欄只列頂層頁面），平板與手機在側欄抽屜（components/app/PageSidebar.tsx）。
import { PageSidebar } from "../../components/app/PageSidebar";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useDevice } from "../../lib/device";
import { notifyTreeChanged } from "../../lib/tree-events";
import { useApi } from "../../lib/use-api";
import { KbOverview } from "./KbOverview";
import { KbLayout, PageView, type SpaceRef } from "./KbWorkspace";

interface Space {
  id: string;
  kind: "team" | "project";
  projectId: string | null;
  name: string | null;
}

export function KbPage({ me, pageId }: { me: Me; pageId: string | null }) {
  const { state } = useApi<{ spaces: Space[] }>("/kb/spaces");
  const { isDesktop } = useDevice();
  const hrefFor = (id: string) => (id ? `/kb/${id}` : "/kb");

  if (state.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-list px-4 py-6">
        <Skeleton rows={8} />
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className="mx-auto w-full max-w-list px-4 py-6">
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

  const content = pageId ? <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={spaces} onTreeChanged={notifyTreeChanged} /> : <KbOverview />;
  return <main className="flex w-full min-w-0 flex-col gap-4 px-4 pb-6">{isDesktop ? <KbLayout tree={<PageSidebar collapsible={false} />}>{content}</KbLayout> : content}</main>;
}
