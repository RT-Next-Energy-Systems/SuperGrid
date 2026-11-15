// 載入、空、錯誤、禁止四種狀態的共用元件（design.md 7.2、ADR 0035）。
// 載入用 Skeleton；空狀態一句原因加可選動作；錯誤是原因與下一步各一句；禁止顯示鎖頭與一句原因，不洩漏內容。
import type { ReactNode } from "react";
import { permissionLabel, t } from "../../i18n";
import { G } from "./glyphs";
import { LoadError, Skeleton } from "./ui";

export { LoadError, Skeleton };

/** 空狀態：一句原因，可選的動作。`compact` 用於浮層、側邊欄等窄處。 */
export function EmptyState({ children, action, compact = false }: { children: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-start gap-2 text-muted-foreground ${compact ? "px-2 py-1.5 text-xs" : "py-3 text-sm"}`}>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** 禁止：沒有權限。給權限鍵會顯示「需要「…」權限」，否則只顯示說明文字。 */
export function Forbidden({ permission, children }: { permission?: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
      <G.lock size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
      <p>{children ?? (permission ? t("error.forbidden", { permission: permissionLabel(permission) }) : t("state.forbidden"))}</p>
    </div>
  );
}
