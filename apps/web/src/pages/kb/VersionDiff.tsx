// 版本歷史的雙欄預覽（KB-45）：左邊是所選版本、右邊是目前內容，標出文字的新增與刪除；確認後才還原。
// 顏色之外一律有符號與文字（＋、－ 與圖例），不只靠顏色（design.md 第 11 節）。
import { useMemo, useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { button } from "../../components/app/styles";
import { ErrorText, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { useApi } from "../../lib/use-api";
import { diffLines, diffStats } from "./diffLines";

interface VersionText {
  id: string;
  title: string;
  createdAt: string;
  text: string;
  current: string;
}

const lines = (text: string) => (text === "" ? [] : text.split("\n"));

export function VersionDiff({ pageId, versionId, canEdit, onBack, onRestored }: { pageId: string; versionId: string; canEdit: boolean; onBack: () => void; onRestored: () => void }) {
  const { state } = useApi<VersionText>(`/kb/pages/${pageId}/versions/${versionId}`);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const data = state.status === "ready" ? state.data : null;
  const rows = useMemo(() => (data ? diffLines(lines(data.text), lines(data.current)) : []), [data]);
  const stats = diffStats(rows);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" className={button.sm.ghost} onClick={onBack}>
          <G.chevronLeft size={16} aria-hidden />
          {t("kb.versions.back")}
        </button>
        {canEdit && data && (
          <button type="button" className={`${button.sm.primary} ml-auto`} onClick={() => setConfirm(true)}>
            {t("kb.restore")}
          </button>
        )}
      </div>
      {state.status === "loading" && <Skeleton rows={4} />}
      {state.status === "error" && <LoadError error={state.error} />}
      <ErrorText error={error} />
      {data && (
        <>
          <p className="text-xs text-muted-foreground" data-testid="diff-summary">
            {stats.added === 0 && stats.removed === 0 ? t("kb.diff.same") : t("kb.diff.summary", { added: stats.added, removed: stats.removed })}
          </p>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border text-xs" role="table" aria-label={t("kb.diff.label")}>
            <div role="columnheader" className="bg-muted px-2 py-1.5 font-medium">
              {t("kb.diff.snapshot", { time: formatRelative(data.createdAt) })}
            </div>
            <div role="columnheader" className="bg-muted px-2 py-1.5 font-medium">
              {t("kb.diff.current")}
            </div>
            {rows.length === 0 && (
              <div className="col-span-2 bg-card px-2 py-3 text-muted-foreground" role="row">
                {t("md.empty")}
              </div>
            )}
            {rows.map((r, i) => (
              <div key={i} role="row" className="contents">
                <div role="cell" className={`min-h-6 whitespace-pre-wrap break-words px-2 py-1 ${r.kind === "add" ? "bg-ok-soft text-foreground" : "bg-card"}`}>
                  {r.snapshot !== null && (
                    <>
                      {r.kind === "add" && <span aria-label={t("kb.diff.willAdd")} className="mr-1 font-mono text-ok">＋</span>}
                      {r.snapshot}
                    </>
                  )}
                </div>
                <div role="cell" className={`min-h-6 whitespace-pre-wrap break-words px-2 py-1 ${r.kind === "del" ? "bg-danger-soft text-foreground" : "bg-card"}`}>
                  {r.current !== null && (
                    <>
                      {r.kind === "del" && <span aria-label={t("kb.diff.willRemove")} className="mr-1 font-mono text-danger">－</span>}
                      {r.current}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono text-ok">＋</span> {t("kb.diff.willAdd")}　<span className="font-mono text-danger">－</span> {t("kb.diff.willRemove")}
          </p>
        </>
      )}
      <ConfirmDialog
        open={confirm}
        message={t("kb.restoreConfirm", { time: data ? formatRelative(data.createdAt) : "" })}
        confirmLabel={t("kb.restore")}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          const res = await api("POST", `/kb/pages/${pageId}/versions/${versionId}/restore`);
          if (!res.ok) return setError(res.error);
          onRestored();
        }}
      />
    </div>
  );
}
