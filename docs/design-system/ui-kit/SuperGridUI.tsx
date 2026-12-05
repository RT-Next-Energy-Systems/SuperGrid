// SuperGrid UI：系統介面元件的可複製版本（docs/ui-kit/README.md）。
// 與 Solar Icons 互補：圖示由呼叫端傳入 @solar-icons/react 的元件（icon={<CalendarIcon />}），這裡只負責介面元件。
// 只依賴 React 與同資料夾的 supergrid-ui.css（不分層載入）；不依賴 SuperGrid 的 Tailwind、Radix、路由。
// SuperGrid 內的正式元件在 apps/web/src/components/app/（多了滑動指示器、路由與 i18n）。
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import "./supergrid-ui.css";

/** 圖示插槽：傳 Solar 圖示元件，例如 <MagnifierIcon />；尺寸由 CSS 依元件決定，不必傳 size。 */
type Icon = ReactNode;

export interface Option<T extends string> {
  value: T;
  label: string;
  icon?: Icon;
}

const join = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** 按鈕：variant 決定外觀，size 決定尺寸階層（S 32、M 36、L 40；觸控自動加高）。只有圖示時要給 label 當無障礙名稱。 */
export function Button({
  variant = "secondary",
  size = "m",
  icon,
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "s" | "m" | "l"; icon?: Icon; label?: string }) {
  return (
    <button
      type="button"
      aria-label={children ? undefined : label}
      className={join("sg-btn", `sg-btn--${variant}`, size !== "m" && `sg-btn--${size}`, !children && "sg-btn--icon", className)}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

/** 開關鈕（例：「指派給我」）：次要小按鈕，開啟時實心選取。 */
export function ToggleButton({ pressed, onChange, icon, children }: { pressed: boolean; onChange: (v: boolean) => void; icon?: Icon; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} className={join("sg-btn sg-btn--secondary sg-btn--s", pressed && "sg-selected")} onClick={() => onChange(!pressed)}>
      {icon}
      {children}
    </button>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={join("sg-input", props.className)} />;
}

export function Card({ children }: { children: ReactNode }) {
  return <section className="sg-card">{children}</section>;
}

/** 分頁（橫向）：選中是實心圓角。 */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: Option<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="sg-tabs">
      {items.map((i) => (
        <button key={i.value} type="button" role="tab" aria-selected={i.value === value} className={join("sg-tab", i.value === value && "sg-selected")} onClick={() => onChange(i.value)}>
          {i.icon}
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** 切換器（橫向）：同組互斥、一定有一個選中；灰底軌道，選中是實心圓角。 */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: Option<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="sg-segmented">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={join("sg-segment", o.value === value && "sg-selected")} onClick={() => onChange(o.value)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 分組導覽（縱向）：選中與左側導覽相同（往右緣漸層 + 右緣實線）。群組標題不可點。 */
export function SideNav({ groups, current, label }: { groups: { title: string; items: { href: string; label: string; icon?: Icon }[] }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="sg-sidenav">
      {groups.map((g) => (
        <div key={g.title} className="sg-sidenav">
          <div className="sg-sidenav-title">{g.title}</div>
          {g.items.map((i) => (
            <a key={i.href} href={i.href} aria-current={i.href === current ? "page" : undefined} className={join("sg-navitem", i.href === current && "sg-nav-active")}>
              {i.icon}
              {i.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** 手機與平板的底部分頁膠囊（橫向）：圖示 24px，選中是實心膠囊。 */
export function BottomNav({ items, current, label }: { items: (Option<string> & { href: string; icon: Icon })[]; current: string; label: string }) {
  return (
    <nav aria-label={label}>
      <div className="sg-bottomnav">
        {items.map((i) => (
          <a key={i.value} href={i.href} aria-label={i.label} aria-current={i.value === current ? "page" : undefined} className={join("sg-bottomnav-item", i.value === current && "sg-selected")}>
            {i.icon}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** 工具箱方格：圖示 22px＋文字。 */
export function ToolTile({ icon, label, href, active }: { icon: Icon; label: string; href: string; active: boolean }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className={join("sg-tile", active && "sg-selected")}>
      {icon}
      <span>{label}</span>
    </a>
  );
}

/** 日曆的日期格。 */
export function DayCell({ day, selected, label, onSelect }: { day: number; selected: boolean; label: string; onSelect: () => void }) {
  return (
    <button type="button" aria-pressed={selected} aria-label={label} className={join("sg-day", selected && "sg-selected")} onClick={onSelect}>
      {day}
    </button>
  );
}

/** 標籤；selected 時表示目前視角（例：總覽的「團隊」）。 */
export function Badge({ icon, selected, children }: { icon?: Icon; selected?: boolean; children: ReactNode }) {
  return (
    <span className={join("sg-badge", selected && "sg-selected")}>
      {icon}
      {children}
    </span>
  );
}

/** 頂列：標題在左，actions 靠右（patterns.md 第 2 節）。 */
export function PageBar({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="sg-pagebar">
      <h1 className="sg-pagebar-title">{title}</h1>
      {children && <div className="sg-pagebar-actions">{children}</div>}
    </header>
  );
}

/** 按鈕列：依「危險 → 次要 → 主要」排（CSS 會把危險按鈕推到最左），主要動作放最右（patterns.md 第 3 節）。 */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="sg-actions">{children}</div>;
}

/**
 * 摺疊群組（知識庫總覽的「團隊知識」「專案知識」）：箭頭在左，點整列展開／收合；內容有縮排導線。
 * 受控：open 與 onToggle 由呼叫端管（收合狀態要記住時存 localStorage 或網址）。
 * variant="card" 時整組包成卡片（對應 SuperGrid 的 CollapsibleCard）。展開動畫在主程式用 Reveal；這裡直接顯示／隱藏。
 */
export function Collapsible({
  title,
  summary,
  open,
  onToggle,
  onAdd,
  addLabel,
  addIcon,
  chevron,
  variant = "group",
  children,
}: {
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  addLabel?: string;
  addIcon?: Icon;
  /** 向右的箭頭（例：Solar 的 AltArrowRightIcon）；展開時 CSS 轉 90°。 */
  chevron: Icon;
  variant?: "group" | "card";
  children: ReactNode;
}) {
  return (
    <section className={join("sg-group", variant === "card" && "sg-card sg-card--collapsible")}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <button type="button" aria-expanded={open} className="sg-btn sg-btn--ghost sg-grouprow" style={{ flex: 1, justifyContent: "flex-start" }} onClick={onToggle}>
          {chevron}
          <span>{title}</span>
          {summary && <span className="sg-grouprow-summary">{summary}</span>}
        </button>
        {onAdd && <Button variant="ghost" size="s" icon={addIcon} label={addLabel} onClick={onAdd} />}
      </div>
      {open && <div className={variant === "group" ? "sg-groupbody" : undefined}>{children}</div>}
    </section>
  );
}

/** 空狀態：說明一句，動作最多一個。 */
export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="sg-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}
