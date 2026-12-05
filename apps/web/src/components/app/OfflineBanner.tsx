import { t } from "../../i18n";
import { useOnline } from "../../lib/online";
import { G } from "./glyphs";

/** 離線橫幅：只在離線時出現，貼在內容區頂端，不遮住操作；恢復連線後即消失（docs/design-system/design.md 第 9 節）。 */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" aria-live="polite" className="flex shrink-0 items-center gap-2 border-b border-border bg-warn-soft px-4 py-2 text-sm text-warn print:hidden">
      <G.offline size={16} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">{t("state.offline")}</span>
    </div>
  );
}
