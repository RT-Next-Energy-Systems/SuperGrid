// design.md 第 5、7 節的控制項樣式：按鈕、輸入框、文字框一律來自 shadcn/ui（components/ui，ADR 0045）。
// 這裡只負責把 shadcn 的 variant 對應成全站既有的名稱（primary／secondary／ghost／danger，標準與 sm），
// 讓幾百處 className={button.primary} 不必改，也不會再有第二套按鈕樣式。
import { buttonVariants } from "@/components/ui/button";
import { inputClassName } from "@/components/ui/input";
import { textareaClassName } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// 危險鈕不填色（design.md 7）：outline 加危險色；深色模式的邊框與底用 --danger。
const danger = "text-danger hover:bg-danger-soft hover:text-danger dark:border-danger/60 dark:hover:bg-danger/20";

export const button = {
  primary: buttonVariants({ variant: "default" }),
  secondary: buttonVariants({ variant: "outline" }),
  ghost: buttonVariants({ variant: "ghost" }),
  danger: cn(buttonVariants({ variant: "outline" }), danger),
  /** 緊湊尺寸（32px），用於列表頂列的工具列。 */
  sm: {
    primary: buttonVariants({ variant: "default", size: "sm" }),
    secondary: buttonVariants({ variant: "outline", size: "sm" }),
    ghost: buttonVariants({ variant: "ghost", size: "sm" }),
    danger: cn(buttonVariants({ variant: "outline", size: "sm" }), danger),
  },
};

export const input = inputClassName;
export const textarea = cn("min-h-24", textareaClassName);

export const errorText = "text-xs text-danger";
