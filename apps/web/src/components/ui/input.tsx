// 輸入框：樣式來自 RTnexen UI Kit 的 .ui-input（docs/design-system/ui-kit/ui.css，ADR 0055）。
// kit 的類別不分層，會蓋過 Tailwind 的寬度與高度類別：要改寬度請用 `w-48!`、要降低高度請用 `min-h-8!`（重要旗標）。
import * as React from "react"
import { cn } from "@/lib/utils"

/** 原生 <input> 與 <Input> 共用的樣式（styles.ts 的 `input` 引用它，全站只有這一份）。 */
export const inputClassName = "ui-input"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        inputClassName,
        className
      )}
      {...props}
    />
  )
}

export { Input }
