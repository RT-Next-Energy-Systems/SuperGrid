// 表單內的單選（design.md 7.2、ADR 0035）：全站唯一的下拉選單元件，包原生 <select>，
// 保留手機的原生選單、鍵盤與螢幕閱讀器行為。一種外觀、兩種尺寸：預設 36px，緊湊（size="sm"）32px；
// 觸控裝置的高度由 index.css 與 pointer-coarse 加到 ≥40px。不要在頁面另寫 <select>（ui-guard.test.ts 會檢查）。
import type { SelectHTMLAttributes } from "react";

const base =
  "rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60";
const sizes = { md: "h-9 pointer-coarse:h-10", sm: "h-8 pointer-coarse:h-10" } as const;

export function Select({
  size = "md",
  bare = false,
  className = "",
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  size?: keyof typeof sizes;
  /** 外觀由外層 CSS 決定（只有編輯器程式碼區塊的工具列用，那裡是 ProseMirror 節點視圖內的控制項）。 */
  bare?: boolean;
}) {
  return <select {...rest} className={bare ? className : `${base} ${sizes[size]} ${className}`} />;
}
