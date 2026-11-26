// 手機底部導覽列的滑動手勢：手指在列上橫向滑動，底色藥丸跟著落在手指下的項目，放開才切換（類似 iOS 的分頁列）。
// 只是點擊的捷徑：每一格仍是可點的連結或按鈕（mobile-tablet.md「手勢只是捷徑」）。
// 命中判斷用「開始按下時」每一格的位置快照：滑動中藥丸會改變各格寬度，若即時量會在邊界來回跳。
import { useCallback, useRef, useState } from "react";

const THRESHOLD = 10; // 橫向移動超過這個距離才算滑動，之下仍是點擊。

export function useBarSwipe(onCommit: (index: number) => void) {
  const [drag, setDrag] = useState<number | null>(null);
  // 手指目前的 clientX（拖曳中才有值）：指示器 1:1 跟著手指。
  const [x, setX] = useState<number | null>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  const st = useRef<{ id: number; x: number; rects: { l: number; r: number }[]; moved: boolean; idx: number | null } | null>(null);
  const suppressClick = useRef(false);

  const indexAt = (x: number, rects: { l: number; r: number }[]) => {
    if (!rects.length) return null;
    const i = rects.findIndex((c) => x >= c.l && x < c.r);
    return i >= 0 ? i : x < rects[0]!.l ? 0 : rects.length - 1;
  };

  const reset = useCallback(() => {
    st.current = null;
    setDrag(null);
    setX(null);
  }, []);

  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.button !== 0) return;
      const rects = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => {
        const b = el.getBoundingClientRect();
        return { l: b.left, r: b.right };
      });
      st.current = { id: e.pointerId, x: e.clientX, rects, moved: false, idx: null };
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      const s = st.current;
      if (!s || e.pointerId !== s.id) return;
      if (!s.moved) {
        if (Math.abs(e.clientX - s.x) < THRESHOLD) return;
        s.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      setX(e.clientX);
      const idx = indexAt(e.clientX, s.rects);
      if (idx !== s.idx) {
        s.idx = idx;
        setDrag(idx);
        if (idx !== null) navigator.vibrate?.(6);
      }
    },
    onPointerUp(e: React.PointerEvent<HTMLElement>) {
      const s = st.current;
      if (!s || e.pointerId !== s.id) return;
      if (s.moved) {
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        if (s.idx !== null) commit.current(s.idx);
      }
      reset();
    },
    onPointerCancel: reset,
    // 滑動結束後瀏覽器仍可能補一個 click；吃掉，避免重複切換。
    onClickCapture(e: React.MouseEvent<HTMLElement>) {
      if (suppressClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };

  return { drag, x, handlers };
}
