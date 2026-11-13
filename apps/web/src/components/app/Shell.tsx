// 應用外框（design.md 第 6 節，沿用 Circle 的 MainLayout 與側邊欄結構）：
// 側邊欄 244px，右側為圓角內容殼；小於 768px 時側邊欄改為抽屜。
import {
  BookOpen,
  ChevronRight,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { authClient, type Me } from "../../lib/auth-client";
import { type Theme, useTheme } from "../../lib/theme";
import { useApi } from "../../lib/use-api";
import type { ProjectSummary } from "../../pages/project/types";
import { Avatar } from "./Avatar";
import { CommandPalette } from "./CommandPalette";
import { PageSidebar } from "./PageSidebar";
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

const THEMES: Theme[] = ["system", "light", "dark"];
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon } as const;

const focus = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
const navItem = `flex h-8 items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focus}`;
const navActive = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";
const sideIcon = `inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent ${focus}`;

export function Shell({ me, path, onSignedOut, children }: { me: Me; path: string; onSignedOut: () => void; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [theme, setTheme] = useTheme();
  const { state: projects, reload: reloadProjects } = useApi<{ projects: ProjectSummary[] }>("/projects");

  useEffect(() => {
    try {
      localStorage.setItem("sg:sidebar", collapsed ? "collapsed" : "expanded");
    } catch {
      /* 無痕模式 */
    }
  }, [collapsed]);

  useEffect(() => setDrawerOpen(false), [path]);
  // 換頁後把焦點移到內容區，讓鍵盤與螢幕閱讀器使用者從新頁面開頭開始（WCAG）。
  const main = useRef<HTMLDivElement>(null);
  const firstPath = useRef(path);
  useEffect(() => {
    if (firstPath.current !== path) main.current?.focus({ preventScroll: true });
    firstPath.current = path;
  }, [path]);
  // 回到專案列表（可能剛新增或封存專案）時更新側邊欄的專案清單。
  useEffect(() => {
    if (path === "/projects") void reloadProjects();
  }, [path, reloadProjects]);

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

  const settingsHref =
    me.permissions.includes("system.roles.manage") || me.permissions.includes("system.members.manage") ? "/settings/members" : "/settings/integrations";
  const settingsActive = path.startsWith("/settings") && path !== "/settings/account";
  const projectList = projects.status === "ready" ? projects.data.projects.slice(0, 8) : [];
  const ThemeIcon = THEME_ICON[theme];
  const nextTheme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
  const themeLabel = t("nav.theme", { theme: t(`account.theme.${theme}` as const) });

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <span aria-hidden className="inline-flex size-6 items-center justify-center rounded-md bg-primary text-xs font-medium text-primary-foreground">
          S
        </span>
        <span className="flex-1 text-sm font-medium">{t("app.name")}</span>
        <button type="button" className={`${sideIcon} max-md:hidden`} aria-label={t("nav.collapse")} onClick={() => setCollapsed(true)}>
          <PanelLeftClose size={16} aria-hidden />
        </button>
      </div>
      <nav aria-label={t("app.name")} className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-1">
        <Link href="/" aria-current={path === "/" ? "page" : undefined} className={`${navItem} ${path === "/" ? navActive : ""}`}>
          <LayoutDashboard size={16} aria-hidden className="shrink-0" />
          {t("nav.home")}
        </Link>
        <div className="flex items-center">
          <Link href="/projects" aria-current={path === "/projects" ? "page" : undefined} className={`${navItem} flex-1 ${path === "/projects" ? navActive : ""}`}>
            <FolderKanban size={16} aria-hidden className="shrink-0" />
            {t("nav.projects")}
          </Link>
          {projectList.length > 0 && (
            <button
              type="button"
              onClick={() => setProjectsOpen((v) => !v)}
              aria-expanded={projectsOpen}
              aria-label={projectsOpen ? t("nav.collapseProjects") : t("nav.expandProjects")}
              className={`ml-0.5 ${sideIcon}`}
            >
              <ChevronRight size={16} aria-hidden className={`transition-transform duration-120 ease-out ${projectsOpen ? "rotate-90" : ""}`} />
            </button>
          )}
        </div>
        {projectsOpen && projectList.length > 0 && (
          <ul className="ml-4 flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
            {projectList.map((p) => {
              const active = path === `/projects/${p.id}` || path.startsWith(`/projects/${p.id}/`);
              return (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} aria-current={active ? "page" : undefined} className={`${navItem} ${active ? navActive : "text-muted-foreground"}`}>
                    <span className="truncate">{p.name}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/kb" aria-current={path.startsWith("/kb") ? "page" : undefined} className={`${navItem} ${path.startsWith("/kb") ? navActive : ""}`}>
          <BookOpen size={16} aria-hidden className="shrink-0" />
          {t("nav.kb")}
        </Link>
        {canOpenSettings(me) && (
          <Link href={settingsHref} aria-current={settingsActive ? "page" : undefined} className={`${navItem} ${settingsActive ? navActive : ""}`}>
            <Settings size={16} aria-hidden className="shrink-0" />
            {t("nav.settings")}
          </Link>
        )}
        <PageSidebar />
      </nav>
      <div className="shrink-0 px-2 pb-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className={`flex h-8 w-full items-center gap-2 rounded-md border bg-background px-2 text-sm text-muted-foreground hover:bg-accent ${focus}`}
        >
          <Search size={16} aria-hidden />
          <span className="flex-1 text-left">{t("nav.search")}</span>
          <kbd className="font-mono text-xs">Ctrl K</kbd>
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-1 border-t border-sidebar-border p-2">
        <Link
          href="/settings/account"
          aria-current={path === "/settings/account" ? "page" : undefined}
          className={`${navItem} min-w-0 flex-1 ${path === "/settings/account" ? navActive : ""}`}
        >
          <Avatar name={me.name} src={me.avatarUrl} />
          <span className="truncate">{me.name}</span>
        </Link>
        <button type="button" onClick={() => setTheme(nextTheme)} title={themeLabel} aria-label={themeLabel} className={sideIcon}>
          <ThemeIcon size={16} aria-hidden />
        </button>
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut();
            onSignedOut();
          }}
          title={t("account.signOut")}
          aria-label={t("account.signOut")}
          className={sideIcon}
        >
          <LogOut size={16} aria-hidden />
        </button>
      </div>
    </div>
  );

  const iconButton = `size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground ${focus}`;

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        {t("nav.skip")}
      </a>
      {/* 桌面側邊欄（可完全收起） */}
      {!collapsed && <aside className="hidden w-[244px] shrink-0 md:block">{sidebar}</aside>}

      {/* 手機抽屜 */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label={t("task.close")} className="absolute inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[260px] shadow-lg">{sidebar}</aside>
        </div>
      )}

      <div className={`min-w-0 flex-1 md:p-1 ${collapsed ? "" : "md:pl-0"}`}>
        <div className="flex h-full flex-col overflow-hidden bg-container md:rounded-md md:border">
          {/* 只在手機或側邊欄收起時顯示，放開合鈕 */}
          <header className={`flex h-9 shrink-0 items-center gap-1 px-2 ${collapsed ? "" : "md:hidden"}`}>
            <button type="button" className={`${iconButton} inline-flex md:hidden`} aria-label={t("nav.menu")} onClick={() => setDrawerOpen(true)}>
              <Menu size={16} aria-hidden />
            </button>
            <button type="button" className={`${iconButton} hidden md:inline-flex`} aria-label={t("nav.expand")} onClick={() => setCollapsed(false)}>
              <PanelLeftOpen size={16} aria-hidden />
            </button>
          </header>
          <div id="main" ref={main} tabIndex={-1} className="min-h-0 flex-1 overflow-auto outline-none">
            {children}
          </div>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
