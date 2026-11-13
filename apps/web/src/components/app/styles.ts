// design.md 第 5、7 節的控制項樣式（尺寸與樣式沿用 Circle 的 button、input；見 THIRD_PARTY_NOTICES.md）。
// 元件只引用語意 token。預設高度 36px，緊湊 32px（sm）。
const ring = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
const base = `inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-sm font-medium transition-colors duration-120 ease-out disabled:opacity-60 ${ring}`;
const sm = "h-8 px-3";

export const button = {
  primary: `${base} bg-primary text-primary-foreground hover:bg-primary/90`,
  secondary: `${base} border bg-background hover:bg-accent hover:text-accent-foreground`,
  ghost: `${base} hover:bg-accent hover:text-accent-foreground`,
  danger: `${base} border bg-background text-danger hover:bg-danger-soft`,
  /** 緊湊尺寸（32px），用於列表頂列的工具列。 */
  sm: {
    primary: `${base} ${sm} bg-primary text-primary-foreground hover:bg-primary/90`,
    secondary: `${base} ${sm} border bg-background hover:bg-accent hover:text-accent-foreground`,
    ghost: `${base} ${sm} hover:bg-accent hover:text-accent-foreground`,
    danger: `${base} ${sm} border bg-background text-danger hover:bg-danger-soft`,
  },
};

const field = `w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground shadow-xs placeholder:text-muted-foreground focus-visible:border-ring disabled:opacity-60 ${ring}`;

export const input = `h-9 ${field}`;
export const select = `h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-xs focus-visible:border-ring disabled:opacity-60 ${ring}`;
export const textarea = `min-h-24 py-2 ${field}`;

export const errorText = "text-xs text-danger";
