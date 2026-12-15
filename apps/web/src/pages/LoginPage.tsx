// 登入頁（AUTH-1）：品牌與 Google 登入。沒有說明文字（design.md 2.1）。
import { Landmark } from "@kit/UI";
import { useState } from "react";
import { G } from "../components/app/glyphs";
import { t } from "../i18n";
import { safeNext, signInWithGoogle } from "../lib/auth-client";

/** Google 的 G 標誌必須維持官方四色，不跟主題變色。 */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

// 被擋下的帳號（不在授權名單）才會看到的彩蛋（#98）：誘人的次要連結，點了在新分頁播 Rick Roll。
// 不影響選錯帳號的成員：錯誤訊息直接指向主要的 Google 按鈕，而 Google 每次都會出帳號選擇器（prompt: select_account）。
const RICKROLL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

export function LoginPage({ unavailable = false }: { unavailable?: boolean }) {
  const denied = new URLSearchParams(window.location.search).has("error");
  const [pending, setPending] = useState(false);

  const error = unavailable ? t("login.unavailable") : denied ? t("login.denied") : null;

  return (
    <div className="grid min-h-dvh bg-background pt-[env(safe-area-inset-top)] text-foreground lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* ui-kit-allow: shell-panel-page-subnav 登入頁不在 AppShell 內，這是品牌裝飾欄不是導覽 */}
      <Landmark as="aside" label={t("login.brand")} className="relative hidden items-center justify-center overflow-hidden border-r border-sidebar-border bg-sidebar lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60 [background-image:linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
        />
        <p className="relative font-brand text-5xl uppercase italic tracking-brand">{t("app.name")}</p>
      </Landmark>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <p className="font-brand text-2xl uppercase italic tracking-brand lg:hidden">{t("app.name")}</p>
          {error && (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          {denied && !unavailable && (
            <a
              href={RICKROLL}
              target="_blank"
              rel="noopener noreferrer"
              className="-my-3 inline-flex min-h-11 items-center gap-1 self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("login.guestPass")}
              <G.external size={14} aria-hidden />
            </a>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              await signInWithGoogle(safeNext(new URLSearchParams(window.location.search).get("next")));
              setPending(false);
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-3 rounded-md border bg-background px-4 text-sm font-medium shadow-xs dark:bg-foreground/5 dark:hover:bg-foreground/10 transition-colors duration-120 ease-out hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
          >
            <GoogleMark />
            {t("login.signInWithGoogle")}
          </button>
        </div>
      </main>
    </div>
  );
}
