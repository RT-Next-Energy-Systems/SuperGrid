// 我的帳號：連結 GitHub 帳號（OVR-2、data-model 已確認事項 1）與主題。
import { useEffect, useState } from "react";
import { button, select } from "../../components/app/styles";
import { ErrorText, Field, SectionCard } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { applyTheme, readTheme, type Theme } from "../../lib/theme";
import { SettingsNav } from "./SettingsNav";

export function AccountPage({ me }: { me: Me }) {
  const { state, reload } = useApi<{ githubLogin: string | null; githubAvailable: boolean }>("/me/github");
  const search = useSearch();
  const [error, setError] = useState<ApiError | null>(null);
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => applyTheme(theme), [theme]);

  const status = search.get("github");

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6">
      <SettingsNav me={me} />
      <SectionCard title={t("account.github")}>
        <p className="text-xs text-muted-foreground">{t("account.githubHint")}</p>
        {status === "taken" && <p role="alert" className="text-xs text-danger">{t("account.githubTaken")}</p>}
        {status === "error" && <p role="alert" className="text-xs text-danger">{t("account.githubError")}</p>}
        {state.status === "ready" && (
          <div className="flex flex-wrap items-center gap-2">
            {state.data.githubLogin ? (
              <>
                <span className="text-sm">{t("account.githubLinked", { login: state.data.githubLogin })}</span>
                <button
                  type="button"
                  className={button.secondary}
                  onClick={async () => {
                    const res = await api("DELETE", "/me/github");
                    if (!res.ok) return setError(res.error);
                    await reload();
                  }}
                >
                  {t("account.githubDisconnect")}
                </button>
              </>
            ) : state.data.githubAvailable ? (
              <a href="/api/me/github/connect" className={button.primary}>
                {t("account.githubConnect")}
              </a>
            ) : (
              <span className="text-xs text-muted-foreground">{t("error.github_unavailable")}</span>
            )}
          </div>
        )}
        <ErrorText error={error} />
      </SectionCard>
      <SectionCard title={t("account.theme")}>
        <Field label={t("account.theme")} htmlFor="acc-theme">
          <select id="acc-theme" className={`${select} w-40`} value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
            <option value="system">{t("account.theme.system")}</option>
            <option value="light">{t("account.theme.light")}</option>
            <option value="dark">{t("account.theme.dark")}</option>
          </select>
        </Field>
      </SectionCard>
    </main>
  );
}
