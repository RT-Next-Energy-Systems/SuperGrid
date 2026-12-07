// 核取方塊：RTnexen UI Kit 的 Checkbox（原生 <input type="checkbox">，ADR 0055）。
// 這裡只保留 shadcn／Radix 版的 API（checked 可為 "indeterminate"、onCheckedChange），讓既有的 18 個使用處不必改。
import * as React from "react"
import { Checkbox as KitCheckbox } from "@kit/UI"

type Props = Omit<React.ComponentProps<"input">, "type" | "checked" | "defaultChecked" | "onChange"> & {
  checked?: boolean | "indeterminate"
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
}

function Checkbox({ checked, onCheckedChange, ...props }: Props) {
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = checked === "indeterminate"
  }, [checked])
  return (
    <KitCheckbox
      ref={ref}
      data-slot="checkbox"
      {...(checked === undefined ? {} : { checked: checked === true })}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
      {...props}
    />
  )
}

export { Checkbox }
