import { useState } from "react";
import { t } from "../i18n";
import { signInWithGoogle } from "../lib/auth-client";

export function LoginPage({ unavailable = false }: { unavailable?: boolean }) {
  const denied = new URLSearchParams(window.location.search).has("error");
  const [pending, setPending] = useState(false);

  const error = unavailable ? t("login.unavailable") : denied ? t("login.denied") : null;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-page px-4">
      <div className="flex w-full max-w-80 flex-col items-center gap-6">
        <h1 className="text-h1 font-medium text-primary">{t("app.name")}</h1>
        {error && (
          <p role="alert" className="w-full rounded-control bg-danger-soft px-3 py-2 text-base text-danger">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            await signInWithGoogle();
            setPending(false);
          }}
          className="h-9 w-full rounded-control bg-accent px-4 text-base font-medium text-on-accent transition-colors duration-120 ease-out hover:bg-accent-hover focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-60"
        >
          {t("login.signInWithGoogle")}
        </button>
      </div>
    </main>
  );
}
