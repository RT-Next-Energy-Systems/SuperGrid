// 按鈕：樣式完全來自 RTnexen UI Kit 的 .ui-btn 類別（docs/design-system/ui-kit/ui.css，ADR 0055），
// 這裡只保留 shadcn 的 variant／size 名稱與 asChild，讓既有的幾百處呼叫不必改。
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva("ui-btn ui-hit-ext", {
  variants: {
    variant: {
      default: "ui-btn--primary",
      destructive: "ui-btn--danger-solid",
      outline: "ui-btn--secondary",
      secondary: "ui-btn--secondary",
      ghost: "ui-btn--ghost",
      danger: "ui-btn--danger",
      link: "ui-btn--ghost",
    },
    size: {
      default: "",
      xs: "ui-btn--s",
      sm: "ui-btn--s",
      lg: "ui-btn--l",
      icon: "ui-btn--icon",
      "icon-xs": "ui-btn--icon ui-btn--s",
      "icon-sm": "ui-btn--icon ui-btn--s",
      "icon-lg": "ui-btn--icon ui-btn--l",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
})

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
