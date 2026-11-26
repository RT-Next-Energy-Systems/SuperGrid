// 表單內的單選（design.md 7.2、ADR 0035、ADR 0045）：全站唯一的下拉選單元件，用 shadcn/ui 的 NativeSelect（包原生 <select>），
// 保留手機的原生選單、鍵盤與螢幕閱讀器行為。兩種尺寸：預設 36px，緊湊（size="sm"）32px；觸控裝置 ≥44px（index.css）。
// 不要在頁面另寫 <select>（ui-guard.test.ts 會檢查）。
import type { SelectHTMLAttributes } from "react";
import { NativeSelect } from "@/components/ui/native-select";

export function Select({
  size = "md",
  bare = false,
  className = "",
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  size?: "md" | "sm";
  /** 外觀由外層 CSS 決定（只有編輯器程式碼區塊的工具列用，那裡是 ProseMirror 節點視圖內的控制項）。 */
  bare?: boolean;
}) {
  if (bare) return <select {...rest} className={className} />;
  return <NativeSelect size={size === "sm" ? "sm" : "default"} className={className} {...rest} />;
}
