import type * as React from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type Ref, type RefObject } from "react";

/** SSR 安全：伺服器端自動降級為 useEffect，避免 React useLayoutEffect 警告 */
export const useSafeLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export const join = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === "function") ref(node);
      else (ref as { current: T | null }).current = node;
    }
  };
}

export const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 共用背景捲動鎖計數（避免巢狀對話框提前解鎖） */
let bodyLockCount = 0;

let savedBodyOverflow = "";

/** 追蹤目前最上層開啟的原生 modal <dialog> ID，讓 Toaster 掛載於其內以避開 modal inert 限制 */
let modalIdSeq = 0;

let openModalStack: number[] = [];

const modalStackListeners = new Set<() => void>();

function pushOpenModal(id: number) {
  openModalStack = [...openModalStack.filter((x) => x !== id), id];
  modalStackListeners.forEach((l) => l());
}

function popOpenModal(id: number) {
  const next = openModalStack.filter((x) => x !== id);
  if (next.length === openModalStack.length) return;
  openModalStack = next;
  modalStackListeners.forEach((l) => l());
}

export function subscribeModalStack(listener: () => void) {
  modalStackListeners.add(listener);
  return () => {
    modalStackListeners.delete(listener);
  };
}

export function getTopOpenModalId(): number | null {
  return openModalStack.length > 0 ? (openModalStack[openModalStack.length - 1] ?? null) : null;
}

/** 記錄 <Toaster /> 的設定（maxVisible / closeLabel），供 modal 內接手顯示時共用 */
export let toasterConfig = { mounted: false, maxVisible: 3, closeLabel: "關閉通知" };

const toasterConfigListeners = new Set<() => void>();

export function updateToasterConfig(next: Partial<typeof toasterConfig>) {
  toasterConfig = { ...toasterConfig, ...next };
  toasterConfigListeners.forEach((l) => l());
}

export function subscribeToasterConfig(listener: () => void) {
  toasterConfigListeners.add(listener);
  return () => {
    toasterConfigListeners.delete(listener);
  };
}

export function getToasterConfig() {
  return toasterConfig;
}

export function lockBodyScroll() {
  if (typeof document === "undefined") return () => {};
  if (bodyLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  bodyLockCount++;
  return () => {
    bodyLockCount = Math.max(0, bodyLockCount - 1);
    if (bodyLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

/** 偵測螢幕鍵盤高度（visualViewport），回傳應預留的底部像素值 */
export function useVisualViewportInset(active: boolean) {
  const [kbInset, setKbInset] = useState(0);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      setKbInset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKbInset(inset);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);

  return kbInset;
}

export type UiDevice = "desktop" | "tablet" | "phone";

export type UiTabletLayout = "portrait" | "landscape";

/** 偵測目前裝置類型（desktop / tablet / phone）：優先讀取 data-ui-device，否則依寬度與 pointer 推斷 */
export function useDevice(breakpoint = 640, elRef?: RefObject<HTMLElement | null>): UiDevice {
  const [device, setDevice] = useState<UiDevice>("desktop");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => {
      const explicitEl =
        elRef?.current?.closest?.("[data-ui-device]") ??
        document.documentElement;
      const explicit = explicitEl?.getAttribute?.("data-ui-device");
      if (explicit === "desktop" || explicit === "tablet" || explicit === "phone") {
        setDevice(explicit);
        return;
      }
      const coarse = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
      const narrow = window.innerWidth < breakpoint;
      const forcedTouch = Boolean(
        elRef?.current?.closest?.('[data-ui-touch="true"]') ??
          document.querySelector('[data-ui-touch="true"]'),
      );
      // 觸控為主且短邊 <600 是手機（手機橫放寬度雖大仍是手機）；觸控為主且寬度 ≤1366 是平板，更寬視為桌面
      const phoneTouch = coarse && Math.min(window.innerWidth, window.innerHeight) < 600;
      if (narrow || phoneTouch) setDevice("phone");
      else if (forcedTouch || (coarse && window.innerWidth <= 1366)) setDevice("tablet");
      else setDevice("desktop");
    };
    check();
    window.addEventListener("resize", check);
    const mq = window.matchMedia?.("(pointer: coarse)");
    mq?.addEventListener?.("change", check);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(check)
        : undefined;
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ui-device", "data-ui-tablet-layout", "data-ui-touch"],
    });
    return () => {
      window.removeEventListener("resize", check);
      mq?.removeEventListener?.("change", check);
      mo?.disconnect();
    };
  }, [breakpoint, elRef]);

  return device;
}

