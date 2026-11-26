// 開合動畫的共用邏輯（docs/motion.md 第 3 節「開合依展示目的分類」、ADR 0043）。
// 元件掛上 data-motion="<種類>" 與 data-state="open" | "closed"，index.css 依這兩個屬性播動畫；
// 退場要等動畫播完才移除元素，所以這裡先保留元素一小段時間（時間讀同一組 CSS 變數，JS 與 CSS 不會各說各話）。
import { type RefObject, useEffect, useState } from "react";

/** 開合的種類（見 motion.md 第 3 節）：新增種類前先改規範。float（浮層）與 hover 才出現的東西沒有動畫，所以不在這裡。 */
export type MotionKind = "reveal" | "modal" | "drawer" | "toast" | "scrim";

/** 各種類「關閉」動畫的時間來源（CSS 變數）。 */
const CLOSE_VAR: Record<MotionKind, string> = {
  reveal: "--sg-dur-slide",
  modal: "--sg-dur-close",
  drawer: "--sg-dur",
  toast: "--sg-dur-close",
  scrim: "--sg-dur-close",
};

/** 關閉動畫要等多久（毫秒）；使用者要求減少動態、或讀不到變數時為 0（立刻關閉）。 */
export function motionMs(kind: MotionKind = "modal"): number {
  if (typeof window === "undefined" || typeof document === "undefined") return 0;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0;
  const v = getComputedStyle(document.documentElement).getPropertyValue(CLOSE_VAR[kind]).trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return v.endsWith("ms") ? n : v.endsWith("s") ? n * 1000 : 0;
}

/** 開啟時立即掛上；關閉時保留到退場動畫結束。 */
export function usePresence(open: boolean, kind: MotionKind = "modal"): { mounted: boolean; state: "open" | "closed" } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const id = window.setTimeout(() => setMounted(false), motionMs(kind));
    return () => window.clearTimeout(id);
  }, [open, kind]);
  return { mounted: open || mounted, state: open ? "open" : "closed" };
}

/** 原生 <dialog>：開啟時 showModal，關閉時先播退場動畫再 close()。種類取自 dialog 的 data-motion（預設 modal）。 */
export function useDialogPresence(ref: RefObject<HTMLDialogElement | null>, open: boolean, onOpen?: () => void) {
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      if (!d.open) {
        d.showModal();
        onOpen?.();
      }
      d.dataset.state = "open";
      return;
    }
    if (!d.open) return;
    d.dataset.state = "closed";
    const kind = (d.dataset.motion as MotionKind | undefined) ?? "modal";
    const id = window.setTimeout(() => d.open && d.close(), motionMs(kind));
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/** Esc 要走退場動畫：擋掉原生立即關閉，交給父層把 open 設為 false。 */
export function dialogCancel(close: () => void) {
  return (e: { preventDefault: () => void }) => {
    e.preventDefault();
    close();
  };
}
