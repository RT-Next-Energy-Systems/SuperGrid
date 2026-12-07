import { Banner } from "@kit/UI";
import { t } from "../../i18n";
import { useOnline } from "../../lib/online";
import { G } from "./glyphs";

/** 離線橫幅：只在離線時出現，貼在內容區頂端，不遮住操作；恢復連線後即消失（RTnexen UI Kit 的 Banner，ADR 0055）。 */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="shrink-0 px-4 pt-2 print:hidden">
      <Banner tone="warn" icon={<G.offline aria-hidden />} aria-live="polite">
        {t("state.offline")}
      </Banner>
    </div>
  );
}
