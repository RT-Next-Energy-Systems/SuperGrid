import type { ReactNode } from "react";

/**
 * 頁面頂列（design.md 第 6.1 節）：標題、分頁、篩選、主要動作併在同一列，高度 44px，捲動時黏在內容區最上方。
 * 放在 <main> 的第一個子元素；<main> 左右各有 16px 內距，頂列以負邊距撐滿寬度。
 * `bare` 用於不需要底線的場合（例如其後緊接另一條黏頂列）。
 */
export function PageBar({ children, bare = false, top = 0 }: { children: ReactNode; bare?: boolean; /** 黏頂時距離內容區頂端的像素（疊在另一條黏頂列下方時使用）。 */ top?: number }) {
  return (
    <div
      style={{ top }}
      data-pagebar
      className={`sticky z-10 -mx-4 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 bg-container px-4 py-1.5 ${bare ? "" : "border-b border-border"}`}
    >
      {children}
    </div>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="truncate text-base font-medium">{children}</h1>;
}
