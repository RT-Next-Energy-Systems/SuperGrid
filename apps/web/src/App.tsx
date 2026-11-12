import { useEffect, useState } from "react";
import { Avatar } from "./components/app/Avatar";
import { button } from "./components/app/styles";
import { t } from "./i18n";
import { authClient, fetchMe, type Me, type MeResult } from "./lib/auth-client";
import { navigate, usePath } from "./lib/router";
import { LoginPage } from "./pages/LoginPage";
import { MembersRolesPage } from "./pages/settings/MembersRolesPage";

// 應用外框（側邊欄）在後續頁面實作時依 design.md 第 6 節加入。
export function App() {
  const [result, setResult] = useState<MeResult | null>(null);
  const path = usePath();

  useEffect(() => {
    void fetchMe().then(setResult);
  }, []);

  // 未登入者一律導向登入頁（AUTH-1）。
  useEffect(() => {
    if (result?.status === "signed-out" && path !== "/login") navigate("/login", { replace: true });
    if (result?.status === "signed-in" && path === "/login") navigate("/", { replace: true });
  }, [result, path]);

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
      <TopBar me={me} path={path} onSignedOut={() => setResult({ status: "signed-out" })} />
      {path === "/settings/members" ? <MembersRolesPage me={me} /> : null}
    </div>
  );
}

function canOpenSettings(me: Me) {
  return me.permissions.includes("system.roles.manage") || me.permissions.includes("system.members.manage");
}

function TopBar({ me, path, onSignedOut }: { me: Me; path: string; onSignedOut: () => void }) {
  const links = [
    { href: "/", label: t("nav.home") },
    ...(canOpenSettings(me) ? [{ href: "/settings/members", label: t("nav.settings") }] : []),
  ];
  return (
    <header className="flex h-12 items-center gap-4 border-b border-border bg-surface px-4">
      <span className="text-lead font-medium">{t("app.name")}</span>
      <nav className="flex flex-1 items-center gap-1">
        {links.map((link) => (
          <a
            key={link.href}
            href={link.href}
            aria-current={path === link.href ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              navigate(link.href);
            }}
            className={`${button.ghost} aria-[current=page]:font-medium aria-[current=page]:text-primary`}
          >
            {link.label}
          </a>
        ))}
      </nav>
      <div className="flex items-center gap-2">
        <Avatar name={me.name} src={me.avatarUrl} />
        <span className="hidden text-base text-secondary sm:inline">{me.name}</span>
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut();
            onSignedOut();
          }}
          className={button.ghost}
        >
          {t("account.signOut")}
        </button>
      </div>
    </header>
  );
}
