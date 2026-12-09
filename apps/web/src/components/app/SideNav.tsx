// 分組導覽（design.md 7.2「分組導覽」、ADR 0035）：全站唯一的「群組標題＋項目」側欄清單。
// 規則：每個項目都屬於某個群組，群組標題不是連結（小字、灰色、不可點），項目縮排在標題之下；
// 不會有「看起來像標題的連結」或「沒有標題的零散項目」。窄螢幕的橫向分頁由 Tabs 的 `group` 欄位呈現同一份分組。
import { Landmark } from "@kit/UI";
import { useDevice } from "../../lib/device";
import { Link } from "./ui";

export interface NavItem {
  href: string;
  label: string;
}
export interface NavGroup {
  /** 群組標題（必填：沒有標題的項目不該出現在分組導覽裡）。 */
  label: string;
  items: NavItem[];
}

const ring = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function SideNav({ groups, current, label, className = "" }: { groups: NavGroup[]; current: string | undefined; label: string; className?: string }) {
  const { touch } = useDevice();
  return (
    <Landmark as="nav" label={label} className={`flex flex-col ${className}`}>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g, gi) => {
          const id = `sidenav-${gi}`;
          return (
            <div key={g.label} role="group" aria-labelledby={id} className="flex flex-col gap-0.5 not-first:mt-4">
              <p id={id} className="flex h-7 items-center px-3 text-xs font-medium text-muted-foreground">
                {g.label}
              </p>
              {g.items.map((i) => {
                const active = i.href === current;
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex ${touch ? "h-11" : "h-8"} items-center rounded-md pr-3 pl-5 text-left text-sm transition-colors duration-120 ease-out ${ring} ${
                      active ? "on-selected nav-active" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    {i.label}
                  </Link>
                );
              })}
            </div>
          );
        })}
    </Landmark>
  );
}
