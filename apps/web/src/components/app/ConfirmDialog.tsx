import { useEffect, useRef } from "react";
import { t } from "../../i18n";
import { closeOnBackdrop } from "../../lib/dismiss";
import { button } from "./styles";

/** 需確認的操作用對話框（design.md 第 7 節）。原生 <dialog> 提供焦點鎖定與 Esc 關閉。 */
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
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onCancel}
      onClick={(e) => closeOnBackdrop(e, onCancel)}
      className="m-auto w-[min(400px,calc(100vw-32px))] rounded-lg border border-border bg-card p-5 text-foreground shadow-lg backdrop:bg-black/30"
    >
      <p className="text-sm">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onCancel}>
          {t("role.cancel")}
        </button>
        <button type="button" className={button.danger} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
