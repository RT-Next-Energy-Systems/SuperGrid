"use client";
import { createContext, useContext, useEffect, useMemo, type MouseEvent, type ReactNode } from "react";
import { type UiDevice, startUiDevice, startUiPwa, startUiTheme } from "./platform";

export interface UILabels {
  closeLabel: string;
  cancelLabel: string;
  confirmLabel: string;
  clearSearchLabel: string;
  backLabel: string;
  toastCloseLabel: string;
  retryLabel: string;
  loadErrorMessage: string;
  forbiddenMessage: string;
  selectPlaceholder: string;
  commandPlaceholder: string;
  commandEmptyText: string;
  toolboxLabel: string;
  navLabel: string;
  sidebarLabel: string;
  collapseSidebarLabel: string;
  skipLabel: string;
  offlineLabel: string;
  expandGroupLabel: string;
  collapseGroupLabel: string;
  pinLabel: string;
  unpinLabel: string;
  commandLabel: string;
  unreadLabel: string;
  backHomeLabel: string;
  orgChartEmptyLabel: string;
  pageCrashedMessage: string;
  copyFailedMessage: string;
}

export interface UIIcons {
  close?: Icon;
  search?: Icon;
  back?: Icon;
  chevronDown?: Icon;
  check?: Icon;
}

export type UINavigateHandler = (href: string, event: MouseEvent<HTMLAnchorElement>) => void;

export interface UIContextValue {
  locale: string;
  labels: UILabels;
  icons: UIIcons;
  onNavigate?: UINavigateHandler;
}

export const DEFAULT_UI_LABELS: UILabels = {
  closeLabel: "關閉",
  cancelLabel: "取消",
  confirmLabel: "確認",
  clearSearchLabel: "清除搜尋",
  backLabel: "返回上一層",
  toastCloseLabel: "關閉通知",
  retryLabel: "重試",
  loadErrorMessage: "載入失敗，請重試。",
  forbiddenMessage: "沒有權限檢視此內容。",
  selectPlaceholder: "請選擇…",
  commandPlaceholder: "搜尋指令",
  commandEmptyText: "找不到符合的指令",
  toolboxLabel: "工具箱",
  navLabel: "主要導覽",
  sidebarLabel: "側欄",
  collapseSidebarLabel: "收起側欄",
  skipLabel: "跳到主要內容",
  offlineLabel: "目前離線，部分功能暫時無法使用。",
  expandGroupLabel: "展開",
  collapseGroupLabel: "收合",
  pinLabel: "釘選側欄",
  unpinLabel: "收合側欄",
  commandLabel: "指令面板",
  unreadLabel: "未讀通知",
  backHomeLabel: "回首頁",
  orgChartEmptyLabel: "尚無組織資料",
  pageCrashedMessage: "這個頁面發生錯誤，請重試。",
  copyFailedMessage: "無法自動複製，請手動複製：",
};

export const UIContext = createContext<UIContextValue>({
  locale: "zh-Hant",
  labels: DEFAULT_UI_LABELS,
  icons: {},
});

export interface UIProviderProps {
  locale?: string;
  labels?: Partial<UILabels>;
  icons?: UIIcons;
  /** 接管 <html> 的裝置屬性與顯示模式（預設 true）；已自行寫入 data-ui-device 的專案載入時會自動不接管 */
  manageDevice?: boolean;
  /** 接管主題（.dark class）：套用已存主題並跟隨系統（預設 true）；自行管理主題的專案設 false */
  manageTheme?: boolean;
  /** 偵測 PWA 安裝提示（預設 true），供 usePwaInstall 使用 */
  managePwa?: boolean;
  /** SPA 路由攔截：一般左鍵點擊套件內站內連結時呼叫（自動 e.preventDefault()）；中鍵與 Ctrl/Cmd/Shift/Alt 修飾鍵保留原生開新分頁行為 */
  onNavigate?: UINavigateHandler;
  children: ReactNode;
}

/** 全域介面設定提供者：一次覆寫所有元件的預設文字、內建圖示與語系；並接管裝置屬性、主題與 PWA 安裝偵測，使全新專案開箱即有一致行為。 */
export function UIProvider({ locale = "zh-Hant", labels, icons, manageDevice = true, manageTheme = true, managePwa = true, onNavigate, children }: UIProviderProps) {
  useEffect(() => (manageDevice ? startUiDevice() : undefined), [manageDevice]);
  useEffect(() => (manageTheme ? startUiTheme() : undefined), [manageTheme]);
  useEffect(() => (managePwa ? startUiPwa() : undefined), [managePwa]);
  const value = useMemo<UIContextValue>(
    () => ({
      locale,
      labels: { ...DEFAULT_UI_LABELS, ...labels },
      icons: icons ?? {},
      onNavigate,
    }),
    [locale, labels, icons, onNavigate],
  );
  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

/** 讀取目前 UIProvider 設定（未包 UIProvider 時回傳繁體中文預設值）。 */
export function useUI(): UIContextValue {
  return useContext(UIContext);
}

export function handleUiNavigate(ui: UIContextValue, e: MouseEvent<HTMLAnchorElement>, href?: string) {
  if (!ui.onNavigate || !href || href.startsWith("#")) return;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = e.currentTarget.target;
  if ((target && target !== "_self") || e.currentTarget.hasAttribute("download")) return;
  e.preventDefault();
  ui.onNavigate(href, e);
}

/** 圖示插槽：可傳 Solar 圖示元件（例如 <MagnifierIcon />）或任意 SVG；尺寸由 CSS 依元件決定，不必傳 size。 */
export type Icon = ReactNode;

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
  icon?: Icon;
  disabled?: boolean;
  tone?: "default" | "danger";
  /** Tabs 連結分頁用：有 href 時渲染成 <a> */
  href?: string;
  /** Tabs 分組標題用：切換群組時自動在前方插入分隔線與不可點小標 */
  group?: string;
}

/** 內建純 SVG 關閉圖示（避免使用文字字元 "×"） */
export function CloseSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

/** 內建純 SVG 返回圖示 */
export function BackSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

/** 內建純 SVG 搜尋圖示 */
export function SearchSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/** 內建純 SVG 下拉箭頭 */
export function ChevronDownSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** 內建純 SVG 勾號 */
export function CheckSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function ChevronRightSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export type MobileHeaderMode = "full" | "minimal" | "none";

export interface ShellContextValue {
  device: UiDevice;
  sideLayout: boolean;
  /** 平板橫式雙角落浮動控制模式（導覽、側欄、指令與通知由底部左右浮動膠囊承接） */
  floatNav: boolean;
  mobileHeader: MobileHeaderMode;
  unread: number;
  openDrawer: () => void;
  openTools: () => void;
  openCommand?: () => void;
  onUnread?: () => void;
  /** 此頁可使用第二層情境面板（電腦版 AppShell layout="dual"）。為 true 時頁面的分區導覽／篩選改放 <ShellPanel>，頁面內不再重複；false（手機、平板、單欄）時留在頁面內 */
  panelAvailable: boolean;
}

export const ShellContext = createContext<ShellContextValue | null>(null);

/** 讀取外層 AppShell 提供的裝置、側欄抽屜、工具箱、指令面板與未讀通知控制介面（未在 AppShell 內時回傳 null）。 */
export function useShell(): ShellContextValue | null {
  return useContext(ShellContext);
}

export function ToolboxSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1.5" />
      <rect x="14" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" />
      <rect x="14" y="14" width="6" height="6" rx="1.5" />
    </svg>
  );
}

export function MenuSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function BellSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}
