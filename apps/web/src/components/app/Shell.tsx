// 應用外框（design.md 第 6 節）：側邊欄 240px（可收合為 56px），頂列 48px；小於 768px 時側邊欄改為抽屜。
import { BookOpen, FolderKanban, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { t } from "../../i18n";
import { authClient, type Me } from "../../lib/auth-client";
import { Avatar } from "./Avatar";
import { CommandPalette } from "./CommandPalette";
import { Link } from "./ui";

function readCollapsed() {
  try {
    return localStorage.getItem("sg:sidebar") === "collapsed";
  } catch {
    return false;
  }
}

export function canOpenSettings(me: Me) {
  return ["system.roles.manage", "system.members.manage", "system.integrations.manage"].some((p) => me.permissions.includes(p));
}

export function Shell({ me, path, onSignedOut, children }: { me: Me; path: string; onSignedOut: () => void; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("sg:sidebar", collapsed ? "collapsed" : "expanded");
    } catch {
      /* 無痕模式 */
    }
  }, [collapsed]);

  useEffect(() => setDrawerOpen(false), [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const links = [
    { href: "/", label: t("nav.home"), icon: LayoutDashboard, active: path === "/" },
    { href: "/projects", label: t("nav.projects"), icon: FolderKanban, active: path.startsWith("/projects") },
    { href: "/kb", label: t("nav.kb"), icon: BookOpen, active: path.startsWith("/kb") },
    ...(canOpenSettings(me)
      ? [{ href: me.permissions.includes("system.roles.manage") || me.permissions.includes("system.members.manage") ? "/settings/members" : "/settings/integrations", label: t("nav.settings"), icon: Settings, active: path.startsWith("/settings") && path !== "/settings/account" }]
      : []),
  ];

  const nav = (compact: boolean) => (
    <nav aria-label={t("app.name")} className="flex flex-1 flex-col gap-0.5 px-2 py-2">
      {links.map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          title={compact ? label : undefined}
          className={`flex h-9 items-center gap-3 rounded-control px-2.5 text-base transition-colors duration-120 ease-out focus-visible:shadow-[0_0_0_2px_var(--nav-text-active)] focus-visible:outline-none ${
            active ? "bg-[var(--nav-active-bg)] font-medium text-[var(--nav-text-active)]" : "text-[var(--nav-text)] hover:bg-[var(--nav-active-bg)]"
          }`}
        >
          <Icon size={20} strokeWidth={1.5} aria-hidden className="shrink-0" />
          {!compact && <span className="truncate">{label}</span>}
          {compact && <span className="sr-only">{label}</span>}
        </Link>
      ))}
    </nav>
  );

  const userBlock = (compact: boolean) => (
    <div className="flex flex-col gap-0.5 border-t border-[var(--nav-border)] px-2 py-2">
      <Link
        href="/settings/account"
        aria-current={path === "/settings/account" ? "page" : undefined}
        title={compact ? t("nav.account") : undefined}
        className="flex h-9 items-center gap-3 rounded-control px-2 text-base text-[var(--nav-text)] hover:bg-[var(--nav-active-bg)] focus-visible:shadow-[0_0_0_2px_var(--nav-text-active)] focus-visible:outline-none"
      >
        <Avatar name={me.name} src={me.avatarUrl} />
        {!compact && <span className="truncate">{me.name}</span>}
        {compact && <span className="sr-only">{t("nav.account")}</span>}
      </Link>
      <button
        type="button"
        onClick={async () => {
          await authClient.signOut();
          onSignedOut();
        }}
        title={compact ? t("account.signOut") : undefined}
        className="flex h-9 items-center gap-3 rounded-control px-2.5 text-base text-[var(--nav-muted)] hover:bg-[var(--nav-active-bg)] focus-visible:shadow-[0_0_0_2px_var(--nav-text-active)] focus-visible:outline-none"
      >
        <LogOut size={20} strokeWidth={1.5} aria-hidden />
        {!compact ? <span>{t("account.signOut")}</span> : <span className="sr-only">{t("account.signOut")}</span>}
      </button>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-page text-primary">
      {/* 桌面側邊欄 */}
      <aside
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-[var(--nav-border)] bg-[var(--nav-bg)] md:flex ${collapsed ? "w-14" : "w-60"}`}
      >
        <div className="flex h-12 items-center justify-between px-3">
          {!collapsed && <span className="text-lead font-medium text-[var(--nav-text-active)]">{t("app.name")}</span>}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
            className="inline-flex size-8 items-center justify-center rounded-control text-[var(--nav-muted)] hover:bg-[var(--nav-active-bg)] focus-visible:shadow-[0_0_0_2px_var(--nav-text-active)] focus-visible:outline-none"
          >
            {collapsed ? <PanelLeftOpen size={18} strokeWidth={1.5} aria-hidden /> : <PanelLeftClose size={18} strokeWidth={1.5} aria-hidden />}
          </button>
        </div>
        {nav(collapsed)}
        {userBlock(collapsed)}
      </aside>

      {/* 手機抽屜 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label={t("task.close")} className="absolute inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-[var(--nav-bg)]">
            <div className="flex h-12 items-center px-4 text-lead font-medium text-[var(--nav-text-active)]">{t("app.name")}</div>
            {nav(false)}
            {userBlock(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-4">
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-control text-secondary hover:bg-subtle focus-visible:shadow-focus focus-visible:outline-none md:hidden"
            aria-label={t("nav.menu")}
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={20} strokeWidth={1.5} aria-hidden />
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="inline-flex h-8 items-center gap-2 rounded-control border border-border bg-page px-3 text-base text-secondary hover:border-border-strong focus-visible:shadow-focus focus-visible:outline-none"
          >
            <Search size={16} strokeWidth={1.5} aria-hidden />
            <span>{t("nav.search")}</span>
            <kbd className="hidden rounded border border-border px-1 font-mono text-caption text-muted sm:inline">Ctrl K</kbd>
          </button>
        </header>
        <div className="min-w-0 flex-1">{children}</div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