/** 開合動畫生命週期：open=false 時先標記 data-state="closing"，待動畫結束或逾時才卸載 */
export function useAnimatedPresence(open: boolean, fallbackMs = 240) {
  const [mounted, setMounted] = useState(open);
  // state 與 mounted 由 open 同步推導，避免多一次 render 才開始動畫（關閉起跑延遲）
  const state: "open" | "closing" = open ? "open" : "closing";

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);
    const timer = window.setTimeout(() => setMounted(false), reduced ? 20 : fallbackMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, fallbackMs]);

  const handleAnimationEnd = useCallback(
    (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
      if (e.target === e.currentTarget && state === "closing") {
        setMounted(false);
      }
    },
    [state],
  );

  return { mounted: open || mounted, state, handleAnimationEnd };
}

/** 讀取頂端視窗標題列高度（var(--ui-titlebar-h, 0px)）供 Popover 碰撞避讓 */
export function readTitlebarTopInset(): number {
  if (typeof window === "undefined") return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--ui-titlebar-h").trim();
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * 原生 <dialog> 生命週期掛鉤：
 * - showModal() 提供原生頂層呈現、Esc 關閉、焦點移入與焦點圈住
 * - 關閉後還原先前焦點
 * - 鎖定背景捲動
 * - 支援可設定的遮罩點擊關閉（closeOnBackdrop）
 */
export function useModalDialog(open: boolean, onClose: () => void, closeOnBackdrop: boolean) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modalIdRef = useRef<number | null>(null);
  if (modalIdRef.current === null) modalIdRef.current = ++modalIdSeq;
  const modalId = modalIdRef.current;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!el.open && typeof el.showModal === "function") {
        el.showModal();
      }
      pushOpenModal(modalId);
      const unlock = lockBodyScroll();
      return () => {
        popOpenModal(modalId);
        unlock();
        if (el.open && typeof el.close === "function") {
          el.close();
        }
        const prev = previousFocusRef.current;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      };
    } else if (el.open && typeof el.close === "function") {
      popOpenModal(modalId);
      el.close();
    }
  }, [open, modalId]);

  const handleCancel = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      e.preventDefault();
      onClose();
    },
    [onClose],
  );

  const handleClick = useCallback(
    (e: MouseEvent<HTMLDialogElement>) => {
      if (!closeOnBackdrop) return;
      const el = dialogRef.current;
      if (!el || e.target !== el) return;
      const rect = el.getBoundingClientRect();
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!inside) onClose();
    },
    [closeOnBackdrop, onClose],
  );

  return { dialogRef, modalId, handleCancel, handleClick };
}

/** Tabs／Segmented 滑動選取指示器量測（純 CSS 變數驅動，無額外相依） */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLDivElement | null>,
  selector: string,
  activeKey: string,
  itemCount: number,
) {
  const [indStyle, setIndStyle] = useState<CSSProperties | undefined>(undefined);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(selector);
    if (!activeEl) {
      setIndStyle(undefined);
      return;
    }
    setIndStyle({
      "--ui-ind-x": `${activeEl.offsetLeft}px`,
      "--ui-ind-y": `${activeEl.offsetTop}px`,
      "--ui-ind-w": `${activeEl.offsetWidth}px`,
      "--ui-ind-h": `${activeEl.offsetHeight}px`,
    } as CSSProperties);
  }, [containerRef, selector]);

  useSafeLayoutEffect(() => {
    measure();
  }, [measure, activeKey, itemCount]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef, measure]);

  return indStyle;
}

/* ── 平台層：裝置屬性、顯示模式、主題、PWA 安裝、共用輔助（全新專案開箱即得一致行為） ───────── */

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* 無痕模式：本次有效，重新整理後恢復預設 */
    }
  },
};

export type UiDisplayMode = "auto" | UiDevice;

export type UiFold = "none" | "spanned" | "stacked";

const DISPLAY_KEY = "ui:display";

const THEME_KEY = "ui:theme";

const WIDE_MIN = 1024;

function detectFold(win: Window = window): UiFold {
  const mq = (q: string) => win.matchMedia?.(q).matches ?? false;
  const segs = (win.visualViewport as { segments?: unknown[] } | null | undefined)?.segments;
  if (mq("(horizontal-viewport-segments: 2)") || (Array.isArray(segs) && segs.length === 2)) return "spanned";
  if (mq("(vertical-viewport-segments: 2)")) return "stacked";
  return "none";
}

