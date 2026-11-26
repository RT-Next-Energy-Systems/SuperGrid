// 切換條的滑動指示器：選中的底色（或底線）會滑到新選項，而不是瞬間跳過去（design.md 6.3、ADR 0028）。
// 用法：容器 ref 掛上 `ref`（容器需要 relative），選中的按鈕加 data-active="true" 並設 relative，
// 把 `indicator` 放在容器的第一個子元素。指示器量的是 data-active 的位置與大小，所以選項寬度變了也跟得上。
// 做法參考 Grid 的 TabSwitcher：只有「選中的項目換了」才滑動；版面變動（寬度改變、重新顯示）直接貼齊，避免指示器停在錯的選項下。
import { useLayoutEffect, useRef, useState } from "react";

interface Box {
  animate: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function useIndicator<T extends HTMLElement = HTMLDivElement>(
  /** 選中值；變了就重新量。 */
  active: unknown,
  { underline = false, className = "" }: { underline?: boolean; className?: string } = {},
) {
  // 用 callback ref：容器可能晚一點才掛上（例如資料載入完才出現）。
  const [el, ref] = useState<T | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  // 第一次量到位置時沒有「從哪裡滑過來」，直接貼齊。
  const measured = useRef(false);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = (select: boolean) => {
      const a = el.querySelector<HTMLElement>('[data-active="true"]');
      // 寬度為 0 代表還沒排版（例如在隱藏的區塊裡），不能當成「在最左邊」。
      if (!a || a.offsetWidth === 0) return;
      const next = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, animate: select && measured.current };
      measured.current = true;
      // 位置與大小沒變就保留原狀：選項寬度跟著選取一起變時，ResizeObserver 會在滑動才開始的下一幀回報「沒變」，不能因此把動畫關掉（會被打斷）。
      setBox((p) => (p && p.x === next.x && p.y === next.y && p.w === next.w && p.h === next.h && (p.animate === next.animate || !next.animate) ? p : next));
    };
    measure(true);
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(el);
    el.querySelectorAll("[data-active]").forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [el, active]);

  const indicator = box ? (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-0 ${underline ? "bottom-0" : "top-0"} ${box.animate ? "transition-[transform,width,height] duration-(--sg-dur-slide) ease-(--sg-ease-slide)" : ""} ${className}`}
      style={{ width: box.w, height: underline ? 2 : box.h, transform: underline ? `translateX(${box.x}px)` : `translate(${box.x}px, ${box.y}px)` }}
    />
  ) : null;

  return { ref, indicator };
}
