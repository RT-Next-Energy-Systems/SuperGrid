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
  {
    underline = false,
    className = "",
    follow = null,
    followWidth,
    maxHeight,
  }: {
    /** 底色的可見高度上限（CSS 長度），在選中項內垂直置中：點擊區比可見底色高時用（觸控分頁 44px、底色 S 高度）。 */
    maxHeight?: string;
    underline?: boolean;
    className?: string;
    /** 手勢拖曳中手指的 clientX：指示器改為 1:1 跟著手指（不補間），放開後從手指的位置滑回（或滑到新）選中項。 */
    follow?: number | null;
    /** 拖曳中的指示器寬度（預設沿用選中項的寬度）。 */
    followWidth?: number;
  } = {},
) {
  // 用 callback ref：容器可能晚一點才掛上（例如資料載入完才出現）。
  const [el, ref] = useState<T | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  // 第一次量到位置時沒有「從哪裡滑過來」，直接貼齊。
  const measured = useRef(false);
  // 拖曳結束後的一小段時間內，指示器要補間滑回目標（否則放開瞬間會直接跳回去）。
  const settling = useRef(false);
  const dragging = follow !== null && !underline;
  if (dragging) settling.current = true;
  useLayoutEffect(() => {
    if (dragging || !settling.current) return;
    const id = setTimeout(() => (settling.current = false), 300);
    return () => clearTimeout(id);
  }, [dragging]);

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

  // 拖曳中：x 以容器內側左緣為 0，限制在容器內；寬度改變時才補間（開始拖曳時從選中項的寬度縮到手指下的寬度）。
  let drag: { x: number; w: number } | null = null;
  if (dragging && el && box) {
    const r = el.getBoundingClientRect();
    const w = followWidth ?? box.w;
    drag = { w, x: Math.min(Math.max(follow! - r.left - el.clientLeft - w / 2, 0), Math.max(0, el.clientWidth - w)) };
  }
  const settle = box?.animate || settling.current;
  const indicator = box ? (
    <span
      aria-hidden
      data-dragging={drag ? "" : undefined}
      className={`pointer-events-none absolute left-0 ${underline ? "bottom-0" : "top-0"} ${drag ? "transition-[width] duration-(--sg-dur-slide) ease-(--sg-ease-slide)" : settle ? "transition-[transform,width,height] duration-(--sg-dur-slide) ease-(--sg-ease-slide)" : ""} ${className}`}
      style={{ /* KIT-GAP: SG-DYNAMIC */
        width: drag ? drag.w : box.w,
        height: underline ? 2 : maxHeight ? `min(${box.h}px, ${maxHeight})` : box.h,
        transform: underline
          ? `translateX(${box.x}px)`
          : `translate(${drag ? drag.x : box.x}px, ${maxHeight ? `calc(${box.y}px + (${box.h}px - min(${box.h}px, ${maxHeight})) / 2)` : `${box.y}px`})`,
      }}
    />
  ) : null;

  return { ref, indicator };
}
