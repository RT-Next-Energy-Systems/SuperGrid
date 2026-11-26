import { t } from "../../i18n";
import { Toaster as Sonner } from "@/components/ui/sonner";

/** 右下角提示（shadcn/ui 的 Sonner）。不搶焦點，用 aria-live 通知螢幕閱讀器（WCAG）。手機停在底部分頁列上方（--bottom-nav-h，mobile-tablet.md M6）。 */
export function Toaster() {
  const bottom = "max(16px, env(safe-area-inset-bottom), calc(var(--bottom-nav-h, 0px) + 8px))";
  const right = "max(16px, env(safe-area-inset-right))";
  return <Sonner containerAriaLabel={t("toast.region")} toastOptions={{ closeButtonAriaLabel: t("task.close") }} position="bottom-right" visibleToasts={3} offset={{ bottom, right }} mobileOffset={{ bottom, right, left: right }} className="print:hidden" />;
}
