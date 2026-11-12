// design.md 第 5、7 節的控制項樣式。元件只引用語意 token。
const base =
  "inline-flex h-8 items-center justify-center rounded-control px-3 text-base transition-colors duration-120 ease-out focus-visible:shadow-focus focus-visible:outline-none";

export const button = {
  primary: `${base} bg-accent font-medium text-on-accent hover:bg-accent-hover`,
  secondary: `${base} border border-border bg-surface text-primary hover:border-border-strong`,
  ghost: `${base} text-secondary hover:bg-subtle`,
  danger: `${base} border border-border bg-surface text-danger hover:bg-danger-soft`,
};

export const select =
  "h-8 rounded-control border border-border bg-surface px-2 text-base text-primary focus-visible:shadow-focus focus-visible:outline-none";

export const textarea =
  "min-h-24 w-full rounded-control border border-border bg-surface px-2 py-1.5 text-base text-primary focus-visible:shadow-focus focus-visible:outline-none";

export const input =
  "h-8 w-full rounded-control border border-border bg-surface px-2 text-base text-primary focus-visible:shadow-focus focus-visible:outline-none";

export const errorText = "text-small text-danger";
