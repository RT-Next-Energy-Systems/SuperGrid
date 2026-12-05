// 分頁（design.md 7.2、ADR 0035）：全站唯一的分頁元件——膠囊底色的選中項、滑動的指示器、窄螢幕橫向捲動。
// 項目有 href 就是連結（路由切換，aria-current；shadcn 的 Tabs 不做路由，所以是 nav 加連結），沒有就是 shadcn/ui 的 Tabs（Radix，頁面內切換，role=tab，方向鍵移動）。
// 設定、專案、Repo 與伺服器狀態都用它；不要在頁面另刻分頁樣式。
import { type ReactNode, useCallback } from "react";
import { useScrollStrip } from "../../lib/scrollStrip";
import { useIndicator } from "./useIndicator";
import { Link } from "./ui";
import { Tabs as ShadTabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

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

const ring = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
// shadcn TabsTrigger 預設選中是白底方塊；本專案的選中底色是滑動的指示器，所以把它的選中樣式清掉。
const triggerReset = "flex-none border-transparent bg-transparent shadow-none data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-transparent data-[state=active]:text-selected-foreground dark:data-[state=active]:text-selected-foreground";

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
  // 觸控時分頁的點擊區是 44px，但選中的底色只到 S 高度（32px），不佔滿整條頂列（component-sizing.md）。
  const { ref: indicatorRef, indicator } = useIndicator<HTMLElement>(value, { className: "rounded-md selected-fade", maxHeight: "var(--control-h-s)" });
  // 窄螢幕橫向捲動時，目前分頁捲進畫面、可捲的一側淡出（mobile-tablet.md 第 8 節）。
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
    `tab-item relative inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md px-3 text-sm transition-colors duration-(--sg-dur-slide) ease-out ${ring} ${
      active ? "on-selected font-medium text-selected-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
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
          <TabsTrigger key={i.value} value={i.value} id={i.id} aria-controls={i.controls} data-active={active} className={`${cls(active)} ${triggerReset}`}>
            {i.label}
          </TabsTrigger>
        );
        return first ? (
          <span key={`group-${i.group}`} className="contents">
            <span className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap px-2 text-xs font-medium text-muted-foreground ${n > 0 ? "ml-1 border-l border-border pl-3" : ""}`}>{i.group}</span>
            {tab}
          </span>
        ) : (
          tab
        );
      })}
    </>
  );
  // 只能橫向捲：overflow-x 設 auto 時瀏覽器會把 overflow-y 也算成 auto，只要分頁比列高一點（觸控 40px 的分頁放進 36px 的列），
  // 手機上直向滑過頂列就會把這一條上下推動，而不是捲動頁面；所以鎖住縱向、橫向滑到底也不連動整頁（mobile-tablet.md M7）。
  const shared = `no-scrollbar relative flex min-w-0 max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain ${className}`;
  return linked ? (
    <nav ref={ref} aria-label={label} className={shared}>
      {body}
    </nav>
  ) : (
    <ShadTabs value={value} onValueChange={(v) => onChange?.(v as T)} className="min-w-0 max-w-full gap-0">
      <TabsList ref={ref} aria-label={label} className={`${shared} h-auto justify-start rounded-none bg-transparent p-0 group-data-[orientation=horizontal]/tabs:h-auto`}>
        {body}
      </TabsList>
    </ShadTabs>
  );
}
