// 日期顯示（design.md 第 10 節）：完整日期 2026/11/12；一年內 11/12；七天內的過去時間用「2 天前」。

function parse(value: string | Date) {
  if (value instanceof Date) return value;
  // 純日期視為本地日期，避免時區造成前一天。
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
}

export function formatDate(value: string | Date | null | undefined, now = new Date()) {
  if (!value) return "";
  const d = parse(value);
  const sameYear = d.getFullYear() === now.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return sameYear ? `${mm}/${dd}` : `${d.getFullYear()}/${mm}/${dd}`;
}

export function formatFullDate(value: string | Date | null | undefined) {
  if (!value) return "";
  const d = parse(value);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

export function formatRelative(value: string | Date | null | undefined, now = new Date()) {
  if (!value) return "";
  const d = parse(value);
  const diff = now.getTime() - d.getTime();
  const minutes = Math.floor(diff / 60_000);
  if (diff >= 0 && minutes < 1) return "剛剛";
  if (diff >= 0 && minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (diff >= 0 && hours < 24) return `${hours} 小時前`;
  const days = Math.floor(hours / 24);
  if (diff >= 0 && days < 7) return `${days} 天前`;
  return formatDate(d, now);
}

/** 到期倒數（天）。今天為 0，逾期為負數。 */
export function daysUntil(date: string | null | undefined, now = new Date()) {
  if (!date) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parse(date).getTime() - today.getTime()) / 86_400_000);
}

/** 位元組轉成人看的大小（B、KB、MB、GB、TB；1024 進位）。伺服器狀態頁與釋放記憶體共用。 */
export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
