// 觸控裝置的「點外面關閉」（design.md 6.2、ADR 0026）。
// 浮層與選單原本只聽 mousedown：iOS／iPadOS Safari 點在沒有點擊處理器的區域（背景、空白處）時不會送出滑鼠事件，
// 而 iPad 沒有 Esc 鍵，浮層就關不掉。這裡改用 pointer 事件（所有輸入裝置都會送出），做法參考 Radix UI
// DismissableLayer（MIT）與 Floating UI useDismiss（MIT）：滑鼠在 pointerdown 就關；觸控等到 pointerup，
// 而且手指沒有移動（點擊，而不是捲動或拖曳）才關。沒有複製它們的程式碼。
import { type MouseEvent as ReactMouseEvent, useEffect, useRef } from "react";

const TAP_SLOP = 10;

/** 開啟期間，點到 inside 以外的地方時呼叫 onOutside。inside 與 onOutside 每次渲染可以換，不必 memo。 */
export function useOutsidePress(enabled: boolean, inside: (target: Node) => boolean, onOutside: () => void) {
  const insideRef = useRef(inside);
  const outsideRef = useRef(onOutside);
  insideRef.current = inside;
  outsideRef.current = onOutside;

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    const isOutside = (e: PointerEvent) => e.target instanceof Node && !insideRef.current(e.target);
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        start = { x: e.clientX, y: e.clientY };
        return;
      }
      start = null;
      if (isOutside(e)) outsideRef.current();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || !start) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP;
      start = null;
      if (!moved && isOutside(e)) outsideRef.current();
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }, [enabled]);
}

/**
 * 原生 <dialog>（showModal）點在背景（::backdrop）時，click 的 target 是 dialog 本身、座標在它的範圍外。
 * 觸控裝置沒有 Esc，所以對話框與抽屜都要能點背景關閉。
 */
export function closeOnBackdrop(e: ReactMouseEvent<HTMLDialogElement>, close: () => void) {
  if (e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  if (outside) close();
}
