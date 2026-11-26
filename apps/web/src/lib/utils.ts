// shadcn/ui 的 cn()：合併 class 並讓後面的 Tailwind 類別蓋掉前面的（ADR 0045）。
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
