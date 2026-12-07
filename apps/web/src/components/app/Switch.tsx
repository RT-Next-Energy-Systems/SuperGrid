// 開關：用於「啟用／停用」類設定，立即改變狀態（RTnexen UI Kit 的 Switch，原生 checkbox role="switch"，ADR 0055）。
// 觸控裝置的點擊區由 kit 的 .ui-hit-ext 延伸到 44px，不撐大軌道。
import { Switch as KitSwitch } from "@kit/UI";

export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return <KitSwitch checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} disabled={disabled} />;
}

/** 設定列：左邊名稱，右邊控制項；列與列之間以底線分隔。 */
export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3 border-b py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
