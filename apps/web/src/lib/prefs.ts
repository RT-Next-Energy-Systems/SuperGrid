// 使用者偏好（#21、#33）：只存在本機瀏覽器（和主題、顯示模式相同，不同步到伺服器）。
// 新增偏好：在 DEFAULTS 加一列、在「我的帳號 › 偏好」加一個控制項。
import { useSyncExternalStore } from "react";

export type TextSize = "small" | "default" | "large";
export type StartPage = "/" | "/projects" | "/kb" | "/calendar" | "/inbox";

export interface Prefs {
  /** 篩選、排序、分組離開頁面後再回來仍保留（#21）。 */
  rememberFilters: boolean;
  /** 登入後第一次打開 SuperGrid 時進入的頁面。 */
  startPage: StartPage;
  /** 全站文字大小。 */
  textSize: TextSize;
  /** 側邊欄的專案清單預設展開。 */
  sidebarProjectsOpen: boolean;
  /** 電腦版（≥1024px）側邊欄釘選：固定佔位、推開內容（#56）。 */
  sidebarPinned: boolean;
  /** 側邊欄專案清單最多顯示幾個。 */
  sidebarProjectCount: 4 | 8 | 12;
  /** 行事曆每週從週一或週日開始。 */
  weekStart: 0 | 1;
  /** 關閉動畫與轉場（在系統的「減少動態」之外，使用者也能自行關閉）。 */
  reduceMotion: boolean;
}

export const DEFAULT_PREFS: Prefs = { rememberFilters: true, startPage: "/", textSize: "default", sidebarProjectsOpen: true, sidebarPinned: false, sidebarProjectCount: 8, weekStart: 1, reduceMotion: false };

const KEY = "sg:prefs";
const TEXT_SCALE: Record<TextSize, string> = { small: "93.75%", default: "100%", large: "112.5%" };
const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    // 舊版把釘選存在獨立的鍵（側邊欄上的釘選鍵，#56 已移除）；第一次沿用它的值。
    if (raw.sidebarPinned === undefined) {
      const old = localStorage.getItem("sg:sidebar-pinned");
      if (old !== null) raw.sidebarPinned = old === "1";
    }
    return { ...DEFAULT_PREFS, ...raw };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: Prefs = read();

export function getPrefs(): Prefs {
  return current;
}

function paint() {
  document.documentElement.style.fontSize = current.textSize === "default" ? "" : TEXT_SCALE[current.textSize];
  document.documentElement.toggleAttribute("data-reduce-motion", current.reduceMotion);
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  current = { ...current, [key]: value };
  paint();
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* 無痕模式 */
  }
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** 啟動時呼叫一次：套用文字大小；從網站根目錄進來的第一次載入，跳到偏好的起始頁。 */
export function initPrefs() {
  paint();
  try {
    if (window.location.pathname === "/" && !window.location.search && current.startPage !== "/" && !sessionStorage.getItem("sg:started")) {
      window.history.replaceState(null, "", current.startPage);
    }
    sessionStorage.setItem("sg:started", "1");
  } catch {
    /* 無痕模式 */
  }
}
