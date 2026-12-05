// 行內改名（design.md 7.2、ADR 0035）：全站唯一的改名互動。
// Enter 儲存、Esc 取消、失焦儲存、空值或沒變就還原。兩種用法：
// 1. 樹狀列：改名中才掛載（給 onDone，結束時卸載），掛載時自動選取全部文字。
// 2. 面板內常駐的名稱欄位（不給 onDone）：同樣的鍵盤規則，取消時把文字還原。
import { useRef } from "react";
import { isCommitEnter } from "../../lib/keys";

export function InlineRename({
  value,
  onSave,
  onDone,
  label,
  maxLength = 200,
  className = "",
  autoFocus = true,
}: {
  value: string;
  /** 內容有改變且不是空白時呼叫（已 trim）。 */
  onSave: (next: string) => unknown;
  /** 結束改名（不論儲存或取消）；呼叫端在這裡卸載本元件。 */
  onDone?: () => void;
  label: string;
  maxLength?: number;
  className?: string;
  autoFocus?: boolean;
}) {
  const done = useRef(false);
  function finish(el: HTMLInputElement, save: boolean) {
    if (onDone) {
      if (done.current) return;
      done.current = true;
    }
    const next = el.value.trim();
    onDone?.();
    if (save && next && next !== value) void onSave(next);
    else el.value = value;
  }
  return (
    <input
      autoFocus={autoFocus}
      defaultValue={value}
      aria-label={label}
      maxLength={maxLength}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget, true)}
      onKeyDown={(e) => {
        if (isCommitEnter(e)) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          // 先還原再失焦，失焦時內容沒變就不會儲存。
          e.currentTarget.value = value;
          if (onDone) finish(e.currentTarget, false);
          else e.currentTarget.blur();
        }
      }}
      className={`min-w-0 rounded-sm bg-background px-1 text-sm outline-none ring-1 ring-ring ${className}`}
    />
  );
}
