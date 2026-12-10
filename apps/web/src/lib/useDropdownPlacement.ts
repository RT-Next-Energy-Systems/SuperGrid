// 絕對定位下拉的碰撞處理（mobile-tablet.md M5）：預設貼在錨點下方；可見區域（扣掉螢幕鍵盤與手機底部分頁列）放不下、
// 上方比較寬時翻到上方；兩邊都放不下就限制高度並可捲動。
// 給「不能用 Popover」的下拉用（例如編輯器的浮動工具列：Popover 是模態，會搶走編輯器焦點、選取就消失）。
import { useLayoutEffect, useRef, useState } from "react";
import { titlebarHeight } from "./pwa";
import { onVisibleAreaChange, visibleArea } from "./viewport";

const EDGE = 8;

export interface Placement {
  /** true：貼在錨點上方（bottom-full），false：下方（top-full）。 */
  up: boolean;
  /** 兩邊都放不下時的最大高度（px）；不需要限制時為 undefined。 */
  maxHeight?: number;
}

/** 純計算（可單元測試）：below／above 是錨點下方與上方可用的高度，h 是下拉的自然高度。 */
export function choosePlacement(below: number, above: number, h: number): Placement {
  if (h <= below) return { up: false };
  if (h <= above) return { up: true };
  return below >= above ? { up: false, maxHeight: Math.max(0, Math.floor(below)) } : { up: true, maxHeight: Math.max(0, Math.floor(above)) };
}

/**
 * 回傳下拉元素的 ref 與擺放方式。下拉的 offsetParent 是錨點（工具列）：預設的 `top-full` 讓它的頂端落在錨點下緣，
 * 上緣就是 offsetParent 的頂端。
 */
export function useDropdownPlacement<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  const [placement, setPlacement] = useState<Placement>({ up: false });

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = ref.current;
      const parent = el?.offsetParent as HTMLElement | null;
      if (!el || !parent) return;
      const area = visibleArea();
      const rootStyle = getComputedStyle(document.documentElement);
      const nav = parseFloat(rootStyle.getPropertyValue("--ui-bottom-nav-h")) || parseFloat(rootStyle.getPropertyValue("--bottom-nav-h")) || 0;
      const anchor = parent.getBoundingClientRect();
      const bottomLimit = area.top + area.height - nav - EDGE;
      const topLimit = Math.max(area.top + EDGE, titlebarHeight() + EDGE);
      // 自然高度：先拿掉先前套用的高度限制再量。
      const prev = el.style.maxHeight;
      el.style.maxHeight = "none";
      const h = el.scrollHeight;
      el.style.maxHeight = prev;
      const next = choosePlacement(bottomLimit - anchor.bottom - 4, anchor.top - topLimit - 4, h);
      setPlacement((cur) => (cur.up === next.up && cur.maxHeight === next.maxHeight ? cur : next));
    };
    measure();
    const off = onVisibleAreaChange(measure);
    return off;
  }, [open]);

  return { ref, placement };
}
