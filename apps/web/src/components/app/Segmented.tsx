// 切換器（shadcn/ui 的 ToggleGroup，單選，ADR 0045）：同一組內互斥的選項；觸控裝置的按鈕最低 40px（index.css），所以外框同步加高，選中的方塊才不會比外框大（列表篩選、原理圖／PCB 切換）。樣式沿用 Circle 的 tabs（design.md 第 7 節）。
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIndicator } from "./useIndicator";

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
  // 選中項是實心高對比的 selected 色（design.md 3.3）；選中「拒絕」這類危險選項時改用淡紅底加 danger 字（ danger / danger-soft 過 AA）。
  const dangerOn = options.find((o) => o.value === value)?.danger;
  const { ref, indicator } = useIndicator(value, { className: `rounded-sm ${dangerOn ? "bg-danger-soft" : "selected-fade"}` });
  return (
    <ToggleGroup
      ref={ref}
      type="single"
      value={value}
      // 單選的 ToggleGroup 再按一次會變成空字串（取消選取）；切換器一定有一個選中，忽略它。
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className="seg relative inline-flex w-fit max-w-full items-center gap-0 rounded-md bg-muted p-0.5"
    >
      {indicator}
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          data-active={o.value === value}
          className={`seg-item relative cursor-pointer rounded-sm bg-transparent px-3 hover:bg-transparent data-[state=on]:bg-transparent pointer-coarse:px-4 transition-colors duration-(--sg-dur-slide) ease-out ${
            o.value === value ? `font-medium ${o.danger ? "text-danger data-[state=on]:text-danger" : "text-selected-foreground data-[state=on]:text-selected-foreground"}` : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
