// 手機與平板底部面板頂端的「把手」與整張面板下拉關閉手勢（docs/design-system/display-modes.md M13、ADR 0047）：
// 對齊 Apple HIG（可調整的面板要有 grabber、支援向下滑關閉）與 NN/g（不能只靠手勢，要有看得見、可點的關閉方式）。
// - 在面板內任意位置（處於捲動頂端時）或把手上往下拖，面板 1:1 跟著手指走（沒有補間，docs/design-system/motion.md 3.4「拖曳」）；
//   放開時拖過 80px 或夠快就關閉，否則彈回原位；向上滑仍維持內容正常捲動。
// - 點一下把手也會關閉（鍵盤與螢幕閱讀器用 Esc 或這顆按鈕）。
// - 把手外觀 36×4px，點擊區用 .hit-ext 補到 44px（component-sizing.md）。
import { useEffect, useRef } from "react";
import { t } from "../../i18n";

export const SHEET_DISMISS_DISTANCE = 80;
export const SHEET_DISMISS_VELOCITY = 0.5; // px/ms
const MOVE_SLOP = 6;

/** 判斷這次拖曳結束是否達到下拉關閉門檻（距離 > 80px 或向下速度 > 0.5 px/ms）。 */
export function shouldDismissSheet(dy: number, velocity: number): boolean {
  return dy > SHEET_DISMISS_DISTANCE || velocity > SHEET_DISMISS_VELOCITY;
}

/** 判斷手勢位移後是否應接手為「面板下拉收合」：必須向下為主，且來自把手或捲動容器已在頂端。 */
export function shouldCaptureSheetPull(dx: number, dy: number, fromGrabber: boolean, hasScrolled: boolean): boolean {
  return dy > 0 && dy > Math.abs(dx) && (fromGrabber || !hasScrolled);
}

/** 檢查從觸發元素到面板根容器之間，是否有尚未捲回頂端的可捲動區塊。 */
export function hasScrolledAncestor(target: EventTarget | null, root: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.scrollHeight > el.clientHeight && el.scrollTop > 0) return true;
    if (el === root) break;
    el = el.parentElement;
  }
  return false;
}

function isInteractiveInput(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

/**
 * 掛在底部面板（SheetContent side="bottom"）上的下拉關閉手勢：
 * - 觸控走非被動（passive: false）的 touchmove，決定下拉關閉時才 preventDefault 接手，往上滑完全交給瀏覽器原生捲動。
 * - 滑鼠／觸控筆走 pointer 事件，方便平板外接滑鼠與桌面模擬模式操作。
 * - 一旦進入拖曳，capture 階段攔截放開後的合成 click，避免在按鈕或連結上下拉時誤觸跳轉。
 */
export function useSheetSwipe(onDismiss: () => void) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const suppressClick = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  function armClickSuppression() {
    suppressClick.current = true;
    setTimeout(() => {
      suppressClick.current = false;
    }, 80);
  }

  function finish(sheet: HTMLElement, dy: number, velocity: number) {
    if (shouldDismissSheet(dy, velocity)) {
      dismissRef.current();
    } else {
      sheet.style.transform = "";
    }
  }

  return {
    onTouchStart(e: React.TouchEvent<HTMLElement>) {
      if (e.touches.length !== 1 || isInteractiveInput(e.target)) return;
      const sheet = e.currentTarget;
      const fromGrabber = e.target instanceof HTMLElement && Boolean(e.target.closest("[data-sheet-grabber]"));
      if (!fromGrabber && hasScrolledAncestor(e.target, sheet)) return;

      cleanupRef.current?.();
      const first = e.touches[0]!;
      const x0 = first.clientX;
      const y0 = first.clientY;
      let lastY = y0;
      let lastT = e.timeStamp;
      let v = 0;
      let decided = false;
      let dragging = false;

      const stop = () => {
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onEnd);
        window.removeEventListener("touchcancel", onCancel);
        cleanupRef.current = null;
      };

      const onMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) {
          if (dragging) sheet.style.transform = "";
          stop();
          return;
        }
        const touch = ev.touches[0]!;
        const dx = touch.clientX - x0;
        const dy = touch.clientY - y0;
        if (!decided) {
          if (Math.abs(dx) <= MOVE_SLOP && Math.abs(dy) <= MOVE_SLOP) return;
          decided = true;
          if (shouldCaptureSheetPull(dx, dy, fromGrabber, hasScrolledAncestor(ev.target, sheet))) {
            dragging = true;
          } else {
            stop();
            return;
          }
        }
        if (ev.cancelable) ev.preventDefault();
        const dt = ev.timeStamp - lastT;
        if (dt > 0) v = (touch.clientY - lastY) / dt;
        lastY = touch.clientY;
        lastT = ev.timeStamp;
        const offset = Math.max(0, dy);
        sheet.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
      };

      const onEnd = (ev: TouchEvent) => {
        stop();
        if (!dragging) return;
        armClickSuppression();
        const endY = ev.changedTouches[0]?.clientY ?? lastY;
        finish(sheet, Math.max(0, endY - y0), v);
      };

      const onCancel = () => {
        stop();
        if (dragging) sheet.style.transform = "";
      };

      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onEnd);
      window.addEventListener("touchcancel", onCancel);
      cleanupRef.current = stop;
    },

    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.pointerType === "touch" || e.button !== 0 || isInteractiveInput(e.target)) return;
      const sheet = e.currentTarget;
      const fromGrabber = e.target instanceof HTMLElement && Boolean(e.target.closest("[data-sheet-grabber]"));
      if (!fromGrabber && hasScrolledAncestor(e.target, sheet)) return;

      cleanupRef.current?.();
      const id = e.pointerId;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let lastY = y0;
      let lastT = e.timeStamp;
      let v = 0;
      let decided = false;
      let dragging = false;

      const stop = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        cleanupRef.current = null;
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        const dx = ev.clientX - x0;
        const dy = ev.clientY - y0;
        if (!decided) {
          if (Math.abs(dx) <= MOVE_SLOP && Math.abs(dy) <= MOVE_SLOP) return;
          decided = true;
          if (shouldCaptureSheetPull(dx, dy, fromGrabber, hasScrolledAncestor(ev.target, sheet))) {
            dragging = true;
          } else {
            stop();
            return;
          }
        }
        const dt = ev.timeStamp - lastT;
        if (dt > 0) v = (ev.clientY - lastY) / dt;
        lastY = ev.clientY;
        lastT = ev.timeStamp;
        const offset = Math.max(0, dy);
        sheet.style.transform = offset > 0 ? `translateY(${offset}px)` : "";
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        stop();
        if (!dragging) return;
        armClickSuppression();
        finish(sheet, Math.max(0, ev.clientY - y0), v);
      };

      const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        stop();
        if (dragging) sheet.style.transform = "";
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      cleanupRef.current = stop;
    },

    onClickCapture(e: React.MouseEvent<HTMLElement>) {
      if (suppressClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}

export function SheetGrabber({ onDismiss }: { onDismiss: () => void }) {
  return (
    <button
      type="button"
      data-sheet-grabber
      aria-label={t("task.close")}
      className="hit-ext mx-auto flex h-5 w-full touch-none items-center justify-center"
      onClick={onDismiss}
    >
      <span aria-hidden className="h-1 w-9 rounded-full bg-border" />
    </button>
  );
}

/** 往右拖曳超過這個距離（或夠快）就關閉右側抽屜。 */
export const DRAWER_DISMISS_DISTANCE = 96;

/** 判斷右側抽屜的橫向拖曳結束時是否關閉：向右位移夠遠或夠快。 */
export function shouldDismissDrawer(dx: number, velocity: number): boolean {
  return dx > DRAWER_DISMISS_DISTANCE || velocity > SHEET_DISMISS_VELOCITY;
}

function inHorizontalScroller(target: EventTarget | null, root: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== root) {
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
    el = el.parentElement;
  }
  return false;
}

