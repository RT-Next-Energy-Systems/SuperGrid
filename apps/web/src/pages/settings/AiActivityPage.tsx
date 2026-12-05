// AI 的操作紀錄（ADR 0041）：獨立頁面，一次載入一批、按「載入更多」往前翻，不會無限拉長設定頁。
// 預設只看會改東西的操作；可切到含讀取。
import { useCallback, useEffect, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Badge, Link, LoadError, Skeleton } from "../../components/app/ui";
import { t, tx } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { formatFullDate, formatRelative } from "../../lib/format";
import { showToast } from "../../lib/toast";
import { SettingsPage } from "./SettingsNav";

interface Action {
  id: number;
  tokenId: string;
  tokenName: string;
  tool: string;
  level: 1 | 2 | 3;
  outcome: string;
  summary: string;
  canUndo: boolean;
  undoneAt: string | null;
  createdAt: string;
}

const PAGE = 30;

export function AiActivityPage({ me }: { me: Me }) {
  const [scope, setScope] = useState<"writes" | "all">("writes");
  const [rows, setRows] = useState<Action[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const query = useCallback(
    (before?: number) => {
      const p = new URLSearchParams({ limit: String(PAGE) });
      if (scope === "writes") p.set("minLevel", "2");
      if (before) p.set("before", String(before));
      return `/ai/actions?${p}`;
    },
    [scope],
  );

  const seq = useRef(0);
  const load = useCallback(
    async (before?: number) => {
      const id = ++seq.current;
      setLoading(true);
      const res = await api<{ actions: Action[] }>("GET", query(before));
      if (id !== seq.current) return;
      setLoading(false);
      if (!res.ok) return setError(res.error);
      setError(null);
      setRows((prev) => (before ? [...prev, ...res.data.actions] : res.data.actions));
      setMore(res.data.actions.length === PAGE);
    },
    [query],
  );

  // 換篩選就從頭載入。
  useEffect(() => {
    setRows([]);
    void load();
  }, [load]);

  async function undo(a: Action) {
    const res = await api("POST", `/ai/actions/${a.id}/undo`);
    if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
    else setRows((prev) => prev.map((r) => (r.id === a.id ? { ...r, canUndo: false, undoneAt: new Date().toISOString() } : r)));
  }

  return (
    <SettingsPage me={me}>
      <div className="flex flex-col gap-3">
        <Link href="/settings/ai" className="inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <G.chevronLeft size={16} aria-hidden />
          {t("ai.actions.back")}
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="text-base font-medium">{t("ai.actions")}</h2>
          <div className="flex-1" />
          <Segmented
            label={t("ai.actions.filter")}
            value={scope}
            onChange={setScope}
            options={[
              { value: "writes", label: t("ai.actions.writes") },
              { value: "all", label: t("ai.actions.all") },
            ]}
          />
        </div>
      </div>

      <div className="rounded-card border bg-card px-4 py-2">
        {error && <LoadError error={error} />}
        {!error && loading && rows.length === 0 && <Skeleton rows={5} />}
        {!error && !loading && rows.length === 0 && <EmptyState>{t("ai.actions.empty")}</EmptyState>}
        {rows.length > 0 && (
          <ul className="flex flex-col">
            {rows.map((a) => (
              <li key={a.id} className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    {/* 失敗時 summary 存的是錯誤代碼，標題改用工具名，代碼放到提示裡 */}
                    <span className="truncate text-sm" title={a.outcome === "error" ? a.summary : undefined}>
                      {a.outcome === "error" ? a.tool : a.summary || a.tool}
                    </span>
                    {a.level === 3 && <Badge tone="warn">{t("ai.level.3")}</Badge>}
                    {a.outcome !== "ok" && <span className="shrink-0 text-xs text-danger">{tx(`ai.outcome.${a.outcome}`, a.outcome)}</span>}
                  </div>
                  <span className="truncate text-xs text-muted-foreground" title={formatFullDate(a.createdAt)}>
                    {a.tokenName} ・ {formatRelative(a.createdAt)}
                  </span>
                </div>
                {a.undoneAt ? (
                  <span className="shrink-0 text-xs text-muted-foreground">{t("ai.undone")}</span>
                ) : (
                  a.canUndo && (
                    <button type="button" className={button.sm.ghost} onClick={() => void undo(a)}>
                      <G.undo size={14} aria-hidden />
                      {t("ai.undo")}
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
        {more && (
          <div className="flex justify-center py-2">
            <button type="button" disabled={loading} className={button.sm.secondary} onClick={() => void load(rows[rows.length - 1]?.id)}>
              {t("ai.actions.more")}
            </button>
          </div>
        )}
      </div>
    </SettingsPage>
  );
}
