"use client";
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type HTMLAttributes, type ReactNode } from "react";
import { join, useAnimatedPresence, useDevice, useOnline } from "./platform";
import { BellSvg, ChevronRightSvg, type Icon, type MobileHeaderMode, SearchSvg, ShellContext, type ShellContextValue, ToolboxSvg, UIContext, type UINavigateHandler, handleUiNavigate, useUI } from "./context";
import { Avatar, Badge, Banner, Button, EmptyState } from "./primitives";
import { BottomNav, PageBar, type PageBarProps, SideNav, type SideNavItem, type SideNavProps, ToolTile, ToolTiles } from "./navigation";
import { BottomSheet, Toaster } from "./overlays";

export interface PageErrorBoundaryProps {
  children: ReactNode;
  /** 換頁時重置（例：目前路徑），讓使用者離開壞掉的頁面後其他頁面照常 */
  resetKey?: string;
  /** 提供後顯示「回首頁」連結 */
  homeHref?: string;
}

function PageCrashed({ onRetry, homeHref }: { onRetry: () => void; homeHref?: string }) {
  const ui = useUI();
  return (
    <div role="alert">
      <EmptyState
        action={
          <div className="ui-pageerror-actions">
            <Button variant="secondary" size="s" onClick={onRetry}>{ui.labels.retryLabel}</Button>
            {homeHref && (
              <a className="ui-btn ui-btn--secondary ui-btn--s" href={homeHref} onClick={(e) => handleUiNavigate(ui, e, homeHref)}>
                {ui.labels.backHomeLabel}
              </a>
            )}
          </div>
        }
      >
        {ui.labels.pageCrashedMessage}
      </EmptyState>
    </div>
  );
}

/** 頁面層級錯誤邊界：頁面渲染丟出例外時只換掉頁面內容（外殼與導覽仍可用），並給「重試」與「回首頁」。AppShell 已內建。 */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, { failed: boolean; key?: string }> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: PageErrorBoundaryProps, state: { failed: boolean; key?: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }
  componentDidCatch(error: unknown) {
    console.error("page crashed", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <PageCrashed homeHref={this.props.homeHref} onRetry={() => this.setState({ failed: false })} />;
  }
}

/* ── AppShell ─────────────────────────────────────────────────────────────── */

export interface ShellTool {
  label: string;
  icon: Icon;
  href?: string;
  onClick?: () => void;
  badge?: number | string;
  /** 工具箱分組標題；同標題的項目併成一區，未設的排最前且無標題 */
  group?: string;
}

export interface ShellAccount {
  name: string;
  href: string;
  src?: string;
}

type ShellPage = { level?: "root"; onBack?: never } | { level: "child"; onBack: () => void };

export type AppShellProps = ShellPage & {
  nav: SideNavProps["groups"];
  /** 目前所在頁的 href（對應 nav 項目或其子項） */
  current: string;
  /** 工具箱項目（必填，全站固定入口） */
  tools: ShellTool[];
  brand?: ReactNode;
  /** 頁面標題；省略時 AppShell 不渲染外殼 PageBar，改由各頁面自行渲染 <PageBar>（避免雙頂列） */
  title?: ReactNode;
  breadcrumbs?: PageBarProps["breadcrumbs"];
  search?: ReactNode;
  filters?: ReactNode;
  /** 緊接外殼 PageBar 下方的第二層黏頂工具列（僅在提供 title 時顯示） */
  subbar?: ReactNode;
  /** 頂列右側動作：次要在前、唯一 primary 在最右 */
  actions?: ReactNode;
  /** 移除內容區預設 1rem 內距（適用於日曆、知識庫等滿寬／全高頁面） */
  flush?: boolean;
  /** 手機／平板頂端列模式：full（預設，含選單鈕與搜尋）、minimal（僅手機於 unread > 0 時顯示通知入口；平板不顯示）、none */
  mobileHeader?: MobileHeaderMode;
  /** 覆寫外殼內站內連結的 SPA 導覽攔截（若已在 UIProvider 設定則可省略） */
  onNavigate?: UINavigateHandler;
  /** 導覽群組之外的側欄內容（專案樹、頁面樹、可展開區塊，可用 SidebarSection 分區）；平板／手機放在左側抽屜。雙軌單群組時，有內容才會出現第二層，請在模組根路徑與子路徑皆傳入（如 `path === "/kb" || path.startsWith("/kb/")`）。傳函式可同時提供窄軌版本（rail 為 true 時只留圖示） */
  sidebar?: ReactNode | ((ctx: { rail: boolean }) => ReactNode);
  /** 目前使用者：側欄底部帳號列；平板／手機成為底部分頁的最後一格 */
  account?: ShellAccount;
  /** 桌面側欄模式：dual（預設，左側 48px 極簡圖示主軌 + 次級目錄欄）或 single（傳統單欄收合窄軌） */
  sidebarMode?: "dual" | "single";
  /** 桌面（≥1024px）側欄是否釘選：固定佔位、推開內容；否則為窄軌，點開以疊蓋方式展開 */
  defaultPinned?: boolean;
  /** 受控釘選狀態；釘選開關只放在使用方的偏好設定，側欄本身不提供按鈕 */
  pinned?: boolean;
  /** @deprecated 側欄不再提供釘選按鈕，改由使用方偏好設定控制 pinned；此回呼不再觸發 */
  onPinnedChange?: (pinned: boolean) => void;
  /** 提供後頂列顯示全站指令面板入口，並啟用 Ctrl/Cmd+K */
  onCommand?: () => void;
  /** 提供後頂列顯示通知入口；unread > 0 顯示未讀數徽章 */
  onUnread?: () => void;
  unread?: number;
  /** 頁面錯誤時顯示「回首頁」連結 */
  homeHref?: string;
  /** 內建右下角提示（Toaster）；專案自行掛載時設 false（預設 true） */
  toaster?: boolean;
  children: ReactNode;
};

