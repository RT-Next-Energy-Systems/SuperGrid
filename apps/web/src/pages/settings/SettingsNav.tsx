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
      <h1 className="text-xl font-medium">{path === "/settings/account" ? t("settings.account") : t("nav.settings")}</h1>
      <nav className="flex gap-1 no-scrollbar overflow-x-auto">
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            aria-current={path === i.href ? "page" : undefined}
            className={`inline-flex h-8 shrink-0 items-center rounded-md px-3 text-sm transition-colors duration-120 ease-out focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${
              path === i.href ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
            }`}
          >
            {i.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
