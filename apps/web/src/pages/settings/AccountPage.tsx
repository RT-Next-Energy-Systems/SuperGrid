// 我的帳號：連結 GitHub 帳號（OVR-2、data-model 已確認事項 1）與主題。
import { useState } from "react";
import { Segmented } from "../../components/app/Segmented";
import { button } from "../../components/app/styles";
import { ErrorText, SectionCard } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { authClient, type Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { type DisplayMode, setDisplayMode, useDevice } from "../../lib/device";
import { promptInstall, usePwa } from "../../lib/pwa";
import { useApi } from "../../lib/use-api";
import { type Theme, useTheme } from "../../lib/theme";
import { SettingsNav } from "./SettingsNav";

export function AccountPage({ me }: { me: Me }) {
  const { state, reload } = useApi<{ githubLogin: string | null; githubAvailable: boolean }>("/me/github");
  const search = useSearch();
  const [error, setError] = useState<ApiError | null>(null);
  const [theme, setTheme] = useTheme();
  const { mode } = useDevice();
  const pwa = usePwa();

  const status = search.get("github");

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
      <SettingsNav me={me} />
      <SectionCard title={t("account.github")}>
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
        <Segmented
          label={t("account.theme")}
          value={theme}
          onChange={(v: Theme) => setTheme(v)}
          options={[
            { value: "system", label: t("account.theme.system") },
            { value: "light", label: t("account.theme.light") },
            { value: "dark", label: t("account.theme.dark") },
          ]}
        />
      </SectionCard>
      <SectionCard title={t("account.display")}>
        <Segmented
          label={t("account.display")}
          value={mode}
          onChange={(v: DisplayMode) => setDisplayMode(v)}
          options={[
            { value: "auto", label: t("display.auto") },
            { value: "phone", label: t("display.phone") },
            { value: "tablet", label: t("display.tablet") },
            { value: "desktop", label: t("display.desktop") },
          ]}
        />
      </SectionCard>
      {pwa.canInstall && (
        <SectionCard title={t("pwa.title")}>
          <div>
            <button type="button" className={button.primary} onClick={() => void promptInstall()}>
              {t("pwa.install")}
            </button>
          </div>
        </SectionCard>
      )}
      <SectionCard title={me.name}>
        <div>
          <button
            type="button"
            className={button.secondary}
            onClick={async () => {
              await authClient.signOut();
              window.location.assign("/login");
            }}
          >
            {t("account.signOut")}
          </button>
        </div>
      </SectionCard>
    </main>
  );
}