/**
 * 自動偵測裝置類型：並排雙螢幕＝平板；觸控為主且短邊 <600 ＝手機（手機橫放仍是手機）；
 * 寬度 <640 手機、<1024 平板；觸控為主且寬度 ≤1366 ＝平板（橫放 iPad 不被當電腦），其餘電腦。
 */
export function detectUiDevice(win: Window = window): UiDevice {
  const w = win.innerWidth;
  if (detectFold(win) === "spanned") return "tablet";
  const coarse = win.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (coarse && Math.min(w, win.innerHeight) < 600) return "phone";
  if (w < 640) return "phone";
  if (w < WIDE_MIN) return "tablet";
  if (coarse && w <= 1366) return "tablet";
  return "desktop";
}

interface DeviceState {
  mode: UiDisplayMode;
  detected: UiDevice;
  wide: boolean;
  fold: UiFold;
}

const SERVER_DEVICE: DeviceState = { mode: "auto", detected: "desktop", wide: true, fold: "none" };

let deviceState: DeviceState | null = null;

let deviceOwner = false;

const deviceListeners = new Set<() => void>();

function readDevice(): DeviceState {
  const m = storage.get(DISPLAY_KEY);
  return { mode: m === "phone" || m === "tablet" || m === "desktop" ? m : "auto", detected: detectUiDevice(), wide: window.innerWidth >= WIDE_MIN, fold: detectFold() };
}

function paintDevice(s: DeviceState) {
  const d = document.documentElement.dataset;
  const device = s.mode === "auto" ? s.detected : s.mode;
  d.uiDevice = device;
  d.uiTouch = String(device !== "desktop");
  if (device === "tablet") d.uiTabletLayout = s.wide ? "landscape" : "portrait";
  else delete d.uiTabletLayout;
  d.uiFold = s.fold;
}

function updateDevice(next: Partial<DeviceState>) {
  const cur = (deviceState ??= readDevice());
  const merged = { ...cur, ...next };
  if (merged.mode === cur.mode && merged.detected === cur.detected && merged.wide === cur.wide && merged.fold === cur.fold) return;
  deviceState = merged;
  paintDevice(merged);
  deviceListeners.forEach((l) => l());
}

/**
 * 把裝置類型寫到 <html>（data-ui-device／data-ui-touch／data-ui-tablet-layout／data-ui-fold），kit 的 CSS 與元件都依這些屬性切換電腦、平板、手機行為。
 * UIProvider 預設呼叫；若頁面載入時 <html> 已有 data-ui-device（使用方自行管理）則不接管。回傳停止監聽的函式。
 */
export function startUiDevice(): () => void {
  if (typeof window === "undefined") return () => {};
  if (!deviceOwner && document.documentElement.dataset.uiDevice) return () => {};
  deviceOwner = true;
  deviceState ??= readDevice();
  paintDevice(deviceState);
  const refresh = () => updateDevice({ detected: detectUiDevice(), wide: window.innerWidth >= WIDE_MIN, fold: detectFold() });
  refresh();
  const queries = [`(min-width: 640px)`, `(min-width: ${WIDE_MIN}px)`, "(orientation: portrait)", "(pointer: coarse)", "(horizontal-viewport-segments: 2)", "(vertical-viewport-segments: 2)"].map((q) => window.matchMedia(q));
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  window.visualViewport?.addEventListener("resize", refresh);
  queries.forEach((m) => m.addEventListener?.("change", refresh));
  return () => {
    window.removeEventListener("resize", refresh);
    window.removeEventListener("orientationchange", refresh);
    window.visualViewport?.removeEventListener("resize", refresh);
    queries.forEach((m) => m.removeEventListener?.("change", refresh));
  };
}

/** 使用者強制指定顯示模式（個人設定用）：auto 為自動偵測；其餘三種強制，並記在本機瀏覽器。 */
export function setUiDisplayMode(mode: UiDisplayMode) {
  storage.set(DISPLAY_KEY, mode === "auto" ? null : mode);
  updateDevice({ mode });
}

/** 目前的顯示模式與實際生效的裝置類型；搭配 SettingsRow 的 segmented 做「顯示模式：自動／電腦／平板／手機」。 */
export function useDisplayMode(): { mode: UiDisplayMode; device: UiDevice; fold: UiFold; setMode: (m: UiDisplayMode) => void } {
  const s = useSyncExternalStore(
    (cb) => {
      deviceListeners.add(cb);
      return () => deviceListeners.delete(cb);
    },
    () => (deviceState ??= readDevice()),
    () => SERVER_DEVICE,
  );
  return { mode: s.mode, device: s.mode === "auto" ? s.detected : s.mode, fold: s.fold, setMode: setUiDisplayMode };
}

