// 切換器：同一組內互斥的選項；觸控裝置的按鈕最低 40px（index.css），所以外框同步加高，選中的方塊才不會比外框大（列表篩選、原理圖／PCB 切換）。樣式沿用 Circle 的 tabs（design.md 第 7 節）。
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; /** 選中時用危險色（例如「拒絕」）。 */ danger?: boolean }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-8 w-fit max-w-full items-center rounded-md bg-muted p-0.5 pointer-coarse:h-11">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`h-7 cursor-pointer whitespace-nowrap rounded-[6px] px-3 text-sm pointer-coarse:h-10 pointer-coarse:px-4 transition-colors duration-120 ease-out focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${
            o.value === value ? `bg-background font-medium shadow-xs ${o.danger ? "text-danger" : "text-foreground"}` : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
