// 橫向捲動列（mobile-tablet.md 第 8 節）：手機與平板放不下的分頁、麵包屑、切換器改成橫向捲動時，
// 1. 目前項目（data-active="true" 或 aria-current="page"）一律捲進可視範圍，不會停在被切掉的位置；
// 2. 還有內容可以捲的那一側寫入 data-overflow（start／end／both），index.css 依它淡出邊緣，
//    使用者看得出「這裡可以滑」。只捲這一條，不捲動整頁（不用 scrollIntoView）。
// 用法：容器加 `no-scrollbar overflow-x-auto`，ref 掛上本 hook 回傳的 callback ref。
import { useCallback, useLayoutEffect, useState } from "react";

const PAD = 16;

/** 依捲動位置算出要淡出的邊；沒有溢出時為 null。 */
export function overflowEdges(scrollLeft: number, scrollWidth: number, clientWidth: number): "start" | "end" | "both" | null {
  const max = scrollWidth - clientWidth;
  if (max <= 1) return null;
  const start = scrollLeft > 1;
  const end = scrollLeft < max - 1;
  return start && end ? "both" : start ? "start" : end ? "end" : null;
}

/** 讓 [left, right]（相對於容器可視範圍）完整露出所需的新 scrollLeft；已完整露出時回傳原值。 */
export function revealScrollLeft(scrollLeft: number, clientWidth: number, left: number, right: number): number {
  if (left < PAD) return Math.max(0, scrollLeft + left - PAD);
  if (right > clientWidth - PAD) return scrollLeft + right - clientWidth + PAD;
  return scrollLeft;
}

export function useScrollStrip<T extends HTMLElement>(
  /** 目前項目；變了就重新捲到它。 */
  active?: unknown,
) {
  const [el, setEl] = useState<T | null>(null);
  const ref = useCallback((node: T | null) => setEl(node), []);

  useLayoutEffect(() => {
    if (!el) return;
    const update = () => {
      const edges = overflowEdges(el.scrollLeft, el.scrollWidth, el.clientWidth);
      if (edges) el.dataset.overflow = edges;
      else delete el.dataset.overflow;
    };
    const reveal = () => {
      const a = el.querySelector<HTMLElement>('[data-active="true"], [aria-current="page"]');
      if (a && el.scrollWidth > el.clientWidth) {
        const box = el.getBoundingClientRect();
        const r = a.getBoundingClientRect();
        el.scrollLeft = revealScrollLeft(el.scrollLeft, el.clientWidth, r.left - box.left, r.right - box.left);
      }
      update();
    };
    reveal();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(reveal);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [el, active]);

  return ref;
}
