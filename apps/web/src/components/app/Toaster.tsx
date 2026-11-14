import { G } from "./glyphs";
import { t } from "../../i18n";
import { dismissToast, useToasts } from "../../lib/toast";
import { button } from "./styles";

/** 右下角提示。不搶焦點，用 aria-live 通知螢幕閱讀器（WCAG）。 */
export function Toaster() {
  const toasts = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg ${toast.tone === "error" ? "border-danger" : ""}`}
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
