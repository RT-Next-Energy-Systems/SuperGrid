// 開關：用於「啟用／停用」類設定，立即改變狀態（Circle 的 switch 樣式；design.md 第 7 節）。
export function Switch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors duration-120 ease-out focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default disabled:opacity-60 ${
        checked ? "bg-primary" : "bg-input"
      }`}
    >
      <span
        aria-hidden
        className={`pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform duration-120 ease-out ${checked ? "translate-x-4" : "translate-x-0.5"}`}
      />
    </button>
  );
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
