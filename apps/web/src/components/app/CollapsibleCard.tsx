// 可摺疊的區塊（design.md 7.2、ADR 0035）：全站唯一的摺疊元件，外觀與 SectionCard 一致。
// 標題列整列是按鈕（觸控 ≥40px），右側可放一行摘要；展開、收合沒有動畫（docs/motion.md）。
import { type ReactNode, useId, useState } from "react";
import { G } from "./glyphs";

export function CollapsibleCard({
  title,
  summary,
  defaultOpen = false,
  children,
  id,
}: {
  title: string;
  /** 收合時顯示在標題右側的一句話（例如筆數）。 */
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  id?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  const Chevron = open ? G.chevronDown : G.chevronRight;
  return (
    <section id={id} className="flex scroll-mt-[calc(var(--pagebar-h,44px)+48px)] flex-col rounded-md border bg-card">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2 rounded-md px-4 py-2 text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Chevron size={16} aria-hidden className="shrink-0 text-muted-foreground" />
        <h2 className="text-base font-medium">{title}</h2>
        {summary && <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span>}
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-3 px-4 pt-1 pb-4">
          {children}
        </div>
      )}
    </section>
  );
}
