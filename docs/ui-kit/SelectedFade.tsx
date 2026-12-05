// SuperGrid「目前所在」選取元件：可獨立複製的版本（docs/ui-kit/selected-fade.md）。
// 只依賴 React 與同資料夾的 selected-fade.css；不依賴 SuperGrid 的 Tailwind、Radix、路由或圖示。
// 選取樣式與左側導覽相同：橫向項目從下往上淡出（底部實線），縱向清單從右往左淡出（右緣實線）；全部直角。
// SuperGrid 內的正式元件在 apps/web/src/components/app/（Tabs、Segmented、SideNav、Shell、Toolbox），多了滑動指示器與路由。
import type { ReactNode } from "react";
import "./selected-fade.css";

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

/** 橫向項目選中用 sg-selected-fade（底部實線），縱向清單用 sg-nav-active（右緣實線）。 */
const cls = (on: boolean, extra = "", vertical = false) => `sg-item ${extra} ${on ? (vertical ? "sg-nav-active" : "sg-selected-fade") : ""}`.trim();

/** 分頁：同一頁面層級的頁籤。 */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: Option<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="sg-tabs">
      {items.map((i) => (
        <button key={i.value} type="button" role="tab" aria-selected={i.value === value} className={cls(i.value === value)} onClick={() => onChange(i.value)}>
          {i.icon}
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** 切換器：同組互斥選項，灰底軌道；一定有一個選中。 */
export function Segmented<T extends string>({ options, value, onChange, label }: { options: Option<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="sg-segmented">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={cls(o.value === value)} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 分組導覽（縱向）：群組標題不可點，項目縮排在標題之下。 */
export function SideNav({ groups, current, label }: { groups: { title: string; items: { href: string; label: string }[] }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="sg-sidenav">
      {groups.map((g) => (
        <div key={g.title} className="sg-sidenav">
          <div className="sg-sidenav-title">{g.title}</div>
          {g.items.map((i) => (
            <a key={i.href} href={i.href} aria-current={i.href === current ? "page" : undefined} className={cls(i.href === current, "", true)}>
              {i.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** 手機／平板的底部分頁膠囊。 */
export function BottomNav({ items, current, label }: { items: (Option<string> & { href: string })[]; current: string; label: string }) {
  return (
    <nav aria-label={label}>
      <div className="sg-bottomnav">
        {items.map((i) => (
          <a key={i.value} href={i.href} aria-current={i.value === current ? "page" : undefined} aria-label={typeof i.label === "string" ? i.label : undefined} className={cls(i.value === current)}>
            {i.icon ?? i.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** 工具箱方格（圖示＋兩行字）。 */
export function ToolTile({ icon, label, href, active }: { icon: ReactNode; label: string; href: string; active: boolean }) {
  return (
    <a href={href} aria-current={active ? "page" : undefined} className={cls(active, "sg-tile")}>
      {icon}
      <span>{label}</span>
    </a>
  );
}

/** 開關鈕（例：「指派給我」篩選）。 */
export function ToggleChip({ pressed, onChange, children }: { pressed: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} className={cls(pressed, "sg-chip")} onClick={() => onChange(!pressed)}>
      {children}
    </button>
  );
}

/** 日曆的日期格。 */
export function DayCell({ day, selected, label, onSelect }: { day: number; selected: boolean; label: string; onSelect: () => void }) {
  return (
    <button type="button" aria-pressed={selected} aria-label={label} className={cls(selected, "sg-day")} onClick={onSelect}>
      {day}
    </button>
  );
}

/** 標示目前視角的標籤（非互動）。 */
export function SelectedBadge({ children }: { children: ReactNode }) {
  return <span className="sg-badge sg-selected-fade">{children}</span>;
}
