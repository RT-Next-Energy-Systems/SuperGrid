// 應用外殼（ADR 0055）：由 RTnexen UI Kit 的 <AppShell> 統一提供桌面雙層側欄（kit layout="dual"：第一層模組、第二層模組內容；v1.13.0 起沒有第二層內容的頁面自動隱藏第二層，目前只有專案與知識庫頁面會出現）、底部分頁、平板雙角落浮動控制與工具箱。
import { type ReactNode, useEffect, useState } from "react";
import { AppShell, type ShellTool, type SideNavProps } from "@kit/UI";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useUnread } from "../../lib/inbox";
import { usePrefs } from "../../lib/prefs";
import { navigate } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import type { ProjectSummary } from "../../pages/project/types";
import { useSettingsGroups } from "../../pages/settings/SettingsNav";
import { CommandPalette } from "./CommandPalette";
import { G, type Glyph } from "./glyphs";
import { PageSidebar } from "./PageSidebar";

const SETTINGS_ICON: Record<string, Glyph> = {
  "/settings/account": G.account,
  "/settings/ai": G.ai,
  "/settings/members": G.members,
  "/settings/departments": G.department,
  "/settings/integrations": G.integrations,
  "/settings/invitations": G.invitations,
  "/settings/server": G.server,
};

export function Shell({ me, path, children }: { me: Me; path: string; children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { sidebarPinned, sidebarProjectCount } = usePrefs();
  const unread = useUnread();
  const { state: projects, reload: reloadProjects } = useApi<{ projects: ProjectSummary[] }>("/projects");
  const settings = useSettingsGroups(me).filter((g) => g.items.length > 0);

  // 回到專案列表（可能剛新增或封存專案）時更新側邊欄的專案清單。
  useEffect(() => {
    if (path === "/projects") void reloadProjects();
  }, [path, reloadProjects]);

  const activeProjects =
    projects.status === "ready" ? projects.data.projects.filter((p) => p.status === "active" && !p.archivedAt) : [];
  const projectList = activeProjects.slice(0, sidebarProjectCount);

  // 順序同時決定手機／平板直式底部分頁列（前 3 項）與平板橫式左下浮動導覽（前 4 項）項目。
  const nav: SideNavProps["groups"] = [
    {
      title: "",
      items: [
        { href: "/", label: t("nav.home"), icon: <G.overview aria-hidden /> },
        {
          href: "/projects",
          label: t("nav.projects"),
          icon: <G.project aria-hidden />,
          children: projectList.map((p) => ({ href: `/projects/${p.id}`, label: p.name })),
        },
        // 知識庫頁面樹只在桌面第二層顯示（SideNavItem.panel），且只在 /kb/:pageId：/kb 總覽的內容本身就是同一份頁面樹，
        // 不傳 panel 讓 kit v1.13.0 隱藏第二層（patterns.md §1「同一份樹狀資料全頁只出現一次」「只在需要時出現」）。
        { href: "/kb", label: t("nav.kb"), icon: <G.kb aria-hidden />, panel: path === "/kb" ? undefined : <PageSidebar collapsible={false} /> },
        { href: "/calendar", label: t("nav.calendar"), icon: <G.calendarPage aria-hidden /> },
        { href: "/inbox", label: t("nav.inbox"), icon: <G.inbox aria-hidden />, badge: unread },
        // 個人便利貼（NOTE-1）。放最後，不改變底部分頁列與浮動導覽的前幾項。
        { href: "/notes", label: t("nav.notes"), icon: <G.note aria-hidden /> },
      ],
    },
  ];

  const tools: ShellTool[] = [
    { label: t("nav.inbox"), href: "/inbox", icon: <G.inbox aria-hidden />, badge: unread || undefined, group: t("toolbox.main") },
    { label: t("nav.home"), href: "/", icon: <G.overview aria-hidden />, group: t("toolbox.main") },
    { label: t("nav.projects"), href: "/projects", icon: <G.project aria-hidden />, group: t("toolbox.main") },
    { label: t("nav.kb"), href: "/kb", icon: <G.kb aria-hidden />, group: t("toolbox.main") },
    { label: t("nav.calendar"), href: "/calendar", icon: <G.calendarPage aria-hidden />, group: t("toolbox.main") },
    { label: t("nav.notes"), href: "/notes", icon: <G.note aria-hidden />, group: t("toolbox.main") },
    { label: t("nav.search"), icon: <G.search aria-hidden />, onClick: () => setPaletteOpen(true), group: t("toolbox.main") },
    ...activeProjects.slice(0, 12).map((p) => ({
      label: p.name,
      href: `/projects/${p.id}`,
      icon: <G.project aria-hidden />,
      group: t("toolbox.projects"),
    })),
    ...settings.flatMap((g) =>
      g.items.map((item) => {
        const Icon = SETTINGS_ICON[item.href] ?? G.settings;
        return {
          label: item.label,
          href: item.href,
          icon: <Icon aria-hidden />,
          group: `${t("nav.settings")}・${g.label}`,
        };
      }),
    ),
  ];

  return (
    <AppShell
      layout="dual"
      nav={nav}
      current={path}
      tools={tools}
      flush
      mobileHeader="minimal"
      brand={
        <a href="/" className="rounded-md font-brand text-xl uppercase italic tracking-brand hover:opacity-80">
          {t("app.name")}
        </a>
      }
      account={{ name: me.name, href: "/settings/account", src: me.avatarUrl ?? undefined }}
      pinned={sidebarPinned}
      onCommand={() => setPaletteOpen(true)}
      onUnread={() => navigate("/inbox")}
      unread={unread}
      homeHref="/"
    >
      {children}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </AppShell>
  );
}
