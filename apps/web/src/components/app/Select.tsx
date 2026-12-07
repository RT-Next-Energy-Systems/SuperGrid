// 表單內的單選（ADR 0035、ADR 0055）：全站唯一的下拉選單元件，內部是 RTnexen UI Kit 的 ListSelect（非原生 <select>）。
// 電腦與平板是貼著觸發鈕的清單浮層，手機改成貼底的底部面板（由 kit 的 sheetOnTouch 處理）。
// 呼叫端 API 不變：children 仍寫 <option>，onChange 收到帶 target.value 的事件，所以頁面不用改。
// 鍵盤、輸入文字跳選、role="combobox"／"listbox" 都由 kit 負責；required 用隱藏的輸入框交給瀏覽器的表單驗證。
// 兩種尺寸：預設 M（kit 的 --ui-control-h），緊湊（size="sm"）S（--ui-control-h-s）；觸控裝置的點擊區由 kit 補到 44px。
import { Children, type ChangeEvent, type ReactElement, type ReactNode, type SelectHTMLAttributes, isValidElement, useState } from "react";
import { ListSelect } from "@kit/UI";
import { cn } from "@/lib/utils";
import { useDevice } from "../../lib/device";

interface Opt {
  value: string;
  label: string;
  disabled: boolean;
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** 把 <option>（可包在 Fragment、陣列、<optgroup> 裡）攤平成選項清單。 */
function collect(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    if (el.type === "option") {
      const label = textOf(el.props.children);
      out.push({ value: String(el.props.value ?? label), label, disabled: Boolean(el.props.disabled) });
    } else if (el.props.children) collect(el.props.children, out);
  });
  return out;
}

export function Select({
  size = "md",
  bare = false,
  className = "",
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  required,
  id,
  name,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  size?: "md" | "sm";
  /** 外觀由外層 CSS 決定（只有編輯器程式碼區塊的工具列用，那裡是 ProseMirror 節點視圖內的控制項，維持原生）。 */
  bare?: boolean;
}) {
  const [inner, setInner] = useState(String(defaultValue ?? ""));
  const { isPhone } = useDevice();

  if (bare)
    return (
      <select {...rest} id={id} name={name} value={value} defaultValue={defaultValue} onChange={onChange} disabled={disabled} required={required} className={className}>
        {children}
      </select>
    );

  const options = collect(children);
  const current = value !== undefined ? String(value) : inner;

  function choose(v: string) {
    if (v === current) return;
    if (value === undefined) setInner(v);
    // 讓 onChange 的寫法與原生 <select> 相同：e.target.value、e.currentTarget.value。
    const target = { value: v, name: name ?? "", id: id ?? "" };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  return (
    <div className={cn("relative w-fit min-w-0", className)} data-slot="select-wrapper">
      <ListSelect
        id={id}
        options={options.map((o) => ({ value: o.value, label: o.label || "—", disabled: o.disabled }))}
        value={current}
        onChange={choose}
        placeholder="—"
        label={rest["aria-label"]}
        aria-invalid={rest["aria-invalid"]}
        disabled={disabled}
        // 只有手機（isPhone）用底部面板，平板與電腦維持浮層（ADR 0050）；kit 的觸控判斷會把平板也算進去，所以把門檻交給 breakpoint。
        sheetOnTouch={isPhone}
        className={size === "sm" ? "min-h-(--ui-control-h-s)!" : undefined}
      />
      {required && <input tabIndex={-1} aria-hidden required value={current} name={name} onChange={() => {}} className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />}
    </div>
  );
}
