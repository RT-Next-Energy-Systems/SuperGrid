// 頁面頂端的來源說明（KB-54、KB-55）：連結的頁面（雙向同步或複製）與從 repo 匯入的 Markdown（可重新同步或推送回 repo，#65）。
import { useState } from "react";
import { projectKbHref } from "../../components/app/PageSidebar";
import { button } from "../../components/app/styles";
import { G } from "../../components/app/glyphs";
import { ErrorText, Link } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";

interface BannerPage {
  id: string;
  canEdit: boolean;
  link: { mode: "sync" | "copy"; sourceId: string | null; sourceTitle: string | null; projectId?: string | null; status: "ok" | "forbidden" | "deleted" } | null;
  importSource: { path: string } | null;
}

export function SourceBanner({ page, onChanged, markdown }: { page: BannerPage; hrefFor: (id: string) => string; onChanged: () => void | Promise<void>; markdown?: () => string | null }) {
  const [error, setError] = useState<ApiError | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const link = page.link;

  async function call(path: string, after: (data: any) => string | null, body?: unknown) {
    setBusy(true);
    setError(null);
    setNote(null);
    const res = await api("POST", `/kb/pages/${page.id}/${path}`, body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setNote(after(res.data));
    await onChanged();
  }

  const sourceHref = link?.sourceId ? (link.projectId ? projectKbHref(link.projectId)(link.sourceId) : `/kb/${link.sourceId}`) : null;
  const message = !link
    ? null
    : link.status === "forbidden"
      ? t("kb.link.banner.forbidden")
      : link.status === "deleted"
        ? t("kb.link.banner.deleted")
        : t(link.mode === "sync" ? "kb.link.banner.sync" : "kb.link.banner.copy", { title: link.sourceTitle ?? "" });

  return (
    <div role="note" className="flex max-w-reading flex-col gap-1.5 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
      {link && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <G.link size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
          <span className="min-w-48 flex-1">{message}</span>
          {link.status === "ok" && sourceHref && (
            <Link href={sourceHref} className="inline-flex items-center whitespace-nowrap text-foreground hover:underline pointer-coarse:min-h-11">
              {t("kb.link.openSource")}
            </Link>
          )}
          {page.canEdit && (
            <button type="button" className={button.sm.ghost} disabled={busy} onClick={() => void call("unlink", () => null)}>
              {t("kb.link.unlink")}
            </button>
          )}
        </div>
      )}
      {page.importSource && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <G.sync size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
          <span className="min-w-48 flex-1 break-all font-mono text-xs">{t("kb.import.fromRepo", { path: page.importSource.path })}</span>
          {page.canEdit && (
            <button type="button" className={button.sm.ghost} disabled={busy} onClick={() => void call("resync", (d) => t(d.changed ? "kb.import.resynced" : "kb.import.upToDate"))}>
              {t("kb.import.resync")}
            </button>
          )}
          {page.canEdit && markdown && (
            <button
              type="button"
              className={button.sm.ghost}
              disabled={busy}
              onClick={() => {
                const md = markdown();
                if (md !== null) void call("push", () => t("kb.import.pushed"), { markdown: md });
              }}
            >
              {t("kb.import.push")}
            </button>
          )}
        </div>
      )}
      {note && <p className="text-xs">{note}</p>}
      <ErrorText error={error} />
    </div>
  );
}
