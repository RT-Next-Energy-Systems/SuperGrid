// 頁面頂列的篩選區（mobile-tablet.md M12）：
// 電腦：篩選控制項直接排在頂列同一列。
// 手機與平板：頂列只留一顆「篩選」按鈕（有套用時顯示數量），點開後依序排在浮層（手機是底部面板，平板是浮層）裡，
// 頂列不會為了放篩選而換成第二排。
import { type ReactNode, useState } from "react";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { G } from "./glyphs";
import { Popover } from "./Popover";
import { button } from "./styles";

export function PageBarFilters({
  children,
  activeCount = 0,
  label,
  className = "",
}: {
  children: ReactNode;
  /** 目前已套用的篩選數量，顯示在按鈕上。 */
  activeCount?: number;
  /** 按鈕與浮層的名稱；預設「篩選」。 */
  label?: string;
  className?: string;
}) {
  const { isDesktop, isPhone } = useDevice();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const name = label ?? t("filters.title");

  if (isDesktop) return <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>{children}</div>;

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={activeCount > 0 ? `${name} (${activeCount})` : name}
        className={`${button.sm.secondary} shrink-0 ${className}`}
        onClick={() => setOpen((v) => !v)}
      >
        <G.filter size={16} aria-hidden />
        <span>{name}</span>
        {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeCount}</span>}
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label={name} width={288}>
        {isPhone && (
          <div className="flex items-center justify-between border-b border-border px-2 pb-2">
            <span className="text-sm font-medium">{name}</span>
            {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">{activeCount}</span>}
          </div>
        )}
        <div className="flex flex-col gap-3 p-2">{children}</div>
      </Popover>
    </>
  );
}
