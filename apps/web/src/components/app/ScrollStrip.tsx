// 橫向捲動列（ADR 0055）：手機與平板放不下的切換器（Segmented）、按鈕列包在這裡。
// 目前項目會捲進畫面、可捲的一側淡出，全部由 RTnexen UI Kit 的 ScrollStrip 負責；這裡只保留 SuperGrid 既有的呼叫方式（active）。
// 分頁（Tabs）與知識庫麵包屑直接用 kit 的 useScrollStrip。
import type { ReactNode } from "react";
import { ScrollStrip as KitScrollStrip } from "@kit/UI";

const ACTIVE = '.ui-selected, [aria-current], [aria-selected="true"], [data-active="true"]';

export function ScrollStrip({ active, className = "", children }: { active?: unknown; className?: string; children: ReactNode }) {
  // overflow-y-hidden：只橫向捲，內容比列高時直向滑動不會推動這一條；overscroll-x-contain：滑到底不連動整頁。
  return (
    <KitScrollStrip activeSelector={ACTIVE} activeKey={typeof active === "string" || typeof active === "number" ? active : undefined} className={`no-scrollbar touch-pan-x touch-pan-y overflow-y-hidden overscroll-x-contain ${className}`}>
      {children}
    </KitScrollStrip>
  );
}
