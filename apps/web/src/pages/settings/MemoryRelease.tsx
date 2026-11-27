// 釋放記憶體（SYS-6）：「記憶體」分頁底部的按鈕。按下後 api 立刻回收自己的行程記憶體，並請主機的
// memory-release.sh 清頁面快取、整理碎片；主機處理完（通常 2 到 4 秒）才顯示前後的可用記憶體。
// 沒有權限的人看不到按鈕；主機服務沒在跑時仍可按（只回收 api 行程），並說明原因。
import { useRef, useState } from "react";
import { button } from "../../components/app/styles";
import { ErrorText, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import { useApi, useInterval } from "../../lib/use-api";

interface MemoryInfo {
  supported: boolean;
  canRelease?: boolean;
  hostAvailable?: boolean;
  pending?: boolean;
  last?: { id: string; at: string; availableBefore: number; availableAfter: number; freedCache: number } | null;
  cooldownSeconds?: number;
}

interface ReleaseResult {
  id: string;
  api: { rssBefore: number; rssAfter: number };
  hostRequested: boolean;
}

/** 等主機回報的上限：腳本每 2 秒看一次請求，超過這個時間就不再等。 */
const WAIT_MS = 20_000;
const POLL_MS = 1000;

export function MemoryRelease() {
  const { state, reload } = useApi<MemoryInfo>("/server-status/memory");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<ReleaseResult | null>(null);
  const waitUntil = useRef(0);
  const [waiting, setWaiting] = useState(false);

  const info = state.status === "ready" ? state.data : null;
  const hostDone = Boolean(result && info?.last?.id === result.id);

  // 送出後每秒查一次，直到主機回報同一個請求（或逾時）。
  useInterval(
    () => {
      if (Date.now() > waitUntil.current) setWaiting(false);
      else void reload();
    },
    waiting && !hostDone ? POLL_MS : null,
  );

  if (!info || !info.canRelease) return null;

  async function release() {
    setBusy(true);
    setError(null);
    const res = await api<ReleaseResult>("POST", "/server-status/memory/release");
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setResult(res.data);
    if (res.data.hostRequested) {
      waitUntil.current = Date.now() + WAIT_MS;
      setWaiting(true);
    }
    void reload();
  }

  const last = hostDone ? info.last : null;
  const hostMissing = !info.hostAvailable;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3" data-testid="memory-release">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t("server.memory.releaseNote")}</p>
        <button type="button" className={button.secondary} disabled={busy || (waiting && !hostDone)} onClick={() => void release()} data-testid="memory-release-button">
          {busy || (waiting && !hostDone) ? t("server.memory.releasing") : t("server.memory.release")}
        </button>
      </div>
      {hostMissing && <p className="text-xs text-muted-foreground">{t("server.memory.hostDown")}</p>}
      <ErrorText error={error} />
      {result && (
        <ul role="status" aria-live="polite" className="flex flex-col gap-1 text-xs text-muted-foreground tabular-nums" data-testid="memory-release-result">
          <li>
            <StatusDot tone="ok">{t("server.memory.apiDone", { before: formatBytes(result.api.rssBefore), after: formatBytes(result.api.rssAfter) })}</StatusDot>
          </li>
          {result.hostRequested && (
            <li>
              {last ? (
                <StatusDot tone="ok">{t("server.memory.hostDone", { freed: formatBytes(last.freedCache), before: formatBytes(last.availableBefore), after: formatBytes(last.availableAfter) })}</StatusDot>
              ) : waiting ? (
                <StatusDot tone="idle">{t("server.memory.hostWaiting")}</StatusDot>
              ) : (
                <StatusDot tone="warn">{t("server.memory.hostTimeout")}</StatusDot>
              )}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
