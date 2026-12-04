// 列表內的快速選單：點圖示直接改狀態或優先級，不必開抽屜（design.md 第 7 節）。
// 鍵盤：Enter 或空白鍵開啟，上下鍵移動，Enter 選取，Esc 關閉並回到觸發按鈕。
// 浮層用標準的 Popover（Radix）：空間不夠時自動翻轉，不會跑到底部分頁列或螢幕外；手機自動變成貼底的底部面板（mobile-tablet.md M5、ADR 0044）。
import { G } from "./glyphs";
import { type ReactNode, useId, useRef, useState } from "react";
import { Popover } from "./Popover";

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
  wide = false,
  children,
}: {
  /** 觸發內容是文字按鈕（例如批次操作列）：依內容寬度，不套圖示用的正方形尺寸。 */
  wide?: boolean;
  label: string;
  value: T;
  options: PickerOption<T>[];
  onSelect: (value: T) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function choose(v: T) {
    setOpen(false);
    trigger.current?.focus();
    if (v !== value) onSelect(v);
  }

  return (
    <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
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
        className={`hit-ext inline-flex items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default ${wide ? "" : "size-(--control-h-s) transition-colors duration-120 ease-out hover:bg-accent disabled:hover:bg-transparent"}`}
      >
        {children}
      </button>
      <Popover
        anchor={trigger.current}
        open={open}
        onClose={close}
        width={176}
        label={label}
        // 初始焦點放在清單：上下鍵與 Enter 才收得到（不靠時序）。
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          list.current?.focus();
        }}
      >
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          ref={list}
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
          className="outline-none"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(o.value)}
              className={`ctl ctl-row flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm pointer-coarse:h-(--control-h) ${i === active ? "bg-accent text-accent-foreground" : ""}`}
            >
              {o.icon}
              <span className="flex-1 whitespace-nowrap">{o.label}</span>
              {o.value === value && <G.check size={16} aria-hidden className="text-muted-foreground" />}
            </li>
          ))}
        </ul>
      </Popover>
    </span>
  );
}
