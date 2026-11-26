// 手機底部面板頂端的「把手」（docs/mobile-tablet.md 第 5 節、ADR 0047）：
// 對齊 Apple HIG（可調整的面板要有 grabber、支援向下滑關閉）與 NN/g（不能只靠手勢，要有看得見、可點的關閉方式）。
// - 手指按著把手往下拖，面板跟著手指走（沒有補間，docs/motion.md 3.4「拖曳」）；放開時拖過 80px 或夠快就關閉，否則彈回原位。
// - 點一下把手也會關閉（鍵盤與螢幕閱讀器用 Esc 或這顆按鈕）。
// - 外觀 36×4px，點擊區用 .hit-ext 補到 44px（component-sizing.md）。
import { useRef } from "react";
import { t } from "../../i18n";

const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 0.5; // px/ms
const MOVE_SLOP = 4;

export function SheetGrabber({ onDismiss }: { onDismiss: () => void }) {
  const drag = useRef<{ y0: number; id: number; el: HTMLElement | null; moved: boolean; lastY: number; lastT: number; v: number } | null>(null);
  const suppressClick = useRef(false);

  return (
    <button
      type="button"
      aria-label={t("task.close")}
      className="hit-ext mx-auto flex h-5 w-full touch-none items-center justify-center"
      onPointerDown={(e) => {
        const el = e.currentTarget.closest<HTMLElement>('[data-slot="sheet-content"]');
        drag.current = { y0: e.clientY, id: e.pointerId, el, moved: false, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dy = Math.max(0, e.clientY - d.y0);
        if (dy > MOVE_SLOP) d.moved = true;
        const dt = e.timeStamp - d.lastT;
        if (dt > 0) d.v = (e.clientY - d.lastY) / dt;
        d.lastY = e.clientY;
        d.lastT = e.timeStamp;
        if (d.moved && d.el) d.el.style.transform = `translateY(${dy}px)`;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.id !== e.pointerId) return;
        if (!d.moved) return; // 沒有拖動：交給 onClick
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
        const dy = Math.max(0, e.clientY - d.y0);
        if (dy > DISMISS_DISTANCE || d.v > DISMISS_VELOCITY) onDismiss();
        else if (d.el) d.el.style.transform = "";
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d?.el) d.el.style.transform = "";
      }}
      onClick={() => {
        if (!suppressClick.current) onDismiss();
      }}
    >
      <span aria-hidden className="h-1 w-9 rounded-full bg-border" />
    </button>
  );
}
