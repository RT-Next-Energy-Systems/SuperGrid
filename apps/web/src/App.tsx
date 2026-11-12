import { useEffect, useState } from "react";
import { Avatar } from "./components/app/Avatar";
import { t } from "./i18n";
import { authClient, fetchMe, type MeResult } from "./lib/auth-client";
import { LoginPage } from "./pages/LoginPage";

// 應用外框（側邊欄、路由）在後續頁面實作時加入。目前只處理登入狀態（AUTH-1）。
export function App() {
  const [result, setResult] = useState<MeResult | null>(null);

  useEffect(() => {
    void fetchMe().then(setResult);
  }, []);

  // 未登入者一律導向登入頁。
  useEffect(() => {
    if (result?.status === "signed-out" && window.location.pathname !== "/login") {
      window.history.replaceState(null, "", "/login");
    }
    if (result?.status === "signed-in" && window.location.pathname === "/login") {
      window.history.replaceState(null, "", "/");
    }
  }, [result]);

  if (!result) {
    // 載入中：與頂列同尺寸的骨架（design.md 第 9 節）。
    return <div aria-hidden className="h-12 border-b border-border bg-surface" />;
  }
  if (result.status !== "signed-in") {
    return <LoginPage unavailable={result.status === "error"} />;
  }

  const { me } = result;
  return (
    <div className="min-h-dvh bg-page text-primary">
      <header className="flex h-12 items-center justify-between border-b border-border bg-surface px-4">
        <span className="text-lead font-medium">{t("app.name")}</span>
        <div className="flex items-center gap-2">
          <Avatar name={me.name} src={me.avatarUrl} />
          <span className="text-base text-secondary">{me.name}</span>
          <button
            type="button"
            onClick={async () => {
              await authClient.signOut();
              setResult({ status: "signed-out" });
            }}
            className="h-8 rounded-control px-3 text-base text-secondary transition-colors duration-120 ease-out hover:bg-subtle focus-visible:shadow-focus focus-visible:outline-none"
          >
            {t("account.signOut")}
          </button>
        </div>
      </header>
    </div>
  );
}
