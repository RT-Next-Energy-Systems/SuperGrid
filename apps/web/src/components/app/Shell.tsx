// 應用外框（design.md 第 6 節，沿用 Circle 的 MainLayout 與側邊欄結構）：
// 依裝置類型（lib/device.ts）換版型（mobile-tablet.md）：
// 電腦：左側 52px 的 rail，展開時 244px 蓋在內容上；手機與平板：頂端精簡列 + 底部浮動膠囊分頁列 + 抽屜
// （平板與手機同一種樣式，但依直式／橫式調整格數、標籤、膠囊寬度與抽屜寬度，mobile-tablet.md 第 3 節）。
import { OfflineBanner } from "./OfflineBanner";
import { G } from "./glyphs";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useDevice, useMinWidth } from "../../lib/device";
import { getPrefs } from "../../lib/prefs";
import { usePwa } from "../../lib/pwa";
import { useUnread } from "../../lib/inbox";
import { useApi } from "../../lib/use-api";
import type { ProjectSummary } from "../../pages/project/types";
import { Avatar } from "./Avatar";
import { CommandPalette } from "./CommandPalette";
import { usePresence } from "../../lib/presence";
import { PageSidebar } from "./PageSidebar";
import { Toolbox } from "./Toolbox";
import { ExpandChevron, Reveal } from "./Reveal";
import { Link } from "./ui";
import { useIndicator } from "./useIndicator";
import { useBarSwipe } from "../../lib/bar-swipe";
import { navigate } from "../../lib/router";

const focus = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const navItem = `flex h-8 shrink-0 relative items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${focus}`;
// 選中項：GridZero 的漸層淡底 + 右緣色條，樣式在 index.css 的 .nav-active（顏色只用 --primary，design.md 3.3）。
const navActive = "nav-active";
const sideIcon = `inline-flex hit-ext size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent ${focus}`;

