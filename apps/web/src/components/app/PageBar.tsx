import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * 頁面頂列（design.md 第 6.1 節）：標題、分頁、篩選、主要動作併在同一列，高度 44px，捲動時黏在內容區最上方。
 * 放在 <main> 的第一個子元素；<main> 左右各有 16px 內距，頂列以負邊距撐滿寬度。
 * `bare` 用於不需要底線的場合（例如其後緊接另一條黏頂列）。
 * 第一層頂列在窄螢幕會換行，高度不固定：它以 ResizeObserver 量出實際高度寫入 `--pagebar-h`，
 * 疊在它下方的黏頂元素（次要工具列 `secondary`、編輯器工具列）用這個變數當 top，不會互相重疊。
 */
export function PageBar({
  children,
  bare = false,
  secondary = false,
  className = "",
}: {
  children: ReactNode;
  bare?: boolean;
  /** 疊在第一層頂列下方的次要工具列：黏在第一層的實際高度之下，手機不黏頂。 */
  secondary?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (secondary) return;
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--pagebar-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--pagebar-h");
    };
  }, [secondary]);
  return (
    <div
      ref={ref}
      data-pagebar
      className={`z-10 print:hidden -mx-4 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 bg-container px-4 py-1.5 ${
        secondary ? "relative md:sticky md:top-[var(--pagebar-h,44px)]" : "sticky top-0"
      } ${bare ? "" : "border-b border-border"} ${className}`}
    >
      {children}
    </div>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="min-w-0 truncate text-base font-medium">{children}</h1>;
}
