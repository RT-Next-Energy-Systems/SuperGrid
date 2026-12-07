// 切換器（ADR 0055）：RTnexen UI Kit 的 Segmented（radiogroup、滑動指示器、方向鍵移動、danger 語意）。
// 同一組內互斥、一定有一個選中（列表篩選、原理圖／PCB 切換）。這裡只保留既有的呼叫方式（options 的 danger 旗標）。
import { Segmented as KitSegmented } from "@kit/UI";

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
  return <KitSegmented value={value} onChange={onChange} label={label} options={options.map((o) => ({ value: o.value, label: o.label, tone: o.danger ? "danger" : "default" }))} />;
}