export interface SidebarSectionProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  /** 標題可點擊收合；未設 open 時由 defaultOpen（預設展開）決定初始狀態 */
  collapsible?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 標題列右側動作（例：新增頁面） */
  action?: ReactNode;
  children: ReactNode;
}

/** 側欄分區（我的最愛、團隊知識、專案知識…）：小標題＋可選的收合與動作鈕；內容放 Tree 或清單。 */
export function SidebarSection({ title, collapsible = false, open, defaultOpen = true, onOpenChange, action, children, className, ...rest }: SidebarSectionProps) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = collapsible ? (open ?? inner) : true;
  const toggle = () => {
    if (open === undefined) setInner(!isOpen);
    onOpenChange?.(!isOpen);
  };
  return (
    <section className={join("ui-sidesection", className)} {...rest}>
      <div className="ui-sidesection-head">
        <h2 className="ui-sidesection-title">
          {collapsible ? (
            <button type="button" className="ui-sidesection-toggle" aria-expanded={isOpen} onClick={toggle}>
              <span className="ui-navgroup-caret" data-open={isOpen} aria-hidden="true"><ChevronRightSvg /></span>
              {title}
            </button>
          ) : (
            title
          )}
        </h2>
        {action}
      </div>
      {isOpen && <div className="ui-sidesection-body">{children}</div>}
    </section>
  );
}

function LayersSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}

function SidebarOpenSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13 10l2 2-2 2" />
    </svg>
  );
}

function SidebarCloseSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 10l-2 2 2 2" />
    </svg>
  );
}

function UserSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener?.("change", cb);
      return () => m.removeEventListener?.("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

type WindowControlsOverlay = EventTarget & { visible: boolean };

const getWco = () => (typeof navigator === "undefined" ? undefined : (navigator as unknown as { windowControlsOverlay?: WindowControlsOverlay }).windowControlsOverlay);

/** 桌面 PWA 啟用視窗控制列覆蓋（window-controls-overlay）時為 true；並在 <html> 設 data-ui-wco 讓出標題列高度。 */
function useWindowControlsOverlay(): boolean {
  const on = useSyncExternalStore(
    (cb) => {
      const o = getWco();
      o?.addEventListener("geometrychange", cb);
      return () => o?.removeEventListener("geometrychange", cb);
    },
    () => getWco()?.visible ?? false,
    () => false,
  );
  useEffect(() => {
    document.documentElement.dataset.uiWco = on ? "on" : "off";
    return () => {
      delete document.documentElement.dataset.uiWco;
    };
  }, [on]);
  return on;
}

/** 並排雙螢幕（折疊裝置）：標準 media feature，並以 visualViewport.segments 作為舊版瀏覽器的退路 */
function useSpannedScreens(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(horizontal-viewport-segments: 2)");
      m.addEventListener?.("change", cb);
      window.visualViewport?.addEventListener("resize", cb);
      return () => {
        m.removeEventListener?.("change", cb);
        window.visualViewport?.removeEventListener("resize", cb);
      };
    },
    () =>
      window.matchMedia("(horizontal-viewport-segments: 2)").matches ||
      (window.visualViewport as { segments?: unknown[] } | null | undefined)?.segments?.length === 2,
    () => false,
  );
}

function useTabletLayout(wide: boolean): "portrait" | "landscape" {
  const explicit = useSyncExternalStore(
    (cb) => {
      if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
      const mo = new MutationObserver(cb);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-ui-tablet-layout"] });
      return () => mo.disconnect();
    },
    () => {
      const v = document.documentElement.getAttribute("data-ui-tablet-layout");
      return v === "portrait" || v === "landscape" ? v : null;
    },
    () => null,
  );
  return explicit ?? (wide ? "landscape" : "portrait");
}

const PIN_MIN_WIDTH = 1024;

