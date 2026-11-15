// PWA：註冊 service worker、安裝提示、視窗控制列覆蓋（Window Controls Overlay，WCO）。
// 安裝成桌面 App 後，manifest 的 display_override 讓瀏覽器預設就用 WCO：標題列的空間交給 App 使用，
// 視窗按鈕（最小化、最大化、關閉）疊在右上角。瀏覽器不允許網頁在未安裝時強制啟用，所以「強制」是在 manifest 把它排第一，
// 並在 App 內依 `navigator.windowControlsOverlay.visible` 即時調整版面。
import { useSyncExternalStore } from "react";
import { t } from "../i18n";
import { showToast } from "./toast";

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
/** 啟用 WCO 時，視窗頂端被標題列佔用的高度；其他情況為 0。浮層定位時用來避開視窗按鈕。 */
export function titlebarHeight(): number {
  const o = wco();
  return o?.visible ? o.getTitlebarAreaRect().height : 0;
}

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
  watchAppHeight();
  watchForUpdates();
}

// iOS 主畫面 App：版面視窗（innerHeight、dvh、fixed inset-0）比實際螢幕矮，底部分頁列停在螢幕底部上方，下面露出一條底色（約一個狀態列高）。
// 在 iOS 主畫面模式下，把外框高度（--app-height）撐到實際螢幕高度；其他環境不設定，外框仍是 100%（ADR 0027）。
const isIosStandalone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && (("standalone" in navigator && (navigator as unknown as { standalone?: boolean }).standalone === true) || window.matchMedia("(display-mode: standalone)").matches);
function syncAppHeight() {
  const root = document.documentElement;
  if (!isIosStandalone()) return void root.style.removeProperty("--app-height");
  // iOS 的 screen 尺寸不隨轉向交換：直向取較大值，橫向取較小值。
  const portrait = window.innerHeight >= window.innerWidth;
  const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  root.style.setProperty("--app-height", `${Math.max(window.innerHeight, full)}px`);
}
function watchAppHeight() {
  syncAppHeight();
  window.addEventListener("resize", syncAppHeight);
  window.addEventListener("orientationchange", () => setTimeout(syncAppHeight, 200));
}

// 新版本偵測：載入時記下目前主程式檔（檔名帶雜湊，內容變了名稱就變），回到視窗與定期重抓 index.html 比對。
// 不靠 service worker 更新：sw.js 本身沒有變，瀏覽器不會觸發更新事件。
// 檔名只含字母、數字、底線、連字號：不能用 [^"']+，Cloudflare Web Analytics 載入後會插入 beacon.min.js，
// 貪婪比對會把它一起吃進去，永遠跟 index.html 裡的檔名不同，每次檢查都誤報「有新版本」（ADR 0027）。
export const bundleOf = (text: string) => /assets\/index-[\w-]+\.js/.exec(text)?.[0] ?? null;
const currentBundle = () => [...document.scripts].map((s) => bundleOf(s.src)).find(Boolean) ?? null;
let updateShown = false;

async function checkForUpdate() {
  if (updateShown) return;
  const mine = currentBundle();
  if (!mine) return;
  try {
    const res = await fetch("/", { cache: "no-store", headers: { Accept: "text/html" } });
    if (!res.ok) return;
    const latest = bundleOf(await res.text());
    if (latest && latest !== mine) {
      updateShown = true;
      showToast({ message: t("pwa.update"), persist: true, action: { label: t("pwa.update.reload"), run: () => window.location.reload() } });
    }
  } catch {
    // 離線或暫時連不上：下次再檢查。
  }
}

function watchForUpdates() {
  if (!import.meta.env.PROD) return;
  const FIVE_MIN = 5 * 60_000;
  let last = Date.now();
  const maybe = () => {
    if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
    last = Date.now();
    void checkForUpdate();
  };
  document.addEventListener("visibilitychange", maybe);
  window.addEventListener("focus", maybe);
  setInterval(maybe, FIVE_MIN);
}

/** 網頁沒有解除安裝應用程式的 API：這裡只能清掉這個網站的離線快取與 service worker，圖示本身要由瀏覽器移除。 */
export async function clearAppData() {
  const regs = await navigator.serviceWorker?.getRegistrations?.();
  await Promise.all((regs ?? []).map((r) => r.unregister()));
  await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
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
