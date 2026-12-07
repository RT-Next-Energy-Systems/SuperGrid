// 文字框：樣式來自 RTnexen UI Kit 的 .ui-textarea（docs/design-system/ui-kit/ui.css，ADR 0055）。
import * as React from "react"
import { cn } from "@/lib/utils"

export const textareaClassName = "ui-textarea"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        textareaClassName,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