const PIN_KEY = "sg:sidebar-pinned";
const PIN_MIN_WIDTH = 1024;
function readPinned() {
  try {
    const v = localStorage.getItem(PIN_KEY);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}

export function Shell({ me, path, children }: { me: Me; path: string; children: ReactNode }) {
  // 預設與重新整理後一律是 52px 的 rail；展開只是暫時蓋在內容上（design.md 第 6 節），所以不記住。
  const [collapsed, setCollapsed] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = usePresence(drawerOpen, "drawer");
  const sidebarScrim = usePresence(!collapsed, "scrim");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toolboxOpen, setToolboxOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(() => getPrefs().sidebarProjectsOpen);
  const { isPhone, isTablet, isTabletLandscape, touch, spanned: dual } = useDevice();
  // 平板直式與橫式：與 CSS data-tablet-layout 單一真相同步（display-modes.md D2）。
  const landscape = isTabletLandscape;
  // 桌面大螢幕（≥1280px）可以釘選側邊欄：固定 244px 佔位、推開內容；視窗縮到 <1280px 時暫時退回覆蓋式 rail（設定仍保留）。
  const wide = useMinWidth(PIN_MIN_WIDTH);
  const [pinPref, setPinPref] = useState(readPinned);
  const canPin = wide && !isPhone && !isTablet && !dual;
  const docked = canPin && pinPref;
  const togglePin = () =>
    setPinPref((v) => {
      try {
        localStorage.setItem(PIN_KEY, v ? "0" : "1");
      } catch {
        /* 無痕模式：這次有效 */
      }
      return !v;
    });
  // 並排雙螢幕（Surface Duo 等）：側邊欄放在左螢幕，內容放在右螢幕，鉸鏈不會切到內容。
  const spanned = dual && !isPhone;
  // 觸控導覽（手機與平板）：底部膠囊分頁列 + 頂端精簡列 + 左側抽屜；電腦與並排雙螢幕維持左側 rail。
  const touchNav = isPhone || (isTablet && !spanned);
  const tabletNav = touchNav && !isPhone;
  // 桌面版 PWA 開啟視窗控制列覆蓋時，自己畫標題列（可拖曳），視窗按鈕疊在右上角。
  const { overlay } = usePwa();
  const titlebar = overlay && !isPhone;
  const unread = useUnread();
  const { state: projects, reload: reloadProjects } = useApi<{ projects: ProjectSummary[] }>("/projects");

  useEffect(() => {
    setDrawerOpen(false);
    setToolboxOpen(false);
  }, [path]);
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
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\" && !touchNav && !spanned && !docked) {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
        e.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [touchNav, spanned, docked]);

  // 展開的側邊欄與觸控抽屜按 Esc 收回（有 Radix 對話框開著時不重複處理，display-modes.md D3）。
  useEffect(() => {
    const railOpen = !touchNav && !spanned && !docked && !collapsed;
    if (!railOpen && !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (drawerOpen) setDrawerOpen(false);
      else if (railOpen) setCollapsed(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [touchNav, spanned, docked, collapsed, drawerOpen]);

  // 手機的底部分頁列實際高度（含安全區）寫進 --bottom-nav-h：提示（Toaster）等貼底的浮層停在它上方，
  // 不蓋住導覽（mobile-tablet.md 第 8 節）。其他裝置沒有底部分頁列，變數不存在，取預設 0。
  const bottomNav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = bottomNav.current;
    const root = document.documentElement;
    if (!touchNav || !el) return void root.style.removeProperty("--bottom-nav-h");
    const set = () => root.style.setProperty("--bottom-nav-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--bottom-nav-h");
    };
  }, [touchNav]);

  const settingsActive = path.startsWith("/settings");
  const inboxActive = path === "/inbox";
  const calendarActive = path === "/calendar" || path.startsWith("/calendar/");
  // 底部膠囊的目的地（mobile-tablet.md 第 3 節）：手機 5 格（總覽、專案、知識庫、工具箱、我）；
  // 平板多放日曆與收件匣（寬度夠，HIG 建議常用目的地直接可點）。工具箱收齊所有頁面，不論是否已在這一列出現。
  const navItems: { key: string; href: string | null; label: string; icon: typeof G.overview | null; real: boolean; badge?: number }[] = [
    { key: "home", href: "/", label: t("nav.home"), icon: G.overview, real: !toolboxOpen && path === "/" },
    { key: "projects", href: "/projects", label: t("nav.projects"), icon: G.project, real: !toolboxOpen && path.startsWith("/projects") },
    { key: "kb", href: "/kb", label: t("nav.kb"), icon: G.kb, real: !toolboxOpen && path.startsWith("/kb") },
    ...(tabletNav
      ? [
          { key: "calendar", href: "/calendar", label: t("nav.calendar"), icon: G.calendarPage, real: !toolboxOpen && calendarActive },
          { key: "inbox", href: "/inbox", label: t("nav.inbox"), icon: G.inbox, real: !toolboxOpen && inboxActive, badge: unread },
        ]
      : []),
    { key: "toolbox", href: null, label: t("nav.toolbox"), icon: G.toolbox, real: toolboxOpen },
    { key: "me", href: "/settings/account", label: t("nav.me"), icon: null, real: !toolboxOpen && settingsActive },
  ];
  // 不在底部列任何一格的頁面（例如手機上的日曆、收件匣），視為「工具箱」的內容：工具箱那格亮起。
  if (!navItems.some((n) => n.real)) {
    const box = navItems.find((n) => n.key === "toolbox");
    if (box) box.real = true;
  }
  // 底部膠囊：目前項目的底色藥丸滑到新項目（切換條指示器，docs/motion.md 3.4：180ms、不回彈）。
  const navTab = navItems.find((n) => n.real)?.key ?? "";
  // 橫向滑動底部列：藥丸跟著手指，放開才切換；落在「工具箱」就打開工具箱。
  const { drag: navDrag, x: navX, handlers: navSwipe } = useBarSwipe((i) => {
    const item = navItems[i];
    if (!item) return;
    if (item.href === null) setToolboxOpen(true);
    else if (!item.real) navigate(item.href);
  });
  // 拖曳中：版面（誰展開）維持在「真正的目前項目」不動，只有藥丸 1:1 跟著手指、縮成一格寬；
  // 手指下的那一格字色換成選取字色。放開才切換，藥丸從手指位置滑到新位置（useIndicator 的 follow）。
  const { ref: navPill, indicator: navIndicator } = useIndicator<HTMLDivElement>(navTab, { className: "rounded-full bg-selected", follow: navX, followWidth: 48 });
  const projectList = projects.status === "ready" ? projects.data.projects.filter((p) => p.status === "active" && !p.archivedAt).slice(0, 8) : [];

  const pinButton = (
    <button type="button" className={sideIcon} aria-pressed={docked} aria-label={docked ? t("nav.unpin") : t("nav.pin")} title={docked ? t("nav.unpin") : t("nav.pin")} onClick={togglePin}>
      {docked ? <G.unpin size={16} aria-hidden /> : <G.pin size={16} aria-hidden />}
    </button>
  );

  // 收合時只留 icon（rail）。已在目前頁面再點一次同一個按鈕，切換展開與收合。
  const renderSidebar = (rail: boolean, inDrawer = false) => {
    const tall = touch ? "!h-11" : "";
    const item = (active: boolean) => `${navItem} ${tall} ${rail ? "justify-center px-0" : ""} ${active ? navActive : ""}`;
    // 已經在這一頁，再點一次同一個按鈕：收合的就展開，展開的就收合。
    const again = (active: boolean) => () => {
      if (inDrawer) setDrawerOpen(false);
      else if (active && !spanned && !docked) setCollapsed((c) => !c);
    };
    const label = (text: string) => (rail ? <span className="sr-only">{text}</span> : text);
    const homeActive = path === "/";
    const inboxActive = path === "/inbox";
    const projectsActive = path === "/projects" || path.startsWith("/projects/");
    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {(!titlebar || inDrawer) && (
          <div className={`flex h-12 shrink-0 items-center gap-2 ${rail ? "justify-center px-2" : "px-3"}`}>
            {!rail && (
              <Link
                href="/"
                onClick={() => inDrawer && setDrawerOpen(false)}
                className={`flex-1 rounded-md font-brand text-xl uppercase italic tracking-brand hover:opacity-80 ${focus}`}
              >
                {t("app.name")}
              </Link>
            )}
            {!rail && !inDrawer && canPin && pinButton}
            {inDrawer ? (
              <button
                type="button"
                className={sideIcon}
                aria-label={t("task.close")}
                title={t("task.close")}
                onClick={() => setDrawerOpen(false)}
              >
                <G.close size={16} aria-hidden />
              </button>
            ) : (
              !isPhone && !spanned && !docked && (
                <button
                  type="button"
                  className={`${sideIcon}`}
                  aria-label={rail ? t("nav.expand") : t("nav.collapse")}
                  title={rail ? t("nav.expand") : t("nav.collapse")}
                  onClick={() => setCollapsed(!rail)}
                >
                  {rail ? <G.sidebarOpen size={16} aria-hidden /> : <G.sidebarClose size={16} aria-hidden />}
                </button>
              )
            )}
          </div>
        )}
        <nav aria-label={t("app.name")} className={`flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-1 ${rail ? (touch ? "px-0.5" : "px-1.5") : "px-2"}`}>
          {/* 收件匣在最上方（NTF-7）：未讀數在文字旁；收合的 rail 只留圖示與右上角的小圓點。 */}
          <Link
            href="/inbox"
            aria-current={inboxActive ? "page" : undefined}
            title={rail ? t("nav.inbox") : undefined}
            onClick={again(inboxActive)}
            className={`${item(inboxActive)} relative`}
          >
            <G.inbox size={16} aria-hidden className="shrink-0" />
            {label(t("nav.inbox"))}
            {unread > 0 && !rail && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs font-medium tabular-nums text-primary-foreground">{unread > 99 ? "99+" : unread}</span>}
            {unread > 0 && rail && <span aria-hidden className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary" />}
            {unread > 0 && <span className="sr-only">{t("inbox.unreadCount", { n: unread })}</span>}
          </Link>
          <Link href="/" aria-current={homeActive ? "page" : undefined} title={rail ? t("nav.home") : undefined} onClick={again(homeActive)} className={item(homeActive)}>
            <G.overview size={16} aria-hidden className="shrink-0" />
            {label(t("nav.home"))}
          </Link>
          <div className="relative flex items-center">
            <Link
              href="/projects"
              aria-current={path === "/projects" ? "page" : undefined}
              title={rail ? t("nav.projects") : undefined}
              onClick={again(projectsActive)}
              className={`${item(path === "/projects")} flex-1 ${!rail && projectList.length > 0 ? "pr-10" : ""}`}
            >
              <G.project size={16} aria-hidden className="shrink-0" />
              {label(t("nav.projects"))}
            </Link>
            {!rail && projectList.length > 0 && (
              <button
                type="button"
                onClick={() => setProjectsOpen((v) => !v)}
                aria-expanded={projectsOpen}
                aria-label={projectsOpen ? t("nav.collapseProjects") : t("nav.expandProjects")}
                className={`${sideIcon} absolute right-1 top-1/2 -translate-y-1/2`}
              >
                <ExpandChevron open={projectsOpen} />
              </button>
            )}
          </div>
          {!rail && projectList.length > 0 && (
            <Reveal open={projectsOpen}>
            <ul className="ml-4 flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
              {projectList.map((p) => {
                const active = path === `/projects/${p.id}` || path.startsWith(`/projects/${p.id}/`);
                return (
                  <li key={p.id}>
                    <Link href={`/projects/${p.id}`} aria-current={active ? "page" : undefined} className={`${navItem} ${tall} ${active ? navActive : "text-muted-foreground"}`}>
                      <span className="truncate">{p.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            </Reveal>
          )}
          <PageSidebar rail={rail} onRepeat={() => setCollapsed((c) => !c)} />
          <Link href="/calendar" aria-current={calendarActive ? "page" : undefined} title={rail ? t("nav.calendar") : undefined} onClick={again(calendarActive)} className={item(calendarActive)}>
            <G.calendarPage size={16} aria-hidden className="shrink-0" />
            {label(t("nav.calendar"))}
          </Link>
        </nav>
        <div className={`flex shrink-0 flex-col gap-0.5 border-t border-sidebar-border py-2 ${rail ? (touch ? "px-0.5" : "px-1.5") : "px-2"}`}>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title={rail ? `${t("nav.search")} (Ctrl K)` : undefined}
            className={`flex w-full items-center gap-2 rounded-md text-sm text-sidebar-foreground transition-colors duration-120 ease-out hover:bg-sidebar-accent ${touch ? "h-11" : "h-8"} ${focus} ${rail ? "justify-center px-0" : "px-2"}`}
          >
            <G.search size={16} aria-hidden className="shrink-0" />
            {rail ? <span className="sr-only">{t("nav.search")}</span> : <span className="flex-1 text-left">{t("nav.search")}</span>}
            {!rail && !touch && <kbd className="font-mono text-xs text-muted-foreground">Ctrl K</kbd>}
          </button>
          <Link
            href="/settings/account"
            aria-current={settingsActive ? "page" : undefined}
            title={rail ? me.name : undefined}
            onClick={again(settingsActive)}
            className={item(settingsActive)}
          >
            <Avatar name={me.name} src={me.avatarUrl} />
            {rail ? <span className="sr-only">{me.name}</span> : <span className="truncate">{me.name}</span>}
          </Link>
        </div>
      </div>
    );
  };

  const iconButton = `ctl size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground ${focus}`;

  // layout：真正的目前項目（展開、顯示文字）；on：藥丸目前蓋在這一格上（字色用選取字色）。兩者只有拖曳中會不同。
  // 平板橫式：每格都顯示文字（寬度足夠，HIG 的 iPad 分頁列有標籤），選中項只靠底色與加粗；
  // 手機與平板直式：只有選中項展開並顯示文字，其餘只留圖示（Material 3 的展開式選取）。
  const allLabels = tabletNav && landscape;
  const tabClass = (layout: boolean, on: boolean) =>
    `relative flex h-12 min-w-12 items-center justify-center gap-1.5 overflow-hidden rounded-full text-sm transition-colors duration-(--sg-dur-slide) ease-out ${focus} ${allLabels ? `flex-1 px-3 ${layout ? "font-medium [&_svg]:stroke-2" : ""}` : layout ? "flex-[2] px-3 font-medium [&_svg]:stroke-2" : "flex-1"} ${on ? "on-selected text-selected-foreground" : "text-foreground"}`;
  // 浮動膠囊（2+4）：只有選中項顯示文字，其餘只留圖示；文字給螢幕閱讀器用 sr-only 保留。
  const tabLabel = (active: boolean, label: string) => <span className={active || allLabels ? "truncate" : "sr-only"}>{label}</span>;

  return (
    // 安裝成 PWA（iOS／iPadOS 狀態列透明）時，上方與左右、下方的安全區要讓出來，否則頂端會被狀態列遮住。
    // 手機的底部分頁列自己處理下方的安全區。
    // 用 fixed inset-0 而不是 h-dvh：iOS 主畫面 App 的 dvh 會比實際螢幕矮，底部分頁列下方露出一截（ADR 0027）。
    // 外框與欄位用 overflow-clip 而不是 overflow-hidden：hidden 仍可被程式捲動（scrollIntoView、手機鍵盤彈出時聚焦輸入框），
    // 整個外框（含底部分頁列）會被往上推、底下露出空白，看起來像元件被蓋住；clip 不能被捲動（mobile-tablet.md M14）。
    <div
      style={{ height: "var(--app-height, 100dvh)" }}
      className={`fixed inset-x-0 top-0 flex flex-col overflow-clip print:!static print:!block print:!h-auto print:!overflow-visible print:!p-0 bg-background pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] text-foreground ${touchNav ? "" : "pb-[env(safe-area-inset-bottom)]"}`}
    >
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

      {titlebar && (
        <div
          className="wco-drag relative z-30 flex shrink-0 items-center gap-3 border-b border-sidebar-border bg-sidebar print:hidden"
          style={{
            height: "max(40px, env(titlebar-area-height, 40px))",
            paddingLeft: "max(12px, env(titlebar-area-x, 0px))",
            paddingRight: "calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw))",
          }}
        >
          <Link href="/" className={`wco-nodrag rounded-md font-brand text-lg uppercase italic tracking-brand hover:opacity-80 ${focus}`}>
            {t("app.name")}
          </Link>
          {!docked && !touchNav && (
            <button
              type="button"
              className={`wco-nodrag ${sideIcon}`}
              aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
              title={collapsed ? t("nav.expand") : t("nav.collapse")}
              onClick={() => setCollapsed((c) => !c)}
            >
              {collapsed ? <G.sidebarOpen size={16} aria-hidden /> : <G.sidebarClose size={16} aria-hidden />}
            </button>
          )}
          {canPin && <span className="wco-nodrag">{pinButton}</span>}
        </div>
      )}
      <div
        className={`${spanned ? "grid min-h-0 flex-1 overflow-clip" : "flex min-h-0 flex-1 overflow-clip"} print:!block print:!overflow-visible`}
        style={
          spanned
            ? {
                gridTemplateColumns: "env(viewport-segment-width 0 0, 50%) env(viewport-segment-width 1 0, 50%)",
                columnGap: "max(0px, calc(env(viewport-segment-left 1 0, 50%) - env(viewport-segment-right 0 0, 50%)))",
              }
            : undefined
        }
      >
      {spanned && <aside className="min-w-0 overflow-hidden border-r border-sidebar-border bg-sidebar">{renderSidebar(false)}</aside>}
      {/* 電腦、平板：左側永遠留 52px 給 rail；展開時 244px 的側邊欄蓋在內容上，不擠壓內容。 */}
      {!touchNav && !spanned && (
        <div className={`relative shrink-0 print:hidden ${docked ? "w-(--sidebar-w)" : "w-(--sidebar-rail-w)"}`}>
          {!docked && sidebarScrim.mounted && <button type="button" tabIndex={-1} aria-label={t("nav.collapse")} data-motion="scrim" data-state={sidebarScrim.state} className="touch-pan-y fixed inset-0 z-20 cursor-default bg-scrim" onClick={() => setCollapsed(true)} />}
          {/* 側邊欄寬度（rail）：外框寬度 180ms 展開或收起，裡面的內容固定在目標寬度排好，像「揭開」而不是被擠壓（docs/motion.md 第 3 節）。 */}
          <aside
            className={`touch-pan-y absolute inset-y-0 left-0 z-30 overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width] duration-(--sg-dur-slide) ease-(--sg-ease-slide) ${docked ? "w-(--sidebar-w)" : collapsed ? "w-(--sidebar-rail-w)" : "w-(--sidebar-w) shadow-lg"}`}
          >
            <div className={`h-full ${docked || !collapsed ? "w-(--sidebar-inner-w)" : "w-(--sidebar-rail-inner-w)"}`}>{renderSidebar(docked ? false : collapsed)}</div>
          </aside>
        </div>
      )}

      {/* 手機與平板：抽屜（完整導覽與頁面樹）；平板加寬，橫式再寬一些，頁面樹不必一直截斷；頂端附關閉鈕（display-modes.md D4）。 */}
      {touchNav && drawer.mounted && (
        <div className="group fixed inset-0 z-40 print:hidden" data-motion="drawer-left" data-state={drawer.state}>
          <button type="button" data-part="scrim" aria-label={t("task.close")} className=" absolute inset-0 bg-scrim" onClick={() => setDrawerOpen(false)} />
          <aside data-part="panel" className={`absolute inset-y-0 left-0 bg-sidebar pt-[calc(env(safe-area-inset-top)+var(--titlebar-h))] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-lg ${tabletNav ? (landscape ? "w-[min(40vw,400px)]" : "w-[min(60vw,360px)]") : "w-[min(86vw,320px)]"}`}>{renderSidebar(false, true)}</aside>
        </div>
      )}

      <div className="min-w-0 flex-1 print:!block print:!overflow-visible">
        <div className="flex h-full flex-col overflow-clip bg-container print:!block print:!h-auto print:!overflow-visible">
          {touchNav && (
            <header className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2 print:hidden">
              <button type="button" className={`${iconButton} inline-flex`} aria-label={t("nav.menu")} onClick={() => setDrawerOpen(true)}>
                <G.menu size={18} aria-hidden />
              </button>
              {/* 桌面 PWA 的標題列已經有品牌字，精簡列不重複；品牌固定緊接選單鈕，未讀收件匣靠最右（display-modes.md D4）。 */}
              {!titlebar && (
                <Link href="/" className={`hit-ext inline-flex items-center rounded-md px-1 font-brand text-base uppercase italic tracking-brand hover:opacity-80 ${focus}`}>
                  {t("app.name")}
                </Link>
              )}
              {unread > 0 && !tabletNav && (
                <Link href="/inbox" aria-label={t("inbox.unreadCount", { n: unread })} className={`${iconButton} relative ml-auto inline-flex`}>
                  <G.inbox size={18} aria-hidden />
                  <span aria-hidden className="absolute right-1 top-1 min-w-4 rounded-full bg-primary px-1 text-2xs font-medium leading-4 text-primary-foreground">{unread > 99 ? "99+" : unread}</span>
                </Link>
              )}
              {/* 平板常接實體鍵盤：頂端精簡列多一顆搜尋（Ctrl/Cmd+K 也可以），手機的搜尋收在工具箱。 */}
              {tabletNav && (
                <button type="button" className={`${iconButton} ml-auto inline-flex`} aria-label={t("nav.search")} title={`${t("nav.search")} (Ctrl K)`} onClick={() => setPaletteOpen(true)}>
                  <G.search size={18} aria-hidden />
                </button>
              )}
            </header>
          )}
          <OfflineBanner />
          <div id="main" ref={main} tabIndex={-1} className="page-slot min-h-0 flex-1 overflow-auto outline-none print:!block print:!overflow-visible">
            {children}
          </div>
          {touchNav && (
            <nav ref={bottomNav} aria-label={t("app.name")} className="shrink-0 px-(--bottom-nav-gap-x) pt-1 pb-(--bottom-nav-inset) print:hidden">
              <div ref={navPill} {...navSwipe} className="relative mx-auto flex max-w-(--bottom-nav-max-w) touch-none select-none items-center gap-1 rounded-full border border-border bg-sidebar p-1 shadow-md">
                {navIndicator}
                {navItems.map(({ key, href, label, icon: Icon, real, badge }, i) => {
                  const on = navDrag === null ? real : navDrag === i;
                  const inner = (
                    <>
                      <span className="relative inline-flex shrink-0">
                        {Icon ? <Icon size={24} aria-hidden /> : <Avatar name={me.name} src={me.avatarUrl} large />}
                        {badge ? <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary ring-2 ring-sidebar" /> : null}
                      </span>
                      {tabLabel(real, label)}
                      {badge ? <span className="sr-only">{t("inbox.unreadCount", { n: badge })}</span> : null}
                    </>
                  );
                  return href ? (
                    <Link key={key} href={href} draggable={false} data-tab data-active={real} aria-current={real ? "page" : undefined} className={tabClass(real, on)}>
                      {inner}
                    </Link>
                  ) : (
                    <button key={key} type="button" data-tab data-active={real} aria-haspopup="dialog" aria-expanded={toolboxOpen} onClick={() => setToolboxOpen(true)} className={tabClass(real, on)}>
                      {inner}
                    </button>
                  );
                })}
              </div>
            </nav>
          )}
        </div>
      </div>

      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      {touchNav && (
        <Toolbox
          me={me}
          path={path}
          open={toolboxOpen}
          onClose={() => setToolboxOpen(false)}
          onSearch={() => setPaletteOpen(true)}
          unread={unread}
          projects={projects.status === "ready" ? projects.data.projects.filter((p) => p.status === "active" && !p.archivedAt).slice(0, 12) : []}
        />
      )}
    </div>
  );
}
