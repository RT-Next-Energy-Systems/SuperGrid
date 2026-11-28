// 日期的共用運算：伺服器以 UTC 執行，「今天」一律依設定的時區（APP_TIMEZONE）計算。

/** 指定時區的日期（YYYY-MM-DD）；offsetDays 往前後平移（以日曆日計算，避免 DST 跨日時差一天）。 */
export function localDate(now: Date, timeZone: string, offsetDays = 0) {
  const base = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (offsetDays === 0) return base;
  const [y, m, d] = base.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + offsetDays)).toISOString().slice(0, 10);
}
