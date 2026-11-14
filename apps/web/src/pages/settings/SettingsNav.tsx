import { PageBar, PageTitle } from "../../components/app/PageBar";
import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { usePath } from "../../lib/router";

const ring = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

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
  const tab = (active: boolean) =>
    `inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md px-3 text-sm transition-colors duration-120 ease-out ${ring} ${
      active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
    }`;
  return (
    <PageBar>
      <PageTitle>{t("nav.settings")}</PageTitle>
      <nav aria-label={t("nav.settings")} className="flex gap-1">
        <Link href="/settings/account" aria-current={inPersonal ? "page" : undefined} className={tab(inPersonal)}>
          {t("settings.personal")}
        </Link>
        {orgHref && (
          <Link href={orgHref} aria-current={!inPersonal ? "page" : undefined} className={tab(!inPersonal)}>
            {t("settings.org")}
          </Link>
        )}
      </nav>
      {!inPersonal && orgItems.length > 1 && (
        <>
          <span aria-hidden className="hidden h-4 w-px bg-border md:block" />
          <nav aria-label={t("settings.org")} className="no-scrollbar flex min-w-0 max-w-full basis-full gap-1 overflow-x-auto md:basis-auto">
            {orgItems.map((i) => (
              <Link key={i.href} href={i.href} aria-current={path === i.href ? "page" : undefined} className={tab(path === i.href)}>
                {i.label}
              </Link>
            ))}
          </nav>
        </>
      )}
    </PageBar>
  );
}
