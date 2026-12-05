// 橫向捲動列（mobile-tablet.md 第 8 節、7.2）：手機與平板放不下的切換器（Segmented）、按鈕列包在這裡，
// 目前項目會捲進畫面、可捲的一側淡出。分頁（Tabs）與知識庫麵包屑已內建同一個行為（useScrollStrip）。
import type { ReactNode } from "react";
import { useScrollStrip } from "../../lib/scrollStrip";

export function ScrollStrip({ active, className = "", children }: { active?: unknown; className?: string; children: ReactNode }) {
  const ref = useScrollStrip<HTMLDivElement>(active);
  return (
    // overflow-y-hidden：只橫向捲，內容比列高時直向滑動不會推動這一條（見 Tabs.tsx）；overscroll-x-contain：滑到底不連動整頁。
    <div ref={ref} className={`no-scrollbar max-w-full touch-pan-x touch-pan-y overflow-x-auto overflow-y-hidden overscroll-x-contain ${className}`}>
      {children}
    </div>
  );
}
