// 原地展開（design.md 7.2「開合」、舊版 motion.md（已由 RTnexen UI Kit 取代，ADR 0055） 第 3 節、ADR 0043）：全站唯一的「展開後把下方內容推開」元件。
// 用於摺疊卡片、頁面樹與側邊欄的群組、專案清單、補充說明。高度由 CSS（index.css 的 data-motion="reveal"）補間，
// 收合後內容在動畫結束時卸載（重的內容不會一直留在畫面上）；箭頭用 ExpandChevron，旋轉 90°。
import type { ReactNode } from "react";
import { usePresence } from "../../lib/presence";
import { G } from "./glyphs";

export function Reveal({ open, children, id, className = "" }: { open: boolean; children: ReactNode; id?: string; className?: string }) {
  const { mounted, state } = usePresence(open, "reveal");
  return (
    <div id={id} data-motion="reveal" data-state={state} aria-hidden={!open || undefined} className={className}>
      <div>{mounted ? children : null}</div>
    </div>
  );
}

/** 展開箭頭：預設朝右，展開時轉 90°（120ms）。全站只有這一種箭頭，不要自己換 glyph。 */
export function ExpandChevron({ open, size = 16, className = "" }: { open: boolean; size?: number; className?: string }) {
  return <G.chevronRight size={size} aria-hidden className={`shrink-0 transition-transform duration-120 ease-out ${open ? "rotate-90" : ""} ${className}`} />;
}