export type UiTheme = "system" | "light" | "dark";

let themeValue: UiTheme | null = null;

const themeListeners = new Set<() => void>();

function currentTheme(): UiTheme {
  if (themeValue === null) {
    const v = typeof window === "undefined" ? null : storage.get(THEME_KEY);
    themeValue = v === "light" || v === "dark" ? v : "system";
  }
  return themeValue;
}

function paintTheme() {
  const t = currentTheme();
  document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches));
}

/** 設定主題：system 跟隨系統，light／dark 強制；以 <html> 的 .dark class 切換，偏好記在本機瀏覽器。 */
export function setUiTheme(theme: UiTheme) {
  themeValue = theme;
  storage.set(THEME_KEY, theme === "system" ? null : theme);
  paintTheme();
  themeListeners.forEach((l) => l());
}

/** 主題狀態（全站共用同一份，多處切換鈕不會不同步）。 */
export function useTheme(): [UiTheme, (theme: UiTheme) => void] {
  const theme = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    currentTheme,
    () => "system" as UiTheme,
  );
  return [theme, setUiTheme];
}

/** 套用已存的主題並在系統深淺色變化時更新（UIProvider 預設呼叫）；首屏防閃爍請在 index.html 內嵌啟動腳本（見啟動範本）。 */
export function startUiTheme(): () => void {
  if (typeof window === "undefined") return () => {};
  paintTheme();
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener?.("change", paintTheme);
  return () => mq.removeEventListener?.("change", paintTheme);
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let installEvent: InstallPromptEvent | null = null;

let installedFlag = false;

let installSnap = { canInstall: false, installed: false };

const installListeners = new Set<() => void>();

const publishInstall = () => {
  installSnap = { canInstall: installEvent !== null, installed: installedFlag };
  installListeners.forEach((l) => l());
};

export function startUiPwa(): () => void {
  if (typeof window === "undefined") return () => {};
  installedFlag = window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)").matches;
  publishInstall();
  const onPrompt = (e: Event) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    publishInstall();
  };
  const onInstalled = () => {
    installEvent = null;
    installedFlag = true;
    publishInstall();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** PWA 安裝：canInstall 為 true 時可呼叫 install() 顯示瀏覽器的安裝提示（回傳是否接受）；installed 表示已在獨立視窗執行。 */
export function usePwaInstall(): { canInstall: boolean; installed: boolean; install: () => Promise<boolean> } {
  const snap = useSyncExternalStore(
    (cb) => {
      installListeners.add(cb);
      return () => installListeners.delete(cb);
    },
    () => installSnap,
    () => installSnap,
  );
  const install = useCallback(async () => {
    const p = installEvent;
    if (!p) return false;
    await p.prompt();
    const { outcome } = await p.userChoice;
    installEvent = null;
    publishInstall();
    return outcome === "accepted";
  }, []);
  return { ...snap, install };
}

/** 是否在線上（navigator.onLine）。 */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/**
 * 「確定」的 Enter：排除注音／拼音選字時用來確認候選字的 Enter（Safari 在選字時送 isComposing，部分瀏覽器送 keyCode 229）。
 * 所有「按 Enter 送出」的輸入框都該用它判斷。
 */
export function isCommitEnter(e: { key: string; nativeEvent: { isComposing?: boolean; keyCode?: number } }): boolean {
  return e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229;
}

const TAP_SLOP = 10;

/**
 * 開啟期間，點到 inside 以外的地方時呼叫 onOutside。滑鼠在 pointerdown 就關；觸控等到 pointerup 且手指沒移動（點擊而非捲動）才關，
 * 避免 iOS 點在沒有處理器的空白處收不到滑鼠事件而關不掉。inside 與 onOutside 每次渲染可以換。
 */
export function useOutsidePress(enabled: boolean, inside: (target: Node) => boolean, onOutside: () => void) {
  const insideRef = useRef(inside);
  const outsideRef = useRef(onOutside);
  insideRef.current = inside;
  outsideRef.current = onOutside;
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    const isOutside = (e: PointerEvent) => e.target instanceof Node && !insideRef.current(e.target);
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        start = { x: e.clientX, y: e.clientY };
        return;
      }
      start = null;
      if (isOutside(e)) outsideRef.current();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || !start) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP;
      start = null;
      if (!moved && isOutside(e)) outsideRef.current();
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }, [enabled]);
}
