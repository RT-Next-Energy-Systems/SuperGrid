// 進場與退場動畫的共用邏輯（Radix 的 data-state 慣例：元件掛上 data-state="open" | "closed"，CSS 依它播動畫）。
// 退場要等動畫播完才移除元素，所以這裡先保留元素一小段時間（design.md 6.3、ADR 0028）。
import { type RefObject, useEffect, useState } from "react";

/** 動畫時間讀 CSS 變數 --sg-dur（手機較長、電腦較短，見 index.css）；使用者要求減少動態時為 0。 */
export function motionMs(): number {
  if (typeof window === "undefined") return 0;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return 0;
  // 壓縮後的 CSS 可能把 220ms 寫成 .22s，兩種單位都要處理。
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--sg-dur").trim();
  const v = parseFloat(raw);
  if (!Number.isFinite(v)) return 150;
  return raw.endsWith("ms") ? v : v * 1000;
}

/** 開啟時立即掛上；關閉時保留到退場動畫結束。 */
export function usePresence(open: boolean): { mounted: boolean; state: "open" | "closed" } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const id = window.setTimeout(() => setMounted(false), motionMs());
    return () => window.clearTimeout(id);
  }, [open]);
  return { mounted: open || mounted, state: open ? "open" : "closed" };
}

/** 原生 <dialog>：開啟時 showModal，關閉時先播退場動畫再 close()。 */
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
    const id = window.setTimeout(() => d.open && d.close(), motionMs());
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
