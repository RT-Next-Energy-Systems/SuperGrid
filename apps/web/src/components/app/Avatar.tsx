import { useState } from "react";
import { t } from "../../i18n";

/** design.md 第 7 節：22px 圓形；無圖片時顯示名稱首字。 */
export function Avatar({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false);
  const alt = t("account.avatarAlt", { name });

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="size-[22px] rounded-full object-cover"
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={alt}
      className="inline-flex size-[22px] items-center justify-center rounded-full bg-accent-soft text-caption text-accent-ink"
    >
      {name.trim().charAt(0)}
    </span>
  );
}
