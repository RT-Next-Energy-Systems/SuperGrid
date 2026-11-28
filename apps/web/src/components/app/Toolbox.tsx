// 工具箱（手機與平板底部分頁列的一格，取代原本的「搜尋」，mobile-tablet.md 第 3 節）：
// 收齊「所有」頁面的入口，不論是否已在底部分頁列出現過——分頁列只放最常用的幾格（HIG：數量要少），
// 其餘頁面（收件匣、日曆、各設定頁、最近的專案）都從這裡一鍵抵達；搜尋也收在這裡（指令面板）。
// 形態：底部面板（Sheet，motion.md 3.1「sheet」），頂端有把手（M13）；平板限寬置中、欄數依直式／橫式增加。
import type { ComponentType, ReactNode } from "react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useDevice } from "../../lib/device";
import { useSettingsGroups } from "../../pages/settings/SettingsNav";
import { G } from "./glyphs";
import { SheetGrabber, useSheetSwipe } from "./SheetGrabber";
import { Link } from "./ui";

type Icon = ComponentType<{ size?: number; "aria-hidden"?: boolean; className?: string }>;

const SETTINGS_ICON: Record<string, Icon> = {
  "/settings/account": G.account,
  "/settings/ai": G.ai,
  "/settings/members": G.members,
  "/settings/departments": G.department,
  "/settings/integrations": G.integrations,
  "/settings/invitations": G.invitations,
  "/settings/server": G.server,
};

const focus = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
// 每格固定 72px 高（h-18，≥ 64px 高且遠大於 44px 點擊區，M2）：避免 <button> 受未分層觸控 min-height 影響而與 <a> 不同高，
// 也避免單行與雙行標籤造成方格高低不一；圖示固定 size-5.5（22×22px）不縮放，文字固定雙行槽位讓同列圖示水平對齊。
const tile = (active: boolean) =>
  `relative flex h-18 w-full flex-col items-center justify-center gap-1 rounded-lg border px-1 py-1.5 text-center text-xs leading-4 transition-colors duration-120 ease-out ${focus} ${
    active ? "on-selected border-transparent bg-selected font-medium text-selected-foreground" : "border-border bg-card text-foreground active:bg-accent"
  }`;

const tileIconCls = "size-5.5 shrink-0";

function TileLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-8 w-full items-center justify-center">
      <span className="line-clamp-2 break-all">{children}</span>
    </span>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">{label}</h3>
      <ul className="grid grid-cols-(--toolbox-cols) gap-2">{children}</ul>
    </section>
  );
}

export interface ToolboxProps {
  me: Me;
  path: string;
  open: boolean;
  onClose: () => void;
  onSearch: () => void;
  unread: number;
  projects: { id: string; name: string }[];
}

export function Toolbox({ me, path, open, onClose, onSearch, unread, projects }: ToolboxProps) {
  const { isTablet } = useDevice();
  const sheetSwipe = useSheetSwipe(onClose);
  const settings = useSettingsGroups(me).filter((g) => g.items.length > 0);
  const is = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  const main: { href: string; label: string; icon: Icon; badge?: number }[] = [
    { href: "/inbox", label: t("nav.inbox"), icon: G.inbox, badge: unread },
    { href: "/", label: t("nav.home"), icon: G.overview },
    { href: "/projects", label: t("nav.projects"), icon: G.project },
    { href: "/kb", label: t("nav.kb"), icon: G.kb },
    { href: "/calendar", label: t("nav.calendar"), icon: G.calendarPage },
  ];
  const linkTile = (href: string, label: string, Icon: Icon, badge?: number) => (
    <li key={href}>
      {/* 換頁後由 Shell 依 path 關閉；這裡也立刻關，避免同一頁再點一次時面板留著。 */}
      <Link href={href} draggable={false} aria-current={is(href) ? "page" : undefined} className={tile(is(href))} onClick={onClose}>
        <Icon size={22} aria-hidden className={tileIconCls} />
        <TileLabel>{label}</TileLabel>
        {badge ? (
          <span className="absolute top-1.5 right-1.5 min-w-4 rounded-full bg-primary px-1 text-2xs font-medium leading-4 text-primary-foreground tabular-nums">
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
        {badge ? <span className="sr-only">{t("inbox.unreadCount", { n: badge })}</span> : null}
      </Link>
    </li>
  );

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        data-toolbox
        {...sheetSwipe}
        className={`mx-auto max-h-[min(80dvh,calc(100dvh-var(--titlebar-h)-env(safe-area-inset-top)-16px))] gap-0 overflow-y-auto overscroll-contain rounded-t-xl border-x-0 border-b-0 bg-popover pt-1 pr-[max(12px,env(safe-area-inset-right))] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(12px,env(safe-area-inset-left))] text-popover-foreground ${
          isTablet ? "max-w-(--toolbox-max-w) sm:rounded-xl sm:border-x" : ""
        }`}
      >
        <SheetTitle className="sr-only">{t("nav.toolbox")}</SheetTitle>
        <SheetGrabber onDismiss={onClose} />
        <div className="flex flex-col gap-4 pt-1 pb-1">
          <Group label={t("toolbox.main")}>
            {main.map((m) => linkTile(m.href, m.label, m.icon, m.badge))}
            <li>
              <button
                type="button"
                className={tile(false)}
                onClick={() => {
                  onClose();
                  onSearch();
                }}
              >
                <G.search size={22} aria-hidden className={tileIconCls} />
                <TileLabel>{t("nav.search")}</TileLabel>
              </button>
            </li>
          </Group>
          {projects.length > 0 && <Group label={t("toolbox.projects")}>{projects.map((p) => linkTile(`/projects/${p.id}`, p.name, G.project))}</Group>}
          {settings.map((g) => (
            <Group key={g.label} label={`${t("nav.settings")}・${g.label}`}>
              {g.items.map((i) => linkTile(i.href, i.label, SETTINGS_ICON[i.href] ?? G.settings))}
            </Group>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
