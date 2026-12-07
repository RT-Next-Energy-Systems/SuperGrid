// 控制項樣式：按鈕、輸入框、文字框的外觀全部來自 RTnexen UI Kit（docs/design-system/ui-kit/ui.css，ADR 0055）。
// 這裡只負責把 kit 的 variant 對應成全站既有的名稱（primary／secondary／ghost／danger，標準與 sm），
// 讓幾百處 className={button.primary} 不必改，也不會再有第二套按鈕樣式。
import { buttonVariants } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/input";
import { textareaClassName } from "@/components/ui/textarea";

export const button = {
  primary: buttonVariants({ variant: "default" }),
  secondary: buttonVariants({ variant: "outline" }),
  ghost: buttonVariants({ variant: "ghost" }),
  /** 危險動作（次要外觀加危險色）；只有在不可復原的確認視窗內才用實心（kit 的 danger-solid，見 ConfirmDialog）。 */
  danger: buttonVariants({ variant: "danger" }),
  /** 緊湊尺寸（kit 的 S），用於列表頂列的工具列。 */
  sm: {
    primary: buttonVariants({ variant: "default", size: "sm" }),
    secondary: buttonVariants({ variant: "outline", size: "sm" }),
    ghost: buttonVariants({ variant: "ghost", size: "sm" }),
    danger: buttonVariants({ variant: "danger", size: "sm" }),
  },
};

export const input = inputClassName;
export const textarea = textareaClassName;

export const errorText = "text-xs text-danger";
