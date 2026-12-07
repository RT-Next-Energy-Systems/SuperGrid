// 裝置偵測與顯示模式（舊版 mobile-tablet.md（已由 RTnexen UI Kit 取代，ADR 0055））。
// 裝置分三類：phone（手機）、tablet（平板）、desktop（電腦）。預設「自動」，依螢幕寬度與觸控判斷；
// 使用者可在個人設定強制指定。結果寫在 <html data-device>，版面與密度都依它決定，不要各處自己猜。
import { useSyncExternalStore } from "react";

// 摺疊裝置（mobile-tablet.md、ADR 0017）：
// - 摺疊手機（Galaxy Z Fold、Pixel Fold）展開與收合只是視窗大小不同，由寬度與觸控判斷即可：
//   外螢幕窄 → phone；展開的內螢幕 640–1023px → tablet。
// - 雙螢幕或有鉸鏈分割的裝置（Surface Duo）：瀏覽器回報 viewport segments，鉸鏈兩側各有一個 segment。
// - Device Posture API：folded（半摺，例如 Flip 的 Flex 模式）或 continuous（平放）。
export type Posture = "continuous" | "folded";
export type Hinge = "horizontal" | "vertical" | null;
export interface Fold {
  /** 鉸鏈方向：horizontal = 左右兩個螢幕（並排），vertical = 上下兩個螢幕；沒有鉸鏈分割為 null。 */
  hinge: Hinge;
  posture: Posture;
}

export type Device = "phone" | "tablet" | "desktop";
export type DisplayMode = "auto" | Device;

const KEY = "sg:display";

/** 手機 < 640、平板 640–1023、電腦 ≥ 1024。 */
export const DEVICE_BREAKPOINTS = { tablet: 640, desktop: 1024 } as const;

/**
 * 自動偵測。除了寬度，還看主要輸入方式：觸控為主（pointer: coarse）且寬度不超過 1366 的是平板
 * （例如橫放的 iPad 1180、1366 寬），不要因為橫放變寬就被當成電腦；觸控為主而且短邊小於 600 的是手機（手機橫放也是手機）。
 */
export function detectDevice(win: Pick<Window, "innerWidth" | "innerHeight" | "matchMedia"> = window): Device {
  const w = win.innerWidth;
  // 雙螢幕並排：整個視窗橫跨兩個螢幕，寬度可能超過 1024，但仍是觸控的平板類裝置。
  if (detectFold(win).hinge === "horizontal") return "tablet";
  const coarse = win.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (coarse && Math.min(w, win.innerHeight) < 600) return "phone";
  if (w < DEVICE_BREAKPOINTS.tablet) return "phone";
  if (w < DEVICE_BREAKPOINTS.desktop) return "tablet";
  if (coarse && w <= 1366) return "tablet";
  return "desktop";
}

function readMode(): DisplayMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "phone" || v === "tablet" || v === "desktop" ? v : "auto";
  } catch {
    return "auto";
  }
}

/** 偵測摺疊狀態。三個來源都要有 feature detection，不支援的瀏覽器一律回傳 continuous、沒有鉸鏈。 */
export function detectFold(win: Pick<Window, "matchMedia"> & { visualViewport?: unknown } = window): Fold {
  const mq = (q: string) => win.matchMedia?.(q).matches ?? false;
  const segs = (win.visualViewport as { segments?: unknown[] } | null | undefined)?.segments;
  let hinge: Hinge = null;
  if (mq("(horizontal-viewport-segments: 2)")) hinge = "horizontal";
  else if (mq("(vertical-viewport-segments: 2)")) hinge = "vertical";
  else if (Array.isArray(segs) && segs.length === 2) hinge = "horizontal";
  return { hinge, posture: mq("(device-posture: folded)") ? "folded" : "continuous" };
}

interface State {
  mode: DisplayMode;
  detected: Device;
  /** 視窗寬度 ≥ 1024px（平板橫式／寬平板判斷用，與 CSS data-tablet-layout 單一真相同步，display-modes.md D2）。 */
  wide: boolean;
  fold: Fold;
}

const isWide = (win: Pick<Window, "innerWidth"> = window) => win.innerWidth >= DEVICE_BREAKPOINTS.desktop;

let state: State =
  typeof window === "undefined"
    ? { mode: "auto", detected: "desktop", wide: true, fold: { hinge: null, posture: "continuous" } }
    : { mode: readMode(), detected: detectDevice(), wide: isWide(), fold: detectFold() };