/**
 * 右側抽屜的「向右滑動關閉」手勢（手機與平板，docs/design-system/display-modes.md M13）：
 * 面板 1:1 跟著手指往右移，放開時超過 96px 或夠快就關閉，否則彈回；垂直捲動、輸入框與橫向捲動區不受影響。
 * 手勢只是捷徑，標題列的關閉鈕仍在。
 */
export function useDrawerSwipe(onDismiss: () => void) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const state = useRef<{ x: number; y: number; t: number; lastX: number; lastT: number; dragging: boolean } | null>(null);
  return {
    onTouchStart(e: React.TouchEvent<HTMLElement>) {
      if (e.touches.length !== 1 || isInteractiveInput(e.target) || inHorizontalScroller(e.target, e.currentTarget)) {
        state.current = null;
        return;
      }
      const p = e.touches[0]!;
      state.current = { x: p.clientX, y: p.clientY, t: e.timeStamp, lastX: p.clientX, lastT: e.timeStamp, dragging: false };
    },
    onTouchMove(e: React.TouchEvent<HTMLElement>) {
      const s = state.current;
      if (!s) return;
      const p = e.touches[0]!;
      const dx = p.clientX - s.x;
      const dy = p.clientY - s.y;
      if (!s.dragging) {
        if (Math.abs(dy) > MOVE_SLOP && Math.abs(dy) > Math.abs(dx)) {
          state.current = null;
          return;
        }
        if (dx > MOVE_SLOP && dx > Math.abs(dy)) s.dragging = true;
        else return;
      }
      s.lastX = p.clientX;
      s.lastT = e.timeStamp;
      e.currentTarget.style.transform = `translateX(${Math.max(0, dx)}px)`;
    },
    onTouchEnd(e: React.TouchEvent<HTMLElement>) {
      const s = state.current;
      state.current = null;
      if (!s?.dragging) return;
      const dx = Math.max(0, s.lastX - s.x);
      const velocity = dx / Math.max(1, s.lastT - s.t);
      if (shouldDismissDrawer(dx, velocity)) dismissRef.current();
      else e.currentTarget.style.transform = "";
    },
    onTouchCancel(e: React.TouchEvent<HTMLElement>) {
      state.current = null;
      e.currentTarget.style.transform = "";
    },
  };
}
