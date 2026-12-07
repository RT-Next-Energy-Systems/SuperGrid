// 可摺疊的區塊（design.md 7.2、ADR 0035）：全站唯一的摺疊元件。標題列整列是按鈕（觸控 ≥40px），
// 展開與收合是「原地展開」（Reveal，舊版 motion.md（已由 RTnexen UI Kit 取代，ADR 0055） 第 3 節）。
// variant="card"（預設）：與 SectionCard 同外觀，標題是 h2，右側可放一行摘要（設定頁的次要內容）。
// variant="inline"：細框與小字，嵌在內容之間的補充區塊（例如資料庫的「未排程」清單）。
import { type ReactNode, useId, useState } from "react";
import { ExpandChevron, Reveal } from "./Reveal";

export function CollapsibleCard({
  title,
  summary,
  defaultOpen = false,
  variant = "card",
  children,
  id,
}: {
  title: string;
  /** 收合時顯示在標題右側的一句話（例如筆數）。 */
  summary?: ReactNode;
  defaultOpen?: boolean;
  variant?: "card" | "inline";
  children: ReactNode;
  id?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  const inline = variant === "inline";
  return (
    <section id={id} className={`flex flex-col rounded-card border ${inline ? "text-sm" : "scroll-mt-[calc(var(--pagebar-h,44px)+48px)] bg-card"}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-2 rounded-md px-4 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${inline ? "min-h-9 pointer-coarse:min-h-11 text-muted-foreground" : "min-h-11"}`}
      >
        <ExpandChevron open={open} className="text-muted-foreground" />
        {inline ? <span>{title}</span> : <h2 className="text-base font-medium">{title}</h2>}
        {summary && <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span>}
      </button>
      <Reveal id={panel} open={open}>
        <div className={`flex flex-col gap-3 px-4 pt-1 ${inline ? "pb-3" : "pb-4"}`}>{children}</div>
      </Reveal>
    </section>
  );
}
