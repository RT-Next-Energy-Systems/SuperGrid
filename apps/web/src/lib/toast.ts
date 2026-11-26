// 提示（design.md 第 7 節）：只用於失敗與可復原的操作。成功不顯示；失敗類提示不自動消失，可復原的提示 6 秒後消失。
import { useSyncExternalStore } from "react";
import { motionMs } from "./presence";

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void | Promise<void> };
  /** 不自動消失（例如「有新版本」，要使用者自己決定何時重新載入）。 */
  persist?: boolean;
  /** 正在退場：先播動畫，之後才從清單移除。 */
  leaving?: boolean;
}

let toasts: Toast[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function dismissToast(id: number) {
  const hit = toasts.find((t) => t.id === id);
  if (!hit || hit.leaving) return;
  toasts = toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, motionMs("toast"));
}

export function showToast(input: Omit<Toast, "id" | "tone"> & { tone?: Toast["tone"] }) {
  const toast: Toast = { id: ++seq, tone: "info", ...input };
  toasts = [...toasts.slice(-2), toast];
  emit();
  if (toast.tone === "info" && !toast.persist) setTimeout(() => dismissToast(toast.id), 6000);
  return toast.id;
}

export function useToasts() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => toasts,
  );
}
