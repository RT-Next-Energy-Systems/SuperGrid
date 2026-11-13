// 列表內的快速選單：點圖示直接改狀態或優先級，不必開抽屜（design.md 第 7 節）。
// 鍵盤：Enter 或空白鍵開啟，上下鍵移動，Enter 選取，Esc 關閉並回到觸發按鈕。
import { Check } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function PickerMenu<T extends string>({
  label,
  value,
  options,
  onSelect,
  disabled = false,
  children,
}: {
  label: string;
  value: T;
  options: PickerOption<T>[];
  onSelect: (value: T) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function choose(v: T) {
    setOpen(false);
    trigger.current?.focus();
    if (v !== value) onSelect(v);
  }

  return (
    <span ref={root} className="relative inline-flex" onClick={(e) => e.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen((v) => !v);
        }}
        className="inline-flex size-7 items-center justify-center rounded-md transition-colors duration-120 ease-out hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent"
      >
        {children}
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          ref={(el) => el?.focus()}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, options.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(options[active]!.value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            } else if (e.key === "Tab") setOpen(false);
          }}
          className="absolute left-0 top-8 z-20 min-w-36 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(o.value)}
              className={`flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm ${i === active ? "bg-accent text-accent-foreground" : ""}`}
            >
              {o.icon}
              <span className="flex-1 whitespace-nowrap">{o.label}</span>
              {o.value === value && <Check size={16} aria-hidden className="text-muted-foreground" />}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
