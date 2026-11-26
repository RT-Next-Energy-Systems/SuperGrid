// 浮層定位用的「看得到的區域」（mobile-tablet.md 第 8 節）。
// 手機與平板叫出螢幕鍵盤時，iOS／iPadOS 不會縮小 window.innerHeight（版面視窗），只縮小 visualViewport；
// 用 innerHeight 判斷「下方放不放得下」，選單就會被擺到鍵盤底下看不到。所有 fixed 浮層（Popover、
// 「/」指令、「@」提及）都經過這裡定位，不要在元件裡直接讀 window.innerHeight／innerWidth。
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
