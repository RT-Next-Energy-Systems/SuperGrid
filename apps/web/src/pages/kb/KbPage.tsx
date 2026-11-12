// /kb 與 /kb/:pageId：團隊空間與看得到的專案空間（KB-5）。
import { useState } from "react";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useApi } from "../../lib/use-api";
import { KbLayout, PageView, SpaceTree } from "./KbWorkspace";

interface Space {
  id: string;
  kind: "team" | "project";
  projectId: string | null;
  name: string | null;
}

export function KbPage({ me, pageId }: { me: Me; pageId: string | null }) {
  const { state } = useApi<{ spaces: Space[] }>("/kb/spaces");
  const [refresh, setRefresh] = useState(0);
  const hrefFor = (id: string) => `/kb/${id}`;

  if (state.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6">
        <Skeleton rows={8} />
      </main>
    );
  }
  if (state.status === "error") {
    return (
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6">
        <LoadError error={state.error} />
      </main>
    );
  }

  const spaces = state.data.spaces.map((s) => ({ id: s.id, label: s.kind === "team" ? t("kb.team") : (s.name ?? "") }));

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 py-6">
      <KbLayout
        tree={spaces.map((s) => (
          <SpaceTree key={s.id} space={s} selectedId={pageId} hrefFor={hrefFor} refreshKey={refresh} />
        ))}
      >
        {pageId ? (
          <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={spaces} onTreeChanged={() => setRefresh((r) => r + 1)} />
        ) : (
          <h1 className="text-h1 font-medium">{t("kb.title")}</h1>
        )}
      </KbLayout>
    </main>
  );
}
