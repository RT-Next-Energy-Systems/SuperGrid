import { useState } from "react";
import { t } from "../../i18n";

/** design.md 第 7 節：22px 圓形；無圖片時顯示名稱首字。 */
export function Avatar({ name, src, large = false }: { name: string; src: string | null; /** 手機底部分頁列用的 28px。 */ large?: boolean }) {
  const dim = large ? "size-7" : "size-5.5";
  const [failed, setFailed] = useState(false);
  const alt = t("account.avatarAlt", { name });

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dim} rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={alt}
      className={`inline-flex ${dim} items-center justify-center rounded-full bg-muted text-xs text-foreground`}
    >
      {name.trim().charAt(0)}
    </span>
  );
}
