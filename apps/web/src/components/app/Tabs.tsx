// 分頁（design.md 7.2、ADR 0035）：全站唯一的分頁元件——膠囊底色的選中項、滑動的指示器、窄螢幕橫向捲動。
// 項目有 href 就是連結（路由切換，aria-current），沒有就是按鈕（頁面內切換，role=tab）。
// 設定、專案、Repo 與伺服器狀態都用它；不要在頁面另刻分頁樣式。
import { type ReactNode, useCallback } from "react";
import { useScrollStrip } from "../../lib/scrollStrip";
import { useIndicator } from "./useIndicator";
import { Link } from "./ui";

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  /** 有 href 時是連結。 */
  href?: string;
  /** 按鈕分頁的 id 與對應的面板 id（無障礙）。 */
  id?: string;
  controls?: string;
  /** 所屬群組的標題（與 SideNav 同一份分組）：換群組時在分頁前面插入一個小字標題與分隔線。 */
  group?: string;
}

const ring = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className = "",
}: {
  items: TabItem<T>[];
  value: T | undefined;
  onChange?: (v: T) => void;
  label: string;
  className?: string;
}) {
  const { ref: indicatorRef, indicator } = useIndicator<HTMLElement>(value, { className: "rounded-md bg-accent" });
  // 窄螢幕橫向捲動時，目前分頁捲進畫面、可捲的一側淡出（design.md 6.4）。
  const stripRef = useScrollStrip<HTMLElement>(value);
  const ref = useCallback(
    (node: HTMLElement | null) => {
      indicatorRef(node);
      stripRef(node);
    },
    [indicatorRef, stripRef],
  );
  const linked = items.some((i) => i.href);
  const cls = (active: boolean) =>
    `relative inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md px-3 text-sm transition-colors duration-(--sg-dur-slide) ease-out ${ring} pointer-coarse:h-10 ${
      active ? "font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
    }`;
  const body = (
    <>
      {indicator}
      {items.map((i, n) => {
        const active = i.value === value;
        const first = i.group !== undefined && i.group !== items[n - 1]?.group;
        const tab = i.href ? (
          <Link key={i.value} href={i.href} aria-current={active ? "page" : undefined} data-active={active} className={cls(active)}>
            {i.label}
          </Link>
        ) : (
          <button key={i.value} type="button" role="tab" id={i.id} aria-selected={active} aria-controls={i.controls} data-active={active} onClick={() => onChange?.(i.value)} className={cls(active)}>
            {i.label}
          </button>
        );
        return first ? (
          <span key={`group-${i.group}`} className="contents">
            <span className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap px-2 text-xs font-medium text-muted-foreground pointer-coarse:h-10 ${n > 0 ? "ml-1 border-l border-border pl-3" : ""}`}>{i.group}</span>
            {tab}
          </span>
        ) : (
          tab
        );
      })}
    </>
  );
  const shared = `no-scrollbar relative flex min-w-0 max-w-full gap-1 overflow-x-auto ${className}`;
  return linked ? (
    <nav ref={ref} aria-label={label} className={shared}>
      {body}
    </nav>
  ) : (
    <div ref={ref} role="tablist" aria-label={label} className={shared}>
      {body}
    </div>
  );
}
