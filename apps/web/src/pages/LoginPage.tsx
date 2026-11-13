import { useState } from "react";
import { t } from "../i18n";
import { safeNext, signInWithGoogle } from "../lib/auth-client";

export function LoginPage({ unavailable = false }: { unavailable?: boolean }) {
  const denied = new URLSearchParams(window.location.search).has("error");
  const [pending, setPending] = useState(false);

  const error = unavailable ? t("login.unavailable") : denied ? t("login.denied") : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="flex w-full max-w-80 flex-col items-center gap-6">
        <div className="flex items-center gap-3">
          <span aria-hidden className="inline-flex size-9 items-center justify-center rounded-md bg-primary text-base font-medium text-primary-foreground">
            S
          </span>
          <h1 className="text-xl font-medium text-foreground">{t("app.name")}</h1>
        </div>
        {error && (
          <p role="alert" className="w-full rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            await signInWithGoogle(safeNext(new URLSearchParams(window.location.search).get("next")));
            setPending(false);
          }}
          className="h-9 w-full rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors duration-120 ease-out hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60"
        >
          {t("login.signInWithGoogle")}
        </button>
      </div>
    </main>
  );
}
