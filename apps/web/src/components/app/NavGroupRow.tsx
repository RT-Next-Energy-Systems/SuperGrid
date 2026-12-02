import type { ReactNode } from "react";
import { focusRing } from "./PageTree";
import { ExpandChevron } from "./Reveal";
import { Link } from "./ui";

// 側邊欄「可展開的群組按鈕」唯一的實作（專案、知識庫共用）：選取底（.nav-active 的漸層與右緣色條）畫在整列外框，
// 所以會把展開箭頭一起包進去，色條在箭頭的右側。
export function NavGroupRow({ href, icon, label, active, current, onLinkClick, open, onToggle, toggleLabel, tall }: {
  href: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  current: boolean;
  onLinkClick?: () => void;
  open: boolean;
  onToggle: () => void;
  toggleLabel: string;
  tall?: boolean;
}) {
  return (
    <div className={`relative flex items-center rounded-md transition-colors duration-120 ease-out hover:bg-sidebar-accent ${active ? "nav-active" : ""}`}>
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        onClick={onLinkClick}
        className={`flex ${tall ? "!h-11" : "h-8"} min-w-0 flex-1 items-center gap-2 rounded-md px-2 pr-10 text-sm text-sidebar-foreground ${focusRing}`}
      >
        {icon}
        {label}
      </Link>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={toggleLabel}
        className={`absolute right-1 top-1/2 inline-flex hit-ext size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent ${focusRing}`}
      >
        <ExpandChevron open={open} />
      </button>
    </div>
  );
}
