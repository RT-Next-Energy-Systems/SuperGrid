import { Toaster as KitToaster } from "@kit/UI";
import { t } from "../../i18n";

/** 右下角提示（RTnexen UI Kit 的 Toaster，ADR 0055）。不搶焦點，用 aria-live 通知螢幕閱讀器（WCAG）。手機停在底部分頁列上方（kit 讀 --ui-bottom-nav-h，由 Shell 寫入）。 */
export function Toaster() {
  return <KitToaster aria-label={t("toast.region")} closeLabel={t("task.close")} className="print:hidden" />;
}
