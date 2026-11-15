// 編輯器內的建議選單（「/」指令、「@」提及頁面與任務）：全站唯一的外觀（design.md 7.2、ADR 0035）。
// 焦點留在編輯器，所以選項用 onMouseDown 取值並阻止搶焦點；鍵盤由 Tiptap suggestion 處理。
import { type ReactNode, type Ref } from "react";

export function SuggestionPanel({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div role="listbox" aria-label={label} className="max-h-[330px] w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg">
      {children}
    </div>
  );
}

export function SuggestionOption({
  active,
  onPick,
  children,
  innerRef,
  className = "",
}: {
  active: boolean;
  onPick: () => void;
  children: ReactNode;
  innerRef?: Ref<HTMLButtonElement>;
  className?: string;
}) {
  return (
    <button
      ref={innerRef}
      type="button"
      role="option"
      aria-selected={active}
      onMouseDown={(e) => {
        e.preventDefault();
        onPick();
      }}
      className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm pointer-coarse:min-h-10 ${active ? "bg-accent" : "hover:bg-accent/60"} ${className}`}
    >
      {children}
    </button>
  );
}
