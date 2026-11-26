// 平板：左右滑動側邊欄來展開或收起（mobile-tablet.md、ADR 0028）。
// 手指拖著側邊欄的寬度走（52px 的 rail ↔ 244px），放開時依距離與速度決定展開或收起，再用同一組動畫時間滑到定位。
// 只處理觸控；滑動期間吃掉隨後的 click，不會誤點到連結。垂直捲動不受影響（容器要設 touch-pan-y）。
import { type PointerEvent as ReactPointerEvent, type RefObject, useRef } from "react";
import { motionMs } from "./presence";

const RAIL = 52;
const FULL = 244;
const SLOP = 8;

export function useSidebarSwipe({ enabled, collapsed, setCollapsed, asideRef }: { enabled: boolean; collapsed: boolean; setCollapsed: (v: boolean) => void; asideRef: RefObject<HTMLElement | null> }) {
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const st = useRef<{ x: number; y: number; w0: number; id: number; drag: boolean; t: number; lastX: number; lastT: number; v: number } | null>(null);
  const suppress = useRef(false);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || e.pointerType !== "touch") return;
    st.current = { x: e.clientX, y: e.clientY, w0: collapsedRef.current ? RAIL : FULL, id: e.pointerId, drag: false, t: e.timeStamp, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const s = st.current;
    const aside = asideRef.current;
    if (!s || !aside || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.drag) {
      if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(dy)) return;
      // 已展開只認向左、rail 只認向右，方向不對就放掉，交還給原本的點擊與捲動。
      if ((s.w0 === FULL && dx > 0) || (s.w0 === RAIL && dx < 0)) {
        st.current = null;
        return;
      }
      s.drag = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      aside.style.transition = "none";
      if (collapsedRef.current) setCollapsed(false); // 先掛上遮罩與陰影，寬度由下面的 inline style 決定
    }
    const w = Math.max(RAIL, Math.min(FULL, s.w0 + dx));
    aside.style.width = `${w}px`;
    const dt = e.timeStamp - s.lastT;
    if (dt > 0) s.v = (e.clientX - s.lastX) / dt; // px/ms，正值 = 向右
    s.lastX = e.clientX;
    s.lastT = e.timeStamp;
  };

  const finish = (cancel: boolean) => {
    const s = st.current;
    const aside = asideRef.current;
    st.current = null;
    if (!s?.drag || !aside) return;
    suppress.current = true;
    setTimeout(() => (suppress.current = false), 0);
    const w = parseFloat(aside.style.width) || s.w0;
    const open = cancel ? s.w0 === FULL : Math.abs(s.v) > 0.4 ? s.v > 0 : w > (RAIL + FULL) / 2;
    aside.style.transition = "";
    aside.style.width = `${open ? FULL : RAIL}px`;
    setCollapsed(!open);
    window.setTimeout(() => {
      aside.style.width = "";
    }, motionMs("reveal") + 40);
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: () => finish(false),
    onPointerCancel: () => finish(true),
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!suppress.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