/**
 * 整個應用外殼（patterns.md 第 1 節）：版面、導覽、頂列、返回、工具箱全部內建，使用方只傳資料與頁面內容。
 * 桌面：預設釘選的雙軌側欄（≥1024px，嚴禁顯示工具箱），否則為窄軌圖示列，點開以疊蓋方式展開（Ctrl/Cmd+\ 切換、Esc 收回）。
 * 並排雙螢幕（折疊裝置）：側欄在左螢幕、內容在右螢幕。
 * 手機與平板直式：底部 5 格膠囊導覽（導覽項目、工具箱、帳號；可橫滑切換），嚴禁顯示側欄按鈕。
 * 平板橫式：底部左右雙角落浮動控制膠囊（左下主導覽、右下指令／通知／工具箱／帳號），嚴禁顯示側欄按鈕。
 * 桌面 PWA 視窗控制列覆蓋時自繪可拖曳標題列。可用 data-ui-device 強制三種模式測試。
 * level="child" 必須提供 onBack，型別即強制深層頁面有返回。
 */
export function AppShell({ nav, current, tools, brand, title, breadcrumbs, search, filters, subbar, actions, flush = false, mobileHeader = "full", onNavigate, sidebar, sidebarMode = "dual", account, defaultPinned = true, pinned: pinnedProp, onCommand, onUnread, unread = 0, homeHref, toaster = true, level, onBack, children }: AppShellProps) {
  const parentUi = useUI();
  const ui = useMemo(() => (onNavigate ? { ...parentUi, onNavigate } : parentUi), [parentUi, onNavigate]);
  const device = useDevice();
  const wide = useMediaQuery(`(min-width: ${PIN_MIN_WIDTH}px)`);
  const segments = useSpannedScreens();
  const overlay = useWindowControlsOverlay();
  const online = useOnline();
  const [pinnedState] = useState(defaultPinned);
  const pinned = pinnedProp ?? pinnedState;
  const [expanded, setExpanded] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const firstCurrent = useRef(current);
  const preserveExpandedRef = useRef<string | null>(null);

  // 強制手機時不分左右螢幕；其餘雙螢幕視為側欄版面
  const spanned = segments && device === "desktop";
  const sideLayout = device === "desktop" || spanned;
  const tabletLayout = useTabletLayout(wide);
  const landscape = device === "tablet" && tabletLayout === "landscape";
  const floatNav = landscape && !sideLayout;
  const canPin = wide && device === "desktop" && !spanned;
  const docked = spanned || (canPin && pinned);
  const titlebar = overlay && device !== "phone";

  useEffect(() => {
    if (sideLayout) setToolsOpen(false);
  }, [sideLayout]);

  // 底部分頁列實際高度（含安全區）寫進 --ui-bottom-nav-h，讓 Toast 等貼底浮層停在它上方
  useLayoutEffect(() => {
    const el = bottomRef.current;
    const root = document.documentElement;
    if (sideLayout || !el) return;
    const set = () => root.style.setProperty("--ui-bottom-nav-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--ui-bottom-nav-h");
    };
  }, [sideLayout, floatNav]);

  // 焦點框只給鍵盤：記下最後一次輸入方式，ui.css 在指標輸入之後不畫按鈕、分頁等的 :focus-visible 框
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => (root.dataset.uiInput = "pointer");
    const keyboard = () => (root.dataset.uiInput = "keyboard");
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", keyboard, true);
      delete root.dataset.uiInput;
    };
  }, []);

  // iOS 主畫面 App 的 dvh 比實際螢幕矮，底部會露出一截：外框高度撐到實際螢幕高度
  useEffect(() => {
    const root = document.documentElement;
    if (!/iPhone|iPad|iPod/.test(navigator.userAgent) || !window.matchMedia("(display-mode: standalone)").matches) return;
    const sync = () => {
      const portrait = window.innerHeight >= window.innerWidth;
      const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
      root.style.setProperty("--ui-app-height", `${Math.max(window.innerHeight, full)}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("resize", sync);
      root.style.removeProperty("--ui-app-height");
    };
  }, []);

  // 深層頁（/projects/x/kb）歸到最長的前綴分頁；首頁 "/" 只算完全相符
  const under = (href: string) => href === current || (href !== "/" && current.startsWith(href.endsWith("/") ? href : `${href}/`));
  const matchedGroupIdx = useMemo(() => {
    const exact = nav.findIndex((g) => g.items.some((i) => i.href === current || i.children?.some((c) => c.href === current)));
    if (exact >= 0) return exact;
    const prefix = nav.findIndex((g) => g.items.some((i) => under(i.href) || i.children?.some((c) => under(c.href))));
    return prefix >= 0 ? prefix : 0;
  }, [nav, current]);
  const [selectedGroupIdx, setSelectedGroupIdx] = useState(matchedGroupIdx);
  useEffect(() => {
    setSelectedGroupIdx(matchedGroupIdx);
  }, [matchedGroupIdx]);
  const activeGroupIdx = selectedGroupIdx < nav.length ? selectedGroupIdx : 0;
  const activeGroup = nav[activeGroupIdx];
  const dualRail = sidebarMode === "dual" && sideLayout && !spanned;

  const accountActive = account?.href === current;
  const sideContent = (rail: boolean) => (typeof sidebar === "function" ? sidebar({ rail }) : rail ? null : sidebar);
  const dualSideContent = dualRail ? sideContent(false) : null;
  const hasDualSideContent = dualSideContent !== null && dualSideContent !== undefined && dualSideContent !== false;
  const singleGroupDual = dualRail && nav.length === 1;
  const dualRailItems = singleGroupDual ? (nav[0]?.items ?? []) : [];
  const activeDualRailItem = useMemo(() => {
    if (!singleGroupDual) return undefined;
    const exact = dualRailItems.find((i) => i.href === current || i.children?.some((c) => c.href === current));
    if (exact) return exact;
    return dualRailItems
      .filter((i) => under(i.href) || i.children?.some((c) => under(c.href)))
      .sort((a, b) => b.href.length - a.href.length)[0];
  }, [singleGroupDual, dualRailItems, current]);
  const activeDualChildren = activeDualRailItem?.children ?? [];
  const hasDualSubpanel = !dualRail || !singleGroupDual || activeDualChildren.length > 0 || hasDualSideContent;
  const dualOpen = docked || expanded;
  const dualPresence = useAnimatedPresence(dualRail && dualOpen, 180);
  const showDualExpanded = dualOpen || dualPresence.mounted;
  const dualClosing = !dualOpen && dualPresence.mounted;
  const showDualSubpanel = hasDualSubpanel && showDualExpanded;
  const scrim = useAnimatedPresence(!docked && expanded, 150);

  useEffect(() => {
    const preserveHref = preserveExpandedRef.current;
    preserveExpandedRef.current = null;
    if (!(preserveHref && under(preserveHref))) {
      setExpanded(false);
    }
    setToolsOpen(false);
    // 換頁後把焦點移到內容區，讓鍵盤與螢幕閱讀器使用者從新頁面開頭開始
    if (firstCurrent.current !== current) main.current?.focus({ preventScroll: true });
    firstCurrent.current = current;
  }, [current]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k" && onCommand) {
        e.preventDefault();
        onCommand();
      } else if (mod && e.key === "\\" && sideLayout && !docked) {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
        e.preventDefault();
        setExpanded((v) => !v);
      } else if (e.key === "Escape" && expanded && !e.defaultPrevented && !document.querySelector("dialog[open]")) {
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCommand, sideLayout, docked, expanded]);
  const renderDualSidebar = () => {
    const subpanelTitle = singleGroupDual
      ? (activeDualRailItem?.label || nav[0]?.title || brand)
      : (activeGroup?.title || brand);
    if (!showDualExpanded) {
      return (
        <div className="ui-shell-rail">
          <div className="ui-shell-rail-top">
            {!titlebar && !docked && (
              <div className="ui-shell-sidehead ui-shell-sidehead--rail">
                <Button
                  variant="ghost"
                  size="s"
                  className="ui-shell-side-icon"
                  icon={<SidebarOpenSvg />}
                  label={ui.labels.sidebarLabel}
                  aria-expanded={false}
                  onClick={() => setExpanded(true)}
                />
              </div>
            )}
            <div className="ui-shell-rail-modules">
              {singleGroupDual
                ? dualRailItems.map((item) => {
                    const active = activeDualRailItem?.href === item.href;
                    const itemLabel = typeof item.label === "string" ? item.label : item.href;
                    const itemIcon = item.icon ?? <LayersSvg />;
                    return (
                      <a
                        key={item.href}
                        href={item.href}
                        title={itemLabel}
                        aria-label={itemLabel}
                        aria-current={active ? "page" : undefined}
                        className={join("ui-shell-rail-btn ui-hit-ext", active && "ui-shell-rail-btn--active")}
                        onClick={(e) => {
                          handleUiNavigate(ui, e, item.href);
                          const plainClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
                          if (!docked && plainClick && active) {
                            if (item.href !== current) preserveExpandedRef.current = item.href;
                            setExpanded((v) => !v);
                          }
                        }}
                      >
                        <span className="ui-bottomnav-icon">
                          {itemIcon}
                          {item.badge && item.badge > 0 ? <span className="ui-navitem-dot" aria-hidden="true" /> : null}
                        </span>
                      </a>
                    );
                  })
                : nav.map((g, idx) => {
                    const active = idx === activeGroupIdx;
                    const moduleLabel = g.title || ui.labels.navLabel;
                    const moduleIcon = g.icon ?? g.items.find((i) => i.icon)?.icon ?? <LayersSvg />;
                    return (
                      <button
                        key={`${g.title}-${idx}`}
                        type="button"
                        title={moduleLabel}
                        aria-label={moduleLabel}
                        aria-pressed={active}
                        className={join("ui-shell-rail-btn ui-hit-ext", active && "ui-shell-rail-btn--active")}
                        onClick={() => {
                          setSelectedGroupIdx(idx);
                          if (!docked) setExpanded((v) => (active ? !v : true));
                        }}
                      >
                        {moduleIcon}
                      </button>
                    );
                  })}
            </div>
          </div>
          {(onCommand || account) && (
            <div className="ui-shell-rail-foot">
              {onCommand && (
                <button
                  type="button"
                  title={`${ui.labels.commandLabel} (Ctrl K)`}
                  aria-label={ui.labels.commandLabel}
                  className="ui-shell-rail-btn ui-hit-ext"
                  onClick={onCommand}
                >
                  {ui.icons.search ?? <SearchSvg />}
                </button>
              )}
              {account && (
                <a
                  href={account.href}
                  title={account.name}
                  aria-label={account.name}
                  aria-current={accountActive ? "page" : undefined}
                  onClick={(e) => handleUiNavigate(ui, e, account.href)}
                  className={join("ui-shell-rail-btn ui-hit-ext ui-shell-rail-account", accountActive && "ui-shell-rail-btn--active")}
                >
                  <Avatar name={account.name} src={account.src} size="s" />
                </a>
              )}
            </div>
          )}
        </div>
      );
    }
    return (
      <>
        <div
          className="ui-shell-rail ui-shell-rail--expanded"
          aria-hidden={dualClosing || undefined}
          inert={dualClosing || undefined}
        >
          {!titlebar && (
            <div className="ui-shell-sidehead">
              {brand && <div className="ui-shell-brand">{brand}</div>}
              {!docked && (
                <Button
                  variant="ghost"
                  size="s"
                  className="ui-shell-side-icon"
                  icon={<SidebarCloseSvg />}
                  label={ui.labels.collapseSidebarLabel}
                  aria-expanded={expanded}
                  onClick={() => setExpanded(false)}
                />
              )}
            </div>
          )}
          <div className="ui-shell-sidenav">
            <nav aria-label={ui.labels.navLabel} className="ui-sidenav">
              {singleGroupDual
                ? dualRailItems.map((item) => {
                    const active = activeDualRailItem?.href === item.href;
                    const itemIcon = item.icon ?? <LayersSvg />;
                    return (
                      <a
                        key={item.href}
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={join("ui-navitem", active && "ui-nav-active")}
                        onClick={(e) => {
                          handleUiNavigate(ui, e, item.href);
                          const plainClick = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
                          if (!docked && plainClick && active) {
                            if (item.href !== current) preserveExpandedRef.current = item.href;
                            setExpanded(false);
                          }
                        }}
                      >
                        {itemIcon}
                        <span className="ui-navitem-label">{item.label}</span>
                        {item.badge && item.badge > 0 ? <Badge tone="danger">{item.badge > 99 ? "99+" : item.badge}</Badge> : null}
                      </a>
                    );
                  })
                : nav.map((g, idx) => {
                    const active = idx === activeGroupIdx;
                    const moduleLabel = g.title || ui.labels.navLabel;
                    const moduleIcon = g.icon ?? g.items.find((i) => i.icon)?.icon ?? <LayersSvg />;
                    return (
                      <button
                        key={`${g.title}-${idx}`}
                        type="button"
                        aria-pressed={active}
                        className={join("ui-navitem", active && "ui-nav-active")}
                        onClick={() => {
                          setSelectedGroupIdx(idx);
                          if (!docked && active) setExpanded(false);
                        }}
                      >
                        {moduleIcon}
                        <span className="ui-navitem-label">{moduleLabel}</span>
                      </button>
                    );
                  })}
            </nav>
          </div>
          {(onCommand || account) && (
            <div className="ui-shell-sidefoot">
              {onCommand && (
                <button
                  type="button"
                  onClick={onCommand}
                  className="ui-navitem"
                >
                  {ui.icons.search ?? <SearchSvg />}
                  <span className="ui-navitem-label">{ui.labels.commandLabel}</span>
                  {device === "desktop" && <kbd className="ui-shell-kbd">Ctrl K</kbd>}
                </button>
              )}
              {account && (
                <a
                  href={account.href}
                  aria-current={accountActive ? "page" : undefined}
                  onClick={(e) => {
                    if (!docked && accountActive) setExpanded(false);
                    handleUiNavigate(ui, e, account.href);
                  }}
                  className={join("ui-navitem ui-shell-account", accountActive && "ui-nav-active")}
                >
                  <Avatar name={account.name} src={account.src} size="s" />
                  <span className="ui-shell-account-name">{account.name}</span>
                </a>
              )}
            </div>
          )}
        </div>
        {showDualSubpanel && (
          <div className="ui-shell-subpanel" aria-hidden={dualClosing || undefined} inert={dualClosing || undefined}>
            <div className="ui-shell-sidehead">
              <span className="ui-shell-subpanel-title">{subpanelTitle}</span>
            </div>
            <div className="ui-shell-sidenav">
              {singleGroupDual ? (
                activeDualChildren.length > 0 && (
                  <SideNav
                    groups={[{ title: "", items: activeDualChildren }]}
                    current={current}
                    label={ui.labels.navLabel}
                    flat={false}
                    onRepeat={() => {
                      if (!docked) setExpanded(false);
                    }}
                  />
                )
              ) : (
                <SideNav
                  groups={activeGroup ? [{ ...activeGroup, title: "" }] : []}
                  current={current}
                  label={ui.labels.navLabel}
                  flat={false}
                  onRepeat={() => {
                    if (!docked) setExpanded(false);
                  }}
                />
              )}
              {dualSideContent}
            </div>
          </div>
        )}
      </>
    );
  };
  const renderSidebar = (rail: boolean) => {
    const onRepeat = () => {
      if (!spanned && !docked) setExpanded((v) => !v);
    };
    return (
      <>
        {!titlebar && (
          <div className={join("ui-shell-sidehead", rail && "ui-shell-sidehead--rail")}>
            {!rail && brand && <div className="ui-shell-brand">{brand}</div>}
            {!spanned && !docked ? (
              <Button
                variant="ghost"
                size="s"
                className="ui-shell-side-icon"
                icon={rail ? <SidebarOpenSvg /> : <SidebarCloseSvg />}
                label={rail ? ui.labels.sidebarLabel : ui.labels.collapseSidebarLabel}
                aria-expanded={!rail}
                onClick={() => setExpanded(rail)}
              />
            ) : null}
          </div>
        )}
        <div className={join("ui-shell-sidenav", rail && "ui-shell-sidenav--rail")}>
          <SideNav groups={nav} current={current} label={ui.labels.navLabel} rail={rail} flat onRepeat={onRepeat} />
        </div>
        {(onCommand || account) && (
          <div className={join("ui-shell-sidefoot", rail && "ui-shell-sidefoot--rail")}>
            {onCommand && (
              <button
                type="button"
                title={rail ? `${ui.labels.commandLabel} (Ctrl K)` : undefined}
                onClick={onCommand}
                className={join("ui-navitem", rail && "ui-navitem--rail")}
              >
                {ui.icons.search ?? <SearchSvg />}
                {rail ? <span className="ui-sr-only">{ui.labels.commandLabel}</span> : <span className="ui-navitem-label">{ui.labels.commandLabel}</span>}
                {!rail && device === "desktop" && <kbd className="ui-shell-kbd">Ctrl K</kbd>}
              </button>
            )}
            {account && (
              <a
                href={account.href}
                aria-current={accountActive ? "page" : undefined}
                title={rail ? account.name : undefined}
                onClick={(e) => {
                  if (accountActive) onRepeat();
                  handleUiNavigate(ui, e, account.href);
                }}
                className={join("ui-navitem ui-shell-account", rail && "ui-navitem--rail", accountActive && "ui-nav-active")}
              >
                <Avatar name={account.name} src={account.src} size="s" />
                {rail ? <span className="ui-sr-only">{account.name}</span> : <span className="ui-shell-account-name">{account.name}</span>}
              </a>
            )}
          </div>
        )}
      </>
    );
  };

  // 底部分頁（手機與平板直式一致：固定 5 格，扣掉工具箱與帳號）＋平板橫式左下浮動主導覽（最多 4 格）
  const iconNavItems = nav
    .flatMap((g) => g.items)
    .filter((i): i is SideNavItem & { icon: Icon } => Boolean(i.icon));
  const slots = 5 - 1 - (account ? 1 : 0);
  const navTabs = iconNavItems.slice(0, slots);
  const floatTabs = iconNavItems.slice(0, 4);
  const matchTab = (tabs: (SideNavItem & { icon: Icon })[]) =>
    tabs.filter((i) => under(i.href) || i.children?.some((c) => under(c.href))).sort((a, b) => b.href.length - a.href.length)[0]?.href ??
    (accountActive ? account!.href : "__tools");
  const activeTab = matchTab(navTabs);
  const activeFloatTab = matchTab(floatTabs);
  const bottomItems = [
    ...navTabs.map((i) => ({ value: i.href, href: i.href, label: i.label, icon: i.icon, badge: i.badge })),
    { value: "__tools", label: ui.labels.toolboxLabel, icon: <ToolboxSvg />, onClick: () => setToolsOpen(true) },
    ...(account ? [{ value: account.href, href: account.href, label: account.name, icon: account.src ? <Avatar name={account.name} src={account.src} size="s" /> : <UserSvg /> }] : []),
  ];
  const hasFloatActions = Boolean(onCommand || onUnread || tools.length > 0 || account);

  const toolGroups = tools.reduce<{ title?: string; items: ShellTool[] }[]>((acc, t) => {
    const g = acc.find((x) => x.title === t.group);
    if (g) g.items.push(t);
    else acc.push({ title: t.group, items: [t] });
    return acc;
  }, []);
  toolGroups.sort((a, b) => Number(Boolean(a.title)) - Number(Boolean(b.title)));
  const toolGrid = (
    <div className="ui-shell-tools">
      {toolGroups.map((g) => (
        <section key={g.title ?? ""}>
          {g.title && <h3 className="ui-shell-toolgroup">{g.title}</h3>}
          <ToolTiles>
            {g.items.map((t) => (
              <ToolTile
                key={t.href ?? t.label}
                icon={t.icon}
                label={t.label}
                href={t.href}
                badge={t.badge}
                active={Boolean(t.href) && t.href === current}
                as={t.href ? "a" : "button"}
                onClick={() => {
                  setToolsOpen(false);
                  t.onClick?.();
                }}
              />
            ))}
          </ToolTiles>
        </section>
      ))}
    </div>
  );
  const shellCtx = useMemo<ShellContextValue>(
    () => ({
      device,
      sideLayout,
      floatNav,
      mobileHeader,
      unread,
      openDrawer: () => {},
      openTools: () => {
        if (!sideLayout) setToolsOpen(true);
      },
      openCommand: onCommand,
      onUnread,
    }),
    [device, sideLayout, floatNav, mobileHeader, unread, onCommand, onUnread],
  );
  const unreadButton = onUnread ? (
    <span className="ui-shell-bell">
      <Button variant="ghost" size="s" icon={<BellSvg />} label={unread > 0 ? `${ui.labels.unreadLabel} ${unread}` : ui.labels.unreadLabel} onClick={onUnread} />
      {unread > 0 && <Badge tone="danger" aria-hidden="true">{unread > 99 ? "99+" : unread}</Badge>}
    </span>
  ) : null;
  const showShellPageBar = title !== undefined;
  const showPhoneUnreadOnly = !showShellPageBar && mobileHeader === "minimal" && device === "phone" && onUnread && unread > 0;
  const shellTree = (
    <ShellContext.Provider value={shellCtx}>
      <div className="ui-shell" data-device={device} data-tablet-layout={device === "tablet" ? (landscape ? "landscape" : "portrait") : undefined} data-nav={sideLayout ? "side" : floatNav ? "float" : "bottom"} data-spanned={spanned || undefined}>
        <a
          className="ui-skip"
          href="#ui-shell-main"
          onClick={(e) => {
            e.preventDefault();
            main.current?.focus();
          }}
        >
          {ui.labels.skipLabel}
        </a>
        {titlebar && (
          <div className="ui-shell-titlebar">
            {brand && <div className="ui-wco-nodrag">{brand}</div>}
            {!docked && sideLayout && (
              <Button
                variant="ghost"
                size="s"
                className="ui-wco-nodrag ui-shell-side-icon"
                icon={expanded ? <SidebarCloseSvg /> : <SidebarOpenSvg />}
                label={expanded ? ui.labels.collapseSidebarLabel : ui.labels.sidebarLabel}
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
              />
            )}
          </div>
        )}
        <div className="ui-shell-body">
          {spanned && (
            <aside className="ui-shell-side ui-shell-side--spanned">
              <div className="ui-shell-side-inner ui-shell-side-inner--full">{renderSidebar(false)}</div>
            </aside>
          )}
          {sideLayout && !spanned && (
            <div className={join("ui-shell-side-wrap", dualRail && "ui-shell-side-wrap--dual", dualRail && hasDualSubpanel && "ui-shell-side-wrap--with-sub", docked && "ui-shell-side-wrap--docked")}>
              {!docked && scrim.mounted && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={ui.labels.collapseSidebarLabel}
                  data-state={scrim.state}
                  className="ui-scrim ui-shell-scrim"
                  onClick={() => setExpanded(false)}
                />
              )}
              <aside
                className={join("ui-shell-side", dualRail && "ui-shell-side--dual", dualRail && hasDualSubpanel && "ui-shell-side--with-sub", docked ? "ui-shell-side--docked" : expanded && "ui-shell-side--open")}
                onTransitionEnd={(e) => {
                  if (dualRail && e.propertyName === "width") dualPresence.handleAnimationEnd(e);
                }}
              >
                <div className={join("ui-shell-side-inner", dualRail ? (showDualExpanded ? (showDualSubpanel ? "ui-shell-side-inner--dual" : "ui-shell-side-inner--tier1") : "ui-shell-side-inner--rail") : !docked && !expanded && "ui-shell-side-inner--rail")}>
                  {dualRail ? renderDualSidebar() : renderSidebar(!docked && !expanded)}
                </div>
              </aside>
            </div>
          )}
          <div className="ui-shell-main">
            {showShellPageBar && (
              <PageBar
                title={title}
                breadcrumbs={breadcrumbs}
                onBack={level === "child" ? onBack : undefined}
                search={search}
                filters={filters}
                subbar={subbar}
              >
                {!sideLayout && !floatNav && mobileHeader === "full" && onCommand && (
                  <Button variant="ghost" size="s" className="ui-shell-cmd" icon={ui.icons.search ?? <SearchSvg />} label={ui.labels.commandLabel} onClick={onCommand} />
                )}
                {(sideLayout || (!floatNav && (mobileHeader === "full" || (mobileHeader === "minimal" && device === "phone" && unread > 0)))) && unreadButton}
                {actions}
              </PageBar>
            )}
            {showPhoneUnreadOnly && (
              <div className="ui-shell-unreadbar">
                {unreadButton}
              </div>
            )}
            {!online && (
              <div className="ui-shell-banner">
                <Banner tone="warn" aria-live="polite">{ui.labels.offlineLabel}</Banner>
              </div>
            )}
            <main id="ui-shell-main" ref={main} tabIndex={-1} className={join("ui-shell-content", flush && "ui-shell-content--flush")}>
              <PageErrorBoundary resetKey={current} homeHref={homeHref}>{children}</PageErrorBoundary>
            </main>
            {!sideLayout && !floatNav && (
              <BottomNav
                ref={bottomRef}
                className="ui-shell-bottomnav"
                items={bottomItems}
                current={toolsOpen ? "__tools" : activeTab}
                allLabels={false}
                label={ui.labels.navLabel}
              />
            )}
            {floatNav && (
              <nav ref={bottomRef} aria-label={ui.labels.navLabel} className="ui-shell-floatnav">
                {floatTabs.length > 0 && (
                  <div className="ui-floatpill ui-floatpill--nav">
                    {floatTabs.map((i) => {
                      const active = !toolsOpen && activeFloatTab === i.href;
                      const name = typeof i.label === "string" ? i.label : i.href;
                      return (
                        <a
                          key={i.href}
                          href={i.href}
                          draggable={false}
                          data-active={active}
                          aria-label={name}
                          aria-current={active ? "page" : undefined}
                          className={join("ui-floatpill-item", active && "ui-selected")}
                          onClick={(e) => handleUiNavigate(ui, e, i.href)}
                        >
                          <span className="ui-bottomnav-icon">
                            {i.icon}
                            {i.badge && i.badge > 0 ? <span className="ui-navitem-dot" aria-hidden="true" /> : null}
                          </span>
                          <span className={active ? "ui-floatpill-label" : "ui-sr-only"}>{i.label}</span>
                          {i.badge && i.badge > 0 ? <span className="ui-sr-only">{i.badge}</span> : null}
                        </a>
                      );
                    })}
                  </div>
                )}
                {hasFloatActions && (
                  <div className="ui-floatpill ui-floatpill--actions">
                    {onCommand && (
                      <button
                        type="button"
                        className="ui-floatpill-btn"
                        aria-label={ui.labels.commandLabel}
                        title={`${ui.labels.commandLabel} (Ctrl K)`}
                        onClick={onCommand}
                      >
                        {ui.icons.search ?? <SearchSvg />}
                      </button>
                    )}
                    {onUnread && (
                      <button
                        type="button"
                        className="ui-floatpill-btn"
                        aria-label={unread > 0 ? `${ui.labels.unreadLabel} ${unread}` : ui.labels.unreadLabel}
                        onClick={onUnread}
                      >
                        <span className="ui-bottomnav-icon">
                          <BellSvg />
                          {unread > 0 && <span className="ui-navitem-dot" aria-hidden="true" />}
                        </span>
                      </button>
                    )}
                    {tools.length > 0 && (
                      <button
                        type="button"
                        className={join("ui-floatpill-btn", (toolsOpen || activeFloatTab === "__tools") && "ui-selected")}
                        aria-label={ui.labels.toolboxLabel}
                        aria-haspopup="dialog"
                        aria-expanded={toolsOpen}
                        onClick={() => setToolsOpen(true)}
                      >
                        <ToolboxSvg />
                      </button>
                    )}
                    {account && (
                      <a
                        href={account.href}
                        aria-label={account.name}
                        aria-current={accountActive ? "page" : undefined}
                        className={join("ui-floatpill-btn ui-floatpill-account", accountActive && "ui-selected")}
                        onClick={(e) => handleUiNavigate(ui, e, account.href)}
                      >
                        {account.src ? <Avatar name={account.name} src={account.src} size="s" /> : <UserSvg />}
                      </a>
                    )}
                  </div>
                )}
              </nav>
            )}
          </div>
        </div>
        {toaster && <Toaster />}
        {!sideLayout && (
          <BottomSheet open={toolsOpen} title={ui.labels.toolboxLabel} onClose={() => setToolsOpen(false)}>
            {toolGrid}
          </BottomSheet>
        )}
      </div>
    </ShellContext.Provider>
  );
  return onNavigate ? <UIContext.Provider value={ui}>{shellTree}</UIContext.Provider> : shellTree;
}
