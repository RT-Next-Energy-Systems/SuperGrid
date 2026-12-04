// OAuth 同意頁（ADR 0042）：AI 客戶端（claude.ai、Claude Code 等）要求存取時，成員在這裡選範圍並允許或拒絕。
// 顯示客戶端身分的主機（CIMD 網址的主機，不是它自稱的名字）與回傳網址的主機；loopback 另外警告。
import { useEffect, useState } from "react";
import { AiScopeFields, type AiMode, type AiScopeValue } from "../components/app/AiScopeFields";
import { G } from "../components/app/glyphs";
import { button } from "../components/app/styles";
import { LoadError, Skeleton } from "../components/app/ui";
import { t, tx } from "../i18n";
import { api, type ApiError } from "../lib/api";
import type { Me } from "../lib/auth-client";

interface RequestInfo {
  client: { name: string; host: string; kind: "cimd" | "dcr"; redirectHost: string; loopback: boolean };
  requestedMode: AiMode;
  projects: { id: string; name: string }[];
  defaults: { expiresInDays: number };
}

const MODES: AiMode[] = ["read", "write", "delete"];
const GRANT_DAYS = ["30", "90", "365"];

export function OAuthConsentPage({ me }: { me: Me }) {
  const search = window.location.search;
  const params = Object.fromEntries(new URLSearchParams(search));
  const [info, setInfo] = useState<RequestInfo | null>(null);
  const [error, setError] = useState<{ error: ApiError; status: number } | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<AiScopeValue>({ mode: "write", projectIds: [], kb: false, days: "90" });

  const go = (url: string) => {
    setLeaving(new URL(url).host);
    window.location.assign(url);
  };

  useEffect(() => {
    void api<RequestInfo | { redirect: string }>("GET", `/oauth/authorize/request${search}`).then((res) => {
      if (!res.ok) return setError(res);
      if ("redirect" in res.data) return go(res.data.redirect);
      const data = res.data;
      setInfo(data);
      setScope((s) => ({ ...s, mode: data.requestedMode, days: String(data.defaults.expiresInDays) }));
    });
  }, [search]);

  async function decide(approve: boolean) {
    setBusy(true);
    const res = await api<{ redirect: string }>("POST", "/oauth/authorize/decision", {
      params,
      approve,
      mode: scope.mode,
      projectIds: scope.projectIds,
      kb: scope.kb,
      expiresInDays: Number(scope.days),
    });
    if (!res.ok) {
      setBusy(false);
      return setError(res);
    }
    go(res.data.redirect);
  }

  return (
    <main className="flex min-h-dvh items-start justify-center bg-background px-4 pt-[max(env(safe-area-inset-top),48px)] pb-12 text-foreground">
      <div className="flex w-full max-w-lg flex-col gap-5">
        <p className="font-brand text-xl uppercase italic tracking-brand">{t("app.name")}</p>
        {error && (error.status === 0 || error.status >= 500) ? (
          // 斷線或伺服器錯誤不是授權要求無效：給重試（重新載入會重讀同一個授權要求）
          <LoadError error={error.error} />
        ) : error ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("oauth.invalid", { code: tx(`oauth.error.${error.error.error}`, error.error.error) })}
          </p>
        ) : leaving ? (
          <p className="text-sm text-muted-foreground">{t("oauth.redirecting", { host: leaving })}</p>
        ) : !info ? (
          <Skeleton rows={4} />
        ) : (
          <section className="flex flex-col gap-4 rounded-card border bg-card p-5">
            <div className="flex flex-col gap-1">
              <h1 className="text-lg font-semibold">{t("oauth.title", { client: info.client.name })}</h1>
              <p className="text-sm text-muted-foreground">{t("oauth.from", { host: info.client.host })}</p>
              <p className="text-sm text-muted-foreground">{t("oauth.as", { name: me.name })}</p>
            </div>
            {info.client.loopback ? (
              <p className="flex gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
                <G.warning size={16} aria-hidden className="mt-0.5 shrink-0" />
                {t("oauth.loopback", { host: info.client.redirectHost })}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{t("oauth.redirect", { host: info.client.redirectHost })}</p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <AiScopeFields
                idPrefix="oauth"
                value={scope}
                onChange={setScope}
                projects={info.projects}
                modes={MODES.slice(0, MODES.indexOf(info.requestedMode) + 1)}
                days={GRANT_DAYS}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t("oauth.scopeHint")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className={button.primary} onClick={() => void decide(true)}>
                {t("oauth.allow")}
              </button>
              <button type="button" disabled={busy} className={button.secondary} onClick={() => void decide(false)}>
                {t("oauth.deny")}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
