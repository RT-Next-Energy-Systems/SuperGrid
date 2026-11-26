import type { ReactNode } from "react";
import { PageBar, PageTitle } from "../../components/app/PageBar";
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

/** 只顯示有權限的項目：第一組是個人，其後是組織。 */
function useSettingsItems(me: Me) {
  const has = (p: string) => me.permissions.includes(p);
  const personal = [
    { href: "/settings/account", label: t("settings.personal") },
    { href: "/settings/ai", label: t("settings.ai") },
  ];
  const org = [
    ...(has("system.roles.manage") || has("system.members.manage") ? [{ href: "/settings/members", label: t("settings.membersRoles") }] : []),
    ...(has("kb.departments.manage") ? [{ href: "/settings/departments", label: t("settings.departments") }] : []),
    ...(has("system.integrations.manage") ? [{ href: "/settings/integrations", label: t("settings.integrations") }] : []),
    ...(has("system.invitations.manage") ? [{ href: "/settings/invitations", label: t("settings.invitations") }] : []),
    ...(has("system.server.view") ? [{ href: "/settings/server", label: t("settings.server") }] : []),
  ];
  return { personal, org };
}

/** 子頁面（例如 /settings/ai/activity）也算在所屬分頁底下。 */
const isCurrent = (href: string, path: string) => path === href || path.startsWith(`${href}/`);

/** 所有設定頁共用的外框：桌面左側是凍結的分頁側欄，手機與平板是頂列下方凍結的橫向分頁。 */
export function SettingsPage({ me, children }: { me: Me; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-[1100px] px-4 pb-6">
      <SettingsBar me={me} />
      <div className="flex flex-col gap-4 pt-4 md:flex-row md:items-start md:gap-6">
        <SettingsSidebar me={me} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
      </div>
    </main>
  );
}

/** 頂列：標題；手機與平板再多一排橫向分頁（一起凍結，--pagebar-h 含這一排）。 */
function SettingsBar({ me }: { me: Me }) {
  const path = usePath();
  const { personal, org } = useSettingsItems(me);
  const all = [...personal, ...org];
  return (
    <PageBar>
      <PageTitle>{t("nav.settings")}</PageTitle>
      <Tabs label={t("nav.settings")} value={all.find((i) => isCurrent(i.href, path))?.href} className="basis-full md:hidden" items={all.map((i) => ({ value: i.href, label: i.label, href: i.href }))} />
    </PageBar>
  );
}

/** 桌面的左側分頁側欄，黏在頂列下方。 */
function SettingsSidebar({ me }: { me: Me }) {
  const path = usePath();
  const { personal, org } = useSettingsItems(me);
  const item = (i: { href: string; label: string }) => {
    const active = isCurrent(i.href, path);
    return (
      <Link
        key={i.href}
        href={i.href}
        aria-current={active ? "page" : undefined}
        className={`inline-flex h-8 items-center rounded-md px-3 text-left text-sm transition-colors duration-120 ease-out focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${
          active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
        }`}
      >
        {i.label}
      </Link>
    );
  };
  return (
    <nav aria-label={t("nav.settings")} className="sticky top-[calc(var(--pagebar-h,44px)+16px)] hidden w-44 shrink-0 flex-col gap-1 self-start md:flex">
      {personal.map(item)}
      {org.length > 0 && <p className="mt-3 px-3 text-xs text-muted-foreground">{t("settings.org")}</p>}
      {org.map(item)}
    </nav>
  );
}
