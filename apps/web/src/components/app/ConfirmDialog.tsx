import { useRef } from "react";
import { dialogCancel, useDialogPresence } from "../../lib/presence";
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

  useDialogPresence(ref, open);

  return (
    <dialog
      ref={ref}
      onClose={onCancel}
      onCancel={dialogCancel(onCancel)}
      onClick={(e) => closeOnBackdrop(e, onCancel)}
      className="data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:fill-mode-forwards duration-(--sg-dur) m-auto w-[min(400px,calc(100vw-32px))] rounded-lg border border-border bg-card p-5 text-foreground shadow-lg backdrop:bg-black/30"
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
