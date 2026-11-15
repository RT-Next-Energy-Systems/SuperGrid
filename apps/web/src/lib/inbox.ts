// 站內收件匣的未讀數（NTF-7、ADR 0034）：全站共用一份，每 30 秒與視窗取得焦點時輪詢（不用 WebSocket）。
// 側邊欄的徽章與收件匣頁面共用這個 store，頁面標記已讀後立刻更新徽章。
import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";

let unread = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function set(next: number) {
  if (next === unread) return;
  unread = next;
  listeners.forEach((l) => l());
}

export async function refreshUnread() {
  const res = await api<{ unread: number }>("GET", "/me/notifications/count");
  if (res.ok) set(res.data.unread);
}

/** 頁面自己已經拿到數字（例如列表回應）時直接寫入，省一次請求。 */
export function setUnread(n: number) {
  set(n);
}

function start() {
  void refreshUnread();
  timer = setInterval(() => {
    if (!document.hidden) void refreshUnread();
  }, 30_000);
  window.addEventListener("focus", refreshUnread);
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  window.removeEventListener("focus", refreshUnread);
}

let users = 0;

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** 目前的未讀數；有任何元件使用時才開始輪詢。 */
export function useUnread() {
  useEffect(() => {
    if (users++ === 0) start();
    return () => {
      if (--users === 0) stop();
    };
  }, []);
  return useSyncExternalStore(subscribe, () => unread);
}
