// 切換條的滑動指示器：選中的底色（或底線）會滑到新選項，而不是瞬間跳過去（design.md 6.3、ADR 0028）。
// 用法：容器 ref 掛上 `ref`（容器需要 relative），選中的按鈕加 data-active="true" 並設 relative，
// 把 `indicator` 放在容器的第一個子元素。指示器量的是 data-active 的位置與大小，所以選項寬度變了也跟得上。
import { useLayoutEffect, useState } from "react";

interface Box {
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
  // 第一次量到位置時不播動畫（否則整頁一載入指示器就從左上角飛進來）。
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const a = el.querySelector<HTMLElement>('[data-active="true"]');
      setBox(a ? { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.querySelectorAll("[data-active]").forEach((c) => ro.observe(c));
    const raf = requestAnimationFrame(() => setAnimate(true));
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [el, active]);

  const indicator = box ? (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-0 ${underline ? "bottom-0" : "top-0"} ${animate ? "transition-[transform,width,height] duration-(--sg-dur) ease-[cubic-bezier(0.32,0.72,0,1)]" : ""} ${className}`}
      style={{ width: box.w, height: underline ? 2 : box.h, transform: underline ? `translateX(${box.x}px)` : `translate(${box.x}px, ${box.y}px)` }}
    />
  ) : null;

  return { ref, indicator };
}
