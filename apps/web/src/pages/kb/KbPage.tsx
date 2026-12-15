// /kb 與 /kb/:pageId：桌面 /kb/:pageId 的頁面樹在 AppShell 第二層（Shell.tsx 的知識庫 panel）；/kb 總覽本身即為單一頁面樹，該頁不顯示第二層（patterns.md §1–2）。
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
  return <main className="flex w-full min-w-0 flex-col gap-4 px-4 pb-6">{content}</main>;
}
