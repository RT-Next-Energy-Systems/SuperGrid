// 最小的 History API 路由。頁面變多時再換成正式的路由套件。
import { type MouseEvent, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

const EVENT = "supergrid:navigate";

/** 同一個「頁面」：專案內切分頁、知識庫換頁不算換頁，不播轉場。 */
export function pageKey(path: string): string {
  const seg = path.split("/").filter(Boolean);
  return (seg[0] === "projects" ? seg.slice(0, 2) : seg.slice(0, 1)).join("/");
}

/** 轉場方向：往更深一層 = forward，回上層 = back，其他（同層切換）= fade。 */
function direction(from: string, to: string): "forward" | "back" | "fade" {
  const a = from.replace(/\/$/, "");
  const b = to.replace(/\/$/, "");
  if (b.startsWith(a + "/")) return "forward";
  if (a.startsWith(b + "/")) return "back";
  return "fade";
}

export function navigate(path: string, { replace = false } = {}) {
  if (path === window.location.pathname + window.location.search) return;
  const from = window.location.pathname;
  const to = path.split(/[?#]/)[0] ?? path;
  const apply = () => {
    if (replace) window.history.replaceState(null, "", path);
    else window.history.pushState(null, "", path);
    window.dispatchEvent(new Event(EVENT));
    if (!replace) window.scrollTo(0, 0);
  };
  // 換頁用瀏覽器內建的 View Transitions（舊頁退場、新頁進場）；不支援或使用者要求減少動態時直接換。
  const vt = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!replace && vt && !reduce && pageKey(from) !== pageKey(to)) {
    document.documentElement.dataset.nav = direction(from, to);
    const run = vt.call(document, () => flushSync(apply)) as { finished?: Promise<unknown> };
    void run.finished?.finally(() => delete document.documentElement.dataset.nav);
    return;
  }
  apply();
}

export const supportsPageTransition = typeof document !== "undefined" && "startViewTransition" in document;

function subscribe(callback: () => void) {
  window.addEventListener("popstate", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(EVENT, callback);
  };
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function useSearch(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return new URLSearchParams(search);
}

/** `/projects/:id/:tab?` 形式；回傳參數或 null。 */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const s = path.split("/").filter(Boolean);
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    const part = p[i]!;
    const optional = part.endsWith("?");
    const name = part.replace(/^:/, "").replace(/\?$/, "");
    const value = s[i];
    if (part.startsWith(":")) {
      if (value === undefined) {
        if (optional) continue;
        return null;
      }
      params[name] = decodeURIComponent(value);
    } else if (value !== part) return null;
  }
  return s.length <= p.length ? params : null;
}

/** 連結的 onClick：一般點擊走前端路由，修飾鍵點擊交給瀏覽器（新分頁）。 */
export function linkClick(href: string) {
  return (e: MouseEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };
}
