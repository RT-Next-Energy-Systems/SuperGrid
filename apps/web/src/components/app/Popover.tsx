// 浮層：以 portal 掛在 body，依錨點定位，空間不夠時往上翻。點外面或按 Esc 關閉，並把焦點還給錨點。
// 用於資料庫的篩選、排序、儲存格編輯器等（不會被表格的捲動區域裁掉）。
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOutsidePress } from "../../lib/dismiss";
import { titlebarHeight } from "../../lib/pwa";

export function Popover({
  anchor,
  open,
  onClose,
  children,
  className = "",
  width,
  label,
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  width?: number;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const h = ref.current?.offsetHeight ?? 0;
      const w = ref.current?.offsetWidth ?? width ?? 240;
      const below = a.bottom + 4;
      // 視窗控制列覆蓋啟用時，頂端要讓出標題列，浮層不能蓋在視窗按鈕下。
      const minTop = Math.max(8, titlebarHeight() + 4);
      const top = below + h > window.innerHeight - 8 && a.top - 4 - h > minTop ? a.top - 4 - h : Math.max(minTop, Math.min(below, window.innerHeight - h - 8));
      const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
      setPos({ left, top });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, width, children]);

  // 點外面關閉：用 pointer 事件，iPad 點空白處才收得到（lib/dismiss.ts、ADR 0026）。
  useOutsidePress(
    open,
    (target) => {
      if (ref.current?.contains(target) || anchor?.contains(target)) return true;
      // 點到另一個浮層（例如選單裡再開的浮層）時不關閉。
      return Boolean((target as Element).closest?.("[data-popover]"));
    },
    onClose,
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 只有最上層的浮層處理 Esc。
      const all = document.querySelectorAll("[data-popover]");
      if (all[all.length - 1] !== ref.current) return;
      e.stopPropagation();
      onClose();
      anchor?.focus?.();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, anchor, onClose]);

  // 浮層沒有進場與退場動畫（docs/motion.md）：開了就在，關了就沒。
  if (!open || !anchor) return null;
  return createPortal(
    <div
      ref={ref}
      data-popover
      role="dialog"
      aria-label={label}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, visibility: pos ? "visible" : "hidden" }}
      className={`fixed z-50 max-h-[min(480px,calc(100dvh-16px))] overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg ${className}`}
    >
      {children}
    </div>,
    // 在 modal dialog（抽屜）裡開的浮層要掛在同一個 dialog 內，否則會被擋在最上層之下。
    anchor.closest("dialog") ?? document.body,
  );
}

/** 浮層裡的一般選單項目。 */
export function MenuItem({
  icon,
  children,
  onClick,
  danger = false,
  active = false,
  disabled = false,
  trailing,
  indent = 0,
  current = false,
  keepFocus = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
  /** 階層縮排（px），用於目錄這類有層級的清單。 */
  indent?: number;
  /** 目前所在的項目（目錄的目前章節）：標 aria-current 並加粗。 */
  current?: boolean;
  /** 點擊時不搶走焦點（編輯器內的浮動選單，焦點要留在文字上）。 */
  keepFocus?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      aria-current={current ? "location" : undefined}
      style={indent ? { paddingLeft: 8 + indent } : undefined}
      className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-120 ease-out hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50 pointer-coarse:h-10 ${danger ? "text-danger" : ""} ${active ? "bg-accent" : ""} ${current ? "font-medium" : ""}`}
    >
      {icon && <span className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}
