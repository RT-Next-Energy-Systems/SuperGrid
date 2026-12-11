// 提示（ADR 0055）：只用於失敗與可復原的操作。成功不顯示；失敗類提示不自動消失，可復原的提示 5 秒後消失。
// 顯示由 RTnexen UI Kit 的 toast() 與 AppShell 內建的 Toaster 負責（位置不得覆寫，kit 1.7.0）；這裡保留全站既有的呼叫方式，不必改幾十處呼叫端。
import { dismissToast as kitDismiss, toast } from "@kit/UI";

export interface Toast {
  message: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void | Promise<void> };
  /** 不自動消失（例如「有新版本」，要使用者自己決定何時重新載入）。 */
  persist?: boolean;
}

export function dismissToast(id: string) {
  kitDismiss(id);
}

export function showToast(input: Omit<Toast, "tone"> & { tone?: Toast["tone"] }) {
  const tone = input.tone ?? "info";
  const stay = tone === "error" || input.persist;
  const action = input.action;
  return toast({
    message: input.message,
    tone: tone === "error" ? "danger" : "neutral",
    actionLabel: action?.label,
    onAction: action ? () => void action.run() : undefined,
    duration: stay ? Number.POSITIVE_INFINITY : 5000,
  }).id;
}
