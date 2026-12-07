// 需確認的操作用對話框（ADR 0055）：RTnexen UI Kit 的 ConfirmDialog（原生 dialog 元素 + showModal()）。
// 焦點鎖定、Esc、焦點還原、alertdialog 角色與「手機改成底部面板（確認在上、取消在下）」都由 kit 處理；
// 這裡只保留既有的呼叫方式（message、confirmLabel、可回傳 Promise 的 onConfirm）。
import { useState } from "react";
import { ConfirmDialog as KitConfirmDialog } from "@kit/UI";
import { t } from "../../i18n";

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
    <KitConfirmDialog
      open={open}
      title={confirmLabel}
      description={message}
      confirmLabel={confirmLabel}
      cancelLabel={t("role.cancel")}
      destructive
      loading={busy}
      onConfirm={() => void submit()}
      onCancel={onCancel}
    />
  );
}
