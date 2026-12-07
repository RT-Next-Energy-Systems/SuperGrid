// 分頁（ADR 0035、ADR 0055）：全站唯一的分頁元件。
// 頁內切換（按鈕分頁，role=tab、方向鍵移動、滑動指示器）直接用 RTnexen UI Kit 的 Tabs；
// 路由切換（項目有 href，nav 加連結、aria-current）與分群標題是 SuperGrid 自己的需求，kit 的 Tabs 沒有，
// 所以那種情況用 kit 的 .ui-tab 樣式（尺寸階層、觸控點擊區、hover）加自己的滑動指示器與橫向捲動淡出。
// 設定、專案、Repo 與伺服器狀態都用它；不要在頁面另刻分頁樣式。
import { type ReactNode, useCallback } from "react";
import { Tabs as KitTabs } from "@kit/UI";
import { useScrollStrip } from "../../lib/scrollStrip";
import { useIndicator } from "./useIndicator";
import { Link } from "./ui";

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  /** 有 href 時是連結。 */
  href?: string;
  /** 所屬群組的標題（與 SideNav 同一份分組）：換群組時在分頁前面插入一個小字標題與分隔線。 */
  group?: string;
}

// 只能橫向捲：overflow-x 設 auto 時瀏覽器會把 overflow-y 也算成 auto，所以鎖住縱向、橫向滑到底也不連動整頁（M7）。
const strip = "no-scrollbar min-w-0 max-w-full overflow-y-hidden overscroll-x-contain";

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className = "",
  idPrefix,
  panelId,
}: {
  items: TabItem<T>[];
  value: T | undefined;
  onChange?: (v: T) => void;
  label: string;
  className?: string;
  /** 外部 tabpanel 的對應（無障礙）：分頁 id 是「idPrefix-tab-值」（面板用 aria-labelledby 指它），panelId 是面板的 id。 */
  idPrefix?: string;
  panelId?: string;
}) {
  // 觸控時分頁的點擊區是 44px，但選中的底色只到 S 高度，不佔滿整條頂列。
  const { ref: indicatorRef, indicator } = useIndicator<HTMLElement>(value, { className: "rounded-md bg-selected", maxHeight: "var(--ui-control-h-s)" });
  // 窄螢幕橫向捲動時，目前分頁捲進畫面、可捲的一側淡出（mobile-tablet.md 第 8 節）。
  const stripRef = useScrollStrip<HTMLElement>(value);
  const ref = useCallback(
    (node: HTMLElement | null) => {
      indicatorRef(node);
      stripRef(node);
    },
    [indicatorRef, stripRef],
  );

  const plain = items.every((i) => !i.href && i.group === undefined && typeof i.label === "string");
  if (plain && value !== undefined) {
    return (
      <KitTabs
        ref={stripRefFor(ref)}
        label={label}
        value={value}
        onChange={(v) => onChange?.(v)}
        items={items.map((i) => ({ value: i.value, label: i.label as string }))}
        idPrefix={idPrefix}
        getPanelId={panelId ? () => panelId : undefined}
        className={`${strip} ${className}`}
      />
    );
  }

  const cls = (active: boolean) => `ui-tab ui-hit-ext shrink-0 whitespace-nowrap ${active ? "on-selected font-medium! text-selected-foreground!" : ""}`;
  return (
    <nav ref={ref} aria-label={label} className={`ui-tabs ${strip} ${className}`}>
      {indicator}
      {items.map((i, n) => {
        const active = i.value === value;
        const firstOfGroup = i.group !== undefined && i.group !== items[n - 1]?.group;
        const link = i.href ? (
          <Link key={i.value} href={i.href} aria-current={active ? "page" : undefined} data-active={active} className={cls(active)}>
            {i.label}
          </Link>
        ) : (
          <button key={i.value} type="button" aria-current={active ? "true" : undefined} data-active={active} onClick={() => onChange?.(i.value)} className={cls(active)}>
            {i.label}
          </button>
        );
        return firstOfGroup ? (
          <span key={`group-${i.group}`} className="contents">
            <span className={`inline-flex h-(--ui-control-h-s) shrink-0 items-center whitespace-nowrap px-2 text-xs font-medium text-muted-foreground ${n > 0 ? "ml-1 border-l border-border pl-3" : ""}`}>{i.group}</span>
            {link}
          </span>
        ) : (
          link
        );
      })}
    </nav>
  );
}

// kit 的 Tabs 是 div；掛捲動淡出用的 ref 型別轉成 div。
function stripRefFor(ref: (node: HTMLElement | null) => void) {
  return ref as (node: HTMLDivElement | null) => void;
}
