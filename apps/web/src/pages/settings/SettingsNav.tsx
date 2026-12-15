import type { ReactNode } from "react";
import { BackButton } from "@kit/UI";
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { type NavGroup, SideNav } from "../../components/app/SideNav";
import { Tabs } from "../../components/app/Tabs";
import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { usePath } from "../../lib/router";

/** 組織設定的第一個可用頁面（SYS-1）；沒有任何組織權限時回傳 null。 */
export function orgSettingsHref(me: Me): string | null {
  const has = (p: string) => me.permissions.includes(p);
  if (has("system.roles.manage") || has("system.members.manage")) return "/settings/members";
  if (has("kb.departments.manage")) return "/settings/departments";
  if (has("system.integrations.manage")) return "/settings/integrations";
  if (has("system.invitations.manage")) return "/settings/invitations";
  if (has("system.server.view")) return "/settings/server";
  return null;
}

/** 只顯示有權限的項目，分兩個群組（design.md 7.2「分組導覽」）：個人、組織；沒有任何組織權限時不顯示組織。 */
export function useSettingsGroups(me: Me): NavGroup[] {
  const has = (p: string) => me.permissions.includes(p);
  return [
    {
      label: t("settings.personal"),
      items: [
        { href: "/settings/account", label: t("settings.account") },
        { href: "/settings/ai", label: t("settings.ai") },
      ],
    },
    {
      label: t("settings.org"),
      items: [
        ...(has("system.roles.manage") || has("system.members.manage") ? [{ href: "/settings/members", label: t("settings.membersRoles") }] : []),
        ...(has("kb.departments.manage") ? [{ href: "/settings/departments", label: t("settings.departments") }] : []),
        ...(has("system.integrations.manage") ? [{ href: "/settings/integrations", label: t("settings.integrations") }] : []),
        ...(has("system.invitations.manage") ? [{ href: "/settings/invitations", label: t("settings.invitations") }] : []),
        ...(has("system.server.view") ? [{ href: "/settings/server", label: t("settings.server") }] : []),
      ],
    },
  ];
}

/** 子頁面（例如 /settings/ai/activity）也算在所屬分頁底下。 */
/** 同一個設定項目底下的子分頁（成員與角色，#101）也算在該項目。 */
const ALIAS: Record<string, string> = { "/settings/roles": "/settings/members" };
const isCurrent = (href: string, path: string) => {
  const p = ALIAS[path] ?? path;
  return p === href || p.startsWith(`${href}/`);
};

/** 所有設定頁共用的外框：桌面左側是凍結的分頁側欄，手機與平板是頂列下方凍結的橫向分頁。 */
export function SettingsPage({ me, onBack, backLabel, children }: { me: Me; onBack?: () => void; backLabel?: string; children: ReactNode }) {
  return (
    <main className="@container mx-auto w-full max-w-settings px-4 pb-6">
      <SettingsBar me={me} onBack={onBack} backLabel={backLabel} />
      <div className="flex flex-col gap-4 pt-4 md:flex-row md:items-start md:gap-6">
        <SettingsSidebar me={me} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
      </div>
    </main>
  );
}

/** 頂列：標題；手機與平板再多一排橫向分頁（一起凍結，--pagebar-h 含這一排）。群組標題以小字插在分頁之間。 */
function SettingsBar({ me, onBack, backLabel }: { me: Me; onBack?: () => void; backLabel?: string }) {
  const path = usePath();
  const items = useSettingsGroups(me).flatMap((g) => g.items.map((i) => ({ value: i.href, label: i.label, href: i.href, group: g.label })));
  return (
    <PageBar wrap>
      {onBack && <BackButton label={backLabel} onClick={onBack} />}
      <PageTitle>
        <Link href="/settings/account" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          {t("nav.settings")}
        </Link>
      </PageTitle>
      <Tabs label={t("nav.settings")} value={items.find((i) => isCurrent(i.href, path))?.href} className="basis-full md:hidden" items={items} />
    </PageBar>
  );
}

/** 桌面的左側分組側欄，黏在頂列下方。 */
function SettingsSidebar({ me }: { me: Me }) {
  const path = usePath();
  const groups = useSettingsGroups(me);
  const current = groups.flatMap((g) => g.items).find((i) => isCurrent(i.href, path))?.href;
  return <SideNav label={t("nav.settings")} groups={groups} current={current} className="sticky top-[calc(var(--pagebar-h,44px)+16px)] hidden w-44 shrink-0 self-start md:flex" />;
}
