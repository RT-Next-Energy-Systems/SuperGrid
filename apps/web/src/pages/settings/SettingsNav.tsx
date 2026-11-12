import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { usePath } from "../../lib/router";

/** 系統設定的分頁列（SYS-1）。只顯示有權限的項目。 */
export function SettingsNav({ me }: { me: Me }) {
  const path = usePath();
  const has = (p: string) => me.permissions.includes(p);
  const items = [
    ...(has("system.roles.manage") || has("system.members.manage") ? [{ href: "/settings/members", label: t("settings.membersRoles") }] : []),
    ...(has("system.integrations.manage") ? [{ href: "/settings/integrations", label: t("settings.integrations") }] : []),
    { href: "/settings/account", label: t("settings.account") },
  ];
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-h1 font-medium">{path === "/settings/account" ? t("settings.account") : t("nav.settings")}</h1>
      <nav className="flex gap-1 no-scrollbar overflow-x-auto border-b border-border">
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            aria-current={path === i.href ? "page" : undefined}
            className={`-mb-px inline-flex h-10 shrink-0 items-center border-b-2 px-3 text-base focus-visible:shadow-focus focus-visible:outline-none ${
              path === i.href ? "border-primary font-medium text-primary" : "border-transparent text-secondary hover:text-primary"
            }`}
          >
            {i.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