const listeners = new Set<() => void>();

function apply() {
  const device = state.mode === "auto" ? state.detected : state.mode;
  document.documentElement.dataset.device = device;
  document.documentElement.dataset.display = state.mode;
  if (device === "tablet") document.documentElement.dataset.tabletLayout = state.wide ? "landscape" : "portrait";
  else delete document.documentElement.dataset.tabletLayout;
  // RTnexen UI Kit 的裝置模型（kit README 第 6 節）：kit 元件（Popover／Drawer／CommandPalette…）依這三個屬性切換電腦、平板、手機行為，
  // 與上面的 data-device 同一個來源，使用者在個人設定強制指定時 kit 也跟著走。
  document.documentElement.dataset.uiDevice = device;
  document.documentElement.dataset.uiTouch = String(device !== "desktop");
  if (device === "tablet") document.documentElement.dataset.uiTabletLayout = state.wide ? "landscape" : "portrait";
  else delete document.documentElement.dataset.uiTabletLayout;
  document.documentElement.dataset.fold = state.fold.hinge === "horizontal" ? "spanned" : state.fold.hinge === "vertical" ? "stacked" : "none";
  document.documentElement.dataset.posture = state.fold.posture;
}

function update(next: Partial<State>) {
  const merged = { ...state, ...next };
  if (merged.mode === state.mode && merged.detected === state.detected && merged.wide === state.wide && merged.fold.hinge === state.fold.hinge && merged.fold.posture === state.fold.posture) return;
  state = merged;
  apply();
  for (const l of listeners) l();
}

function refresh() {
  update({ detected: detectDevice(), wide: isWide(), fold: detectFold() });
}

let started = false;
/** 啟動一次：套用到 <html>，並在視窗大小、方向改變時重新偵測。 */
export function initDevice() {
  if (started || typeof window === "undefined") return;
  started = true;
  apply();
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  // 摺疊手機展開、收合時，部分瀏覽器不一定送出 window 的 resize；視覺視窗與寬度斷點的變化也都要接。
  window.visualViewport?.addEventListener("resize", refresh);
  for (const q of [`(min-width: ${DEVICE_BREAKPOINTS.tablet}px)`, `(min-width: ${DEVICE_BREAKPOINTS.desktop}px)`, "(orientation: portrait)"]) window.matchMedia(q).addEventListener?.("change", refresh);
  window.matchMedia("(pointer: coarse)").addEventListener?.("change", refresh);
  // 摺疊、展開時不一定每次都有 resize：姿勢與分割的變化也要重新偵測。
  for (const q of ["(device-posture: folded)", "(horizontal-viewport-segments: 2)", "(vertical-viewport-segments: 2)"]) window.matchMedia(q).addEventListener?.("change", refresh);
  (navigator as unknown as { devicePosture?: EventTarget }).devicePosture?.addEventListener("change", refresh);
}

export function setDisplayMode(mode: DisplayMode) {
  try {
    if (mode === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    /* 無痕模式：這次有效，重新整理後恢復自動 */
  }
  update({ mode });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const snapshot = () => state;

/** 目前生效的裝置類型、使用者選的模式、平板方向與自動偵測的結果。 */
export function useDevice() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  const device: Device = s.mode === "auto" ? s.detected : s.mode;
  // 並排雙螢幕（鉸鏈在左右）：除非使用者強制指定手機，否則至少是平板，並把導覽放在一個螢幕、內容放在另一個。
  const spanned = s.fold.hinge === "horizontal" && s.mode !== "phone";
  const isTabletLandscape = device === "tablet" && s.wide;
  return { device, mode: s.mode, detected: s.detected, fold: s.fold, spanned, folded: s.fold.posture === "folded", isPhone: device === "phone", isTablet: device === "tablet", isTabletLandscape, isDesktop: device === "desktop", touch: device !== "desktop" };
}

/** 視窗寬度是否至少 px（例如桌面大螢幕釘選側邊欄）；只有這個檔案監聽寬度 media query（responsive-guard）。 */
export function useMinWidth(px: number): boolean {
  const q = `(min-width: ${px}px)`;
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(q);
      mq.addEventListener?.("change", cb);
      return () => mq.removeEventListener?.("change", cb);
    },
    () => window.matchMedia(q).matches,
    () => false,
  );
}
