// 需確認的操作用對話框（design.md 第 7 節、ADR 0045）：shadcn/ui 的 AlertDialog（Radix）。
// 焦點鎖定、Esc、螢幕閱讀器的 alertdialog 角色由 Radix 處理；開合動畫走 data-motion（modal；手機是 sheet，貼底的底部面板）。
import { useState } from "react";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { button } from "./styles";

export function ConfirmDialog({
  open,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  message: string;
  confirmLabel: string;
  /** 回傳 Promise 時，等它完成前兩個按鈕都停用（避免連點送出兩次）。 */
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  // 手機：確認視窗是從底部滑上來的面板（Bottom Sheet），按鈕滿版、取消在確認下方；平板與電腦是置中的對話框。
  const { isPhone } = useDevice();
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent
        data-motion={isPhone ? "sheet" : "modal"}
        className={cn(
          "p-5 shadow-lg",
          isPhone
            ? "inset-x-0 top-auto bottom-0 left-0 max-w-none translate-x-0 translate-y-0 rounded-t-xl rounded-b-none border-x-0 border-b-0 pr-[max(20px,env(safe-area-inset-right))] pb-[max(20px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] sm:max-w-none"
            : "w-[min(400px,calc(100vw-32px))] sm:max-w-none",
        )}
      >
        <AlertDialogTitle className="sr-only">{confirmLabel}</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-foreground">{message}</AlertDialogDescription>
        <AlertDialogFooter className={isPhone ? "flex-col-reverse gap-2" : "gap-2"}>
          <AlertDialogCancel disabled={busy} className={cn(button.ghost, isPhone && "w-full")}>
            {t("role.cancel")}
          </AlertDialogCancel>
          <Button type="button" variant="outline" disabled={busy} className={cn(button.danger, isPhone && "w-full")} onClick={() => void submit()}>
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
