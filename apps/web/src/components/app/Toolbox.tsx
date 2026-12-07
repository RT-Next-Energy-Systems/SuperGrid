// 工具箱（手機與平板底部分頁列的一格，取代原本的「搜尋」，mobile-tablet.md 第 3 節）：
// 收齊「所有」頁面的入口，不論是否已在底部分頁列出現過——分頁列只放最常用的幾格（HIG：數量要少），
// 其餘頁面（收件匣、日曆、各設定頁、最近的專案）都從這裡一鍵抵達；搜尋也收在這裡（指令面板）。
// 形態：kit 的 BottomSheet 加 ToolTile 方格（ADR 0055）：把手、安全區、避開螢幕鍵盤與欄數（auto-fill）都由 kit 處理。
import type { ComponentType, ReactNode } from "react";
import { BottomSheet, ToolTile } from "@kit/UI";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { linkClick } from "../../lib/router";
import { useSettingsGroups } from "../../pages/settings/SettingsNav";
import { G } from "./glyphs";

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

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">{label}</h3>
      <ul className="ui-tiles">{children}</ul>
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
    <li key={href} className="contents">
      {/* 換頁後由 Shell 依 path 關閉；這裡也立刻關，避免同一頁再點一次時面板留著。 */}
      <ToolTile
        href={href}
        label={label}
        active={is(href)}
        draggable={false}
        onClick={(e) => {
          linkClick(href)(e);
          onClose();
        }}
        icon={
          <span className="relative inline-flex">
            <Icon size={22} aria-hidden />
            {badge ? (
              <>
                <span aria-hidden className="absolute -top-1.5 -right-3 min-w-4 rounded-full bg-primary px-1 text-2xs font-medium leading-4 text-primary-foreground tabular-nums">
                  {badge > 99 ? "99+" : badge}
                </span>
                <span className="sr-only">{t("inbox.unreadCount", { n: badge })}</span>
              </>
            ) : null}
          </span>
        }
      />
    </li>
  );

  return (
    <BottomSheet open={open} title={t("nav.toolbox")} onClose={onClose} data-toolbox>
      <div className="flex flex-col gap-4 pt-1 pb-1">
        <Group label={t("toolbox.main")}>
          {main.map((m) => linkTile(m.href, m.label, m.icon, m.badge))}
          <li className="contents">
            <button
              type="button"
              className="ui-tile"
              onClick={() => {
                onClose();
                onSearch();
              }}
            >
              <G.search size={22} aria-hidden />
              <span>{t("nav.search")}</span>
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
    </BottomSheet>
  );
}
