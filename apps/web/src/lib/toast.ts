// 提示（design.md 第 7 節、ADR 0045）：只用於失敗與可復原的操作。成功不顯示；失敗類提示不自動消失，可復原的提示 5 秒後消失。
// 顯示由 shadcn/ui 的 Sonner 負責（components/app/Toaster.tsx）；這裡保留全站既有的呼叫方式，不必改幾十處呼叫端。
import { toast } from "sonner";

export interface Toast {
  message: string;
  tone: "info" | "error";
  action?: { label: string; run: () => void | Promise<void> };
  /** 不自動消失（例如「有新版本」，要使用者自己決定何時重新載入）。 */
  persist?: boolean;
}

export function dismissToast(id: string | number) {
  toast.dismiss(id);
}

export function showToast(input: Omit<Toast, "tone"> & { tone?: Toast["tone"] }) {
  const tone = input.tone ?? "info";
  const action = input.action && { label: input.action.label, onClick: () => void input.action!.run() };
  const stay = tone === "error" || input.persist;
  const options = { action, duration: stay ? Number.POSITIVE_INFINITY : 5000, closeButton: true };
  return tone === "error" ? toast.error(input.message, options) : toast(input.message, options);
}
