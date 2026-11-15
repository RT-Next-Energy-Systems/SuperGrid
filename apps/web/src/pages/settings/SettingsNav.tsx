import { PageBar, PageTitle } from "../../components/app/PageBar";
import { Tabs } from "../../components/app/Tabs";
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

/** 設定頁頂部：「個人設定」與「組織設定」是兩個分開的頁面，組織設定下再分子頁。只顯示有權限的項目。 */
export function SettingsNav({ me }: { me: Me }) {
  const path = usePath();
  const has = (p: string) => me.permissions.includes(p);
  const orgHref = orgSettingsHref(me);
  const inPersonal = path === "/settings/account";
  const orgItems = [
    ...(has("system.roles.manage") || has("system.members.manage") ? [{ href: "/settings/members", label: t("settings.membersRoles") }] : []),
    ...(has("kb.departments.manage") ? [{ href: "/settings/departments", label: t("settings.departments") }] : []),
    ...(has("system.integrations.manage") ? [{ href: "/settings/integrations", label: t("settings.integrations") }] : []),
    ...(has("system.invitations.manage") ? [{ href: "/settings/invitations", label: t("settings.invitations") }] : []),
    ...(has("system.server.view") ? [{ href: "/settings/server", label: t("settings.server") }] : []),
  ];
  return (
    <PageBar>
      <PageTitle>{t("nav.settings")}</PageTitle>
      <Tabs
        label={t("nav.settings")}
        value={inPersonal ? "personal" : "org"}
        items={[{ value: "personal", label: t("settings.personal"), href: "/settings/account" }, ...(orgHref ? [{ value: "org", label: t("settings.org"), href: orgHref }] : [])]}
      />
      {!inPersonal && orgItems.length > 1 && (
        <>
          <span aria-hidden className="hidden h-4 w-px bg-border md:block" />
          <Tabs label={t("settings.org")} value={path} className="basis-full md:basis-auto" items={orgItems.map((i) => ({ value: i.href, label: i.label, href: i.href }))} />
        </>
      )}
    </PageBar>
  );
}
