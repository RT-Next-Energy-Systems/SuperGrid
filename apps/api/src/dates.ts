// 日期的共用運算：伺服器以 UTC 執行，「今天」一律依設定的時區（APP_TIMEZONE）計算。

/** 指定時區的日期（YYYY-MM-DD）；offsetDays 往前後平移。 */
export function localDate(now: Date, timeZone: string, offsetDays = 0) {
  const shifted = new Date(now.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
}
