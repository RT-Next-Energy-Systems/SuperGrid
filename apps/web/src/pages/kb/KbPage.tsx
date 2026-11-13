// /kb 與 /kb/:pageId：頁面清單在左側欄（components/app/PageSidebar.tsx），這裡只顯示目前的頁面。
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { button } from "../../components/app/styles";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { navigate } from "../../lib/router";
import { notifyTreeChanged } from "../../lib/tree-events";
import { useApi } from "../../lib/use-api";
import { PageView } from "./KbWorkspace";

interface Space {
  id: string;
  kind: "team" | "project";
  projectId: string | null;
  name: string | null;
}

export function KbPage({ me, pageId }: { me: Me; pageId: string | null }) {
  const { state } = useApi<{ spaces: Space[] }>("/kb/spaces");
  const [empty, setEmpty] = useState(false);
  const hrefFor = (id: string) => `/kb/${id}`;
  const team = state.status === "ready" ? state.data.spaces.find((s) => s.kind === "team") : undefined;

  // 沒有選頁面時，開啟團隊空間的第一個頁面；沒有頁面就顯示空狀態。
  useEffect(() => {
    if (pageId || !team) return;
    void api<{ pages: { id: string; parentId: string | null; position: number }[] }>("GET", `/kb/spaces/${team.id}/pages`).then((res) => {
      const first = res.ok ? res.data.pages.filter((p) => p.parentId === null).sort((a, b) => a.position - b.position)[0] : undefined;
      if (first) navigate(hrefFor(first.id), { replace: true });
      else setEmpty(true);
    });
  }, [pageId, team]);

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

  const spaces = state.data.spaces.map((s) => ({ id: s.id, label: s.kind === "team" ? t("kb.team") : (s.name ?? "") }));

  return (
    <main className="mx-auto flex w-full max-w-[900px] flex-col gap-4 px-4 py-6">
      {pageId ? (
        <PageView key={pageId} pageId={pageId} me={me} hrefFor={hrefFor} spaces={spaces} onTreeChanged={notifyTreeChanged} />
      ) : empty && team ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-8">
          <p className="text-sm text-muted-foreground">{t("kb.emptyHint")}</p>
          <button
            type="button"
            className={button.primary}
            onClick={async () => {
              const res = await api<{ id: string }>("POST", `/kb/spaces/${team.id}/pages`, { title: "" });
              if (res.ok) { notifyTreeChanged(); navigate(hrefFor(res.data.id)); }
            }}
          >
            <Plus size={16} aria-hidden />
            {t("kb.newPage")}
          </button>
        </div>
      ) : (
        <Skeleton rows={6} />
      )}
    </main>
  );
}
