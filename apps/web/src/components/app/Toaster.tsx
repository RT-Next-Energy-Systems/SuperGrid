import { useEffect, useRef } from "react";
import { G } from "./glyphs";
import { t } from "../../i18n";
import { dismissToast, useToasts } from "../../lib/toast";
import { button } from "./styles";

/** 右下角提示。不搶焦點，用 aria-live 通知螢幕閱讀器（WCAG）。 */
export function Toaster() {
  const toasts = useToasts();
  const ref = useRef<HTMLDivElement>(null);
  // 抽屜與對話框是最上層（top layer），一般的 fixed 元素再高的 z-index 也會被它們蓋住，
  // 抽屜開著時的錯誤提示就看不到。把提示容器也放進最上層，每次有新提示就重新置頂。
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length > 0) el.showPopover();
  }, [toasts.length]);
  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="polite"
      className="pointer-events-none fixed inset-auto bottom-[max(16px,env(safe-area-inset-bottom))] right-[max(16px,env(safe-area-inset-right))] m-0 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2 overflow-visible border-0 bg-transparent p-0 [&:not(:popover-open)]:hidden"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          data-state={toast.leaving ? "closed" : "open"}
          role={toast.tone === "error" ? "alert" : "status"}
          className={`data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-right-4 data-[state=closed]:fill-mode-forwards duration-(--sg-dur) pointer-events-auto flex items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg ${toast.tone === "error" ? "border-danger" : ""}`}
        >
          <span className={`min-w-0 flex-1 ${toast.tone === "error" ? "text-danger" : ""}`}>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              className={button.sm.ghost}
              onClick={async () => {
                dismissToast(toast.id);
                await toast.action!.run();
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" aria-label={t("task.close")} className={button.sm.ghost} onClick={() => dismissToast(toast.id)}>
            <G.close size={16} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
