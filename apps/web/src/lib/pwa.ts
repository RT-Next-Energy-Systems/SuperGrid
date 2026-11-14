// PWA：註冊 service worker、安裝提示、視窗控制列覆蓋（Window Controls Overlay，WCO）。
// 安裝成桌面 App 後，manifest 的 display_override 讓瀏覽器預設就用 WCO：標題列的空間交給 App 使用，
// 視窗按鈕（最小化、最大化、關閉）疊在右上角。瀏覽器不允許網頁在未安裝時強制啟用，所以「強制」是在 manifest 把它排第一，
// 並在 App 內依 `navigator.windowControlsOverlay.visible` 即時調整版面。
import { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
interface WindowControlsOverlay extends EventTarget {
  visible: boolean;
  getTitlebarAreaRect: () => DOMRect;
}

const wco = (): WindowControlsOverlay | undefined => (navigator as unknown as { windowControlsOverlay?: WindowControlsOverlay }).windowControlsOverlay;

interface State {
  installPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
  overlay: boolean;
  /** 瀏覽器是否支援 WCO（Chromium 的桌面版）。 */
  overlaySupported: boolean;
}

const standalone = () => window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)").matches;

let state: State =
  typeof window === "undefined"
    ? { installPrompt: null, installed: false, overlay: false, overlaySupported: false }
    : { installPrompt: null, installed: standalone(), overlay: wco()?.visible ?? false, overlaySupported: Boolean(wco()) };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};

let started = false;
export function initPwa() {
  if (started || typeof window === "undefined") return;
  started = true;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    set({ installPrompt: e as BeforeInstallPromptEvent });
  });
  window.addEventListener("appinstalled", () => set({ installPrompt: null, installed: true }));
  window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)").addEventListener?.("change", () => set({ installed: standalone() }));

  const o = wco();
  if (o) {
    const sync = () => {
      document.documentElement.dataset.wco = o.visible ? "on" : "off";
      set({ overlay: o.visible });
    };
    o.addEventListener("geometrychange", sync);
    sync();
  }

  // service worker 只在正式建置註冊；開發時的熱更新不能被快取干擾。
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
  }
}

export async function promptInstall() {
  const p = state.installPrompt;
  if (!p) return false;
  await p.prompt();
  const { outcome } = await p.userChoice;
  set({ installPrompt: null });
  return outcome === "accepted";
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const snapshot = () => state;

export function usePwa() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { canInstall: s.installPrompt !== null, installed: s.installed, overlay: s.overlay, overlaySupported: s.overlaySupported };
}
