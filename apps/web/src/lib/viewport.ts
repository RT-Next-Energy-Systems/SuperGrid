// 浮層定位用的「看得到的區域」（mobile-tablet.md 第 8 節）。
// 手機與平板叫出螢幕鍵盤時，iOS／iPadOS 不會縮小 window.innerHeight（版面視窗），只縮小 visualViewport；
// 用 innerHeight 判斷「下方放不放得下」，選單就會被擺到鍵盤底下看不到。所有 fixed 浮層（Popover、
// 「/」指令、「@」提及）都經過這裡定位，不要在元件裡直接讀 window.innerHeight／innerWidth。
import { type RefObject, useLayoutEffect, useState } from "react";
import { titlebarHeight } from "./pwa";

export interface Area {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** 目前看得到的區域（扣掉螢幕鍵盤、雙指縮放的位移），座標與 position: fixed 相同。 */
export function visibleArea(win: Pick<Window, "innerWidth" | "innerHeight"> & { visualViewport?: VisualViewport | null } = window): Area {
  const vv = win.visualViewport;
  if (!vv) return { top: 0, left: 0, width: win.innerWidth, height: win.innerHeight };
  return { top: vv.offsetTop, left: vv.offsetLeft, width: vv.width, height: vv.height };
}

/** 螢幕鍵盤蓋住版面視窗底部的高度（沒有鍵盤時為 0）；手機的底部面板用它避開鍵盤。 */
export function keyboardInset(win: Pick<Window, "innerHeight"> & { visualViewport?: VisualViewport | null } = window): number {
  const vv = win.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(win.innerHeight - (vv.offsetTop + vv.height)));
}

const GAP = 4;
const EDGE = 8;

/**
 * 把寬 w、高 h 的浮層放在錨點下方；下方放不下而上方放得下時翻到上方；都放不下時貼齊可見區域底部。
 * 左右夾在可見區域內，頂端讓出視窗控制列（WCO，design.md 6.3）。
 */
export function placeFloating(anchor: Pick<DOMRect, "top" | "bottom" | "left">, size: { w: number; h: number }, area: Area = visibleArea(), titlebar = titlebarHeight()): { left: number; top: number } {
  const minTop = Math.max(area.top + EDGE, titlebar + GAP);
  const maxBottom = area.top + area.height - EDGE;
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - size.h;
  const top = below + size.h > maxBottom && above > minTop ? above : Math.max(minTop, Math.min(below, maxBottom - size.h));
  const left = Math.max(area.left + EDGE, Math.min(anchor.left, area.left + area.width - size.w - EDGE));
  return { left, top };
}

/** 可見區域改變（螢幕鍵盤開關、旋轉、縮放）時呼叫 cb；回傳取消函式。 */
export function onVisibleAreaChange(cb: () => void): () => void {
  const vv = window.visualViewport;
  window.addEventListener("resize", cb);
  vv?.addEventListener("resize", cb);
  vv?.addEventListener("scroll", cb);
  return () => {
    window.removeEventListener("resize", cb);
    vv?.removeEventListener("resize", cb);
    vv?.removeEventListener("scroll", cb);
  };
}

/**
 * 捲動清單「填滿到可見區域底部」的高度（Issue #69，display-modes.md 3.3）：從清單頂端（以頁面未捲動時的位置計）
 * 到可見區域底部，扣掉底部分頁列（--bottom-nav-h）與一點留白；不低於 min。
 */
export function fillHeight(m: { top: number; scrollTop: number; viewBottom: number; bottomInset: number }, min: number, gap = 16): number {
  return Math.max(min, Math.floor(m.viewBottom - m.bottomInset - gap - (m.top + m.scrollTop)));
}

function scrollParent(el: HTMLElement): { scrollTop: number } {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return { scrollTop: window.scrollY };
}

/**
 * 固定高度的捲動清單（虛擬捲動要知道高度）改用這個：高度跟著視窗、螢幕鍵盤、旋轉與上方內容變化，不寫死像素。
 * `ready` 在清單元素掛上後變 true（例如資料載入完成）時重新量。
 */
export function useFillHeight(ref: RefObject<HTMLElement | null>, min: number, ready: unknown = true): number {
  const [height, setHeight] = useState(min);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const area = visibleArea();
      const rootStyle = getComputedStyle(document.documentElement);
      const nav = parseFloat(rootStyle.getPropertyValue("--ui-bottom-nav-h")) || parseFloat(rootStyle.getPropertyValue("--bottom-nav-h")) || 0;
      setHeight(fillHeight({ top: el.getBoundingClientRect().top, scrollTop: scrollParent(el).scrollTop, viewBottom: area.top + area.height, bottomInset: nav }, min));
    };
    measure();
    const off = onVisibleAreaChange(measure);
    const ro = new ResizeObserver(measure);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => {
      off();
      ro.disconnect();
    };
  }, [ref, min, ready]);
  return height;
}
