// 最小的 History API 路由。頁面變多時再換成正式的路由套件。
import { type MouseEvent, useSyncExternalStore } from "react";

import { getPrefs } from "./prefs";

const EVENT = "supergrid:navigate";

// 篩選記憶（#21）：這些網址參數算「篩選」，離開頁面時記住，再進同一頁（同一專案分頁）時還原。
// 導覽類的參數（tab、page、item、event、date、branch）不記。
const FILTER_KEYS = ["status", "priority", "sort", "group", "lgroup", "mine", "state", "repo", "dept", "archived", "layout", "view", "github", "calendar", "filter", "tasks", "part", "layers"];
const FILTER_STORE = "sg:filters";

function filterScope(url: URL): string {
  return `${url.pathname}|${url.searchParams.get("tab") ?? ""}`;
}

function readFilters(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(FILTER_STORE) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/** 把目前網址上的篩選存起來（每次網址改變都呼叫；沒有篩選就清掉那一頁的記憶）。 */
function saveFilters() {
  if (!getPrefs().rememberFilters) return;
  try {
    const url = new URL(window.location.href);
    const kept = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      const v = url.searchParams.get(k);
      if (v !== null) kept.set(k, v);
    }
    const all = readFilters();
    const scope = filterScope(url);
    const next = kept.toString();
    if (next) all[scope] = next;
    else delete all[scope];
    localStorage.setItem(FILTER_STORE, JSON.stringify(all));
  } catch {
    /* 無痕模式 */
  }
}

/** 進入另一頁（或同一專案的另一個分頁）且網址沒帶篩選時，補上上次記住的篩選。 */
function withRememberedFilters(path: string): string {
  if (!getPrefs().rememberFilters) return path;
  try {
    const target = new URL(path, window.location.href);
    const here = new URL(window.location.href);
    if (filterScope(target) === filterScope(here)) return path;
    if (FILTER_KEYS.some((k) => target.searchParams.has(k))) return path;
    const saved = readFilters()[filterScope(target)];
    if (!saved) return path;
    for (const [k, v] of new URLSearchParams(saved)) target.searchParams.set(k, v);
    return target.pathname + target.search + target.hash;
  } catch {
    return path;
  }
}

/** 啟動時：直接用網址進來（重新整理、書籤）而沒帶篩選，也還原記住的篩選。 */
export function restoreFiltersOnLoad() {
  const here = new URL(window.location.href);
  const restored = withRememberedFilters(here.pathname + here.search + here.hash);
  if (restored !== here.pathname + here.search + here.hash) window.history.replaceState(null, "", restored);
}

/** 同一個「頁面」：專案內切分頁、知識庫換頁不算換頁（用來決定要不要重建頁面元件）。 */
export function pageKey(path: string): string {
  const seg = path.split("/").filter(Boolean);
  return (seg[0] === "projects" ? seg.slice(0, 2) : seg.slice(0, 1)).join("/");
}

export function navigate(path: string, { replace = false } = {}) {
  if (path === window.location.pathname + window.location.search) return;
  path = withRememberedFilters(path);
  if (path === window.location.pathname + window.location.search) return;
  // 換頁沒有轉場動畫（舊版 motion.md（已由 RTnexen UI Kit 取代，ADR 0055）、ADR 0031）。
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  saveFilters();
  window.dispatchEvent(new Event(EVENT));
  if (!replace) window.scrollTo(0, 0);
}

if (typeof window !== "undefined") window.addEventListener("popstate", saveFilters);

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
      try {
        params[name] = decodeURIComponent(value);
      } catch {
        return null;
      }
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
