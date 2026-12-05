// 日曆頁的資料模型與日期運算（CAL-5，ADR 0048）。
// 月格、時間軸的排版演算法改寫自 lramos33/big-calendar（MIT，Copyright (c) 2025 Leonardo Ramos，
// https://github.com/lramos33/big-calendar：src/calendar/helpers.ts 的 getCalendarCells、calculateMonthEventPositions、
// groupEvents、getEventBlockStyle）。改寫：週一為一週開始、不限三列（溢出改「還有 N 項」）、全天事件以日期字串比較（不受時區影響）、
// 顏色改用 SuperGrid 的分類（personal／team／project／task／google）。資料模型與 API 是 SuperGrid 自己定義的。
import { getPrefs } from "../../lib/prefs";
import { addDays, addMonths, addWeeks, differenceInCalendarDays, endOfMonth, endOfWeek, format, isSameDay, parseISO, startOfDay, startOfMonth, startOfWeek, subDays, subMonths, subWeeks } from "date-fns";

export const LAYERS = ["personal", "team", "project", "task", "google"] as const;
export type Layer = (typeof LAYERS)[number];
export const VIEWS = ["month", "week", "day", "agenda"] as const;
export type View = (typeof VIEWS)[number];

export interface FeedItem {
  key: string;
  layer: Layer;
  eventId: string | null;
  scope: "personal" | "team" | "project" | null;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  projectId: string | null;
  projectName: string | null;
  departmentId: string | null;
  workItemId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  pushToGoogle: boolean;
  done: boolean;
  href: string | null;
  editable: boolean;
}

export type GoogleStatus = "off" | "unlinked" | "ok" | "auth_error" | "error";

/** 分類 → 色票（index.css 的 .cal-* 沿用 .opt-*，淺色與深色都過 AA，contrast-guard 檢查）。 */
export const LAYER_COLOR: Record<Layer, string> = {
  personal: "blue",
  team: "purple",
  project: "green",
  task: "orange",
  google: "gray",
};

// 每週起點讀偏好設定（getter：date-fns 每次呼叫時才讀）。
export const WEEK = {
  get weekStartsOn(): 0 | 1 {
    return getPrefs().weekStart;
  },
};

/** YYYY-MM-DD（本地）。 */
export const ymd = (d: Date) => format(d, "yyyy-MM-dd");

export function parseDay(s: string | null): Date {
  if (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = parseISO(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return startOfDay(new Date());
}

/** 全天事件的日期是伺服器存的 YYYY-MM-DD（UTC 00:00），直接取字串；有時間的事件換成本地時間。 */
export function itemStart(i: FeedItem): Date {
  return i.allDay ? parseISO(i.start.slice(0, 10)) : new Date(i.start);
}
export function itemEnd(i: FeedItem): Date {
  return i.allDay ? parseISO(i.end.slice(0, 10)) : new Date(i.end);
}
/** 這個項目在日曆上佔到哪一天（有時間、結束在午夜的事件不算佔到隔天）。 */
export function itemLastDay(i: FeedItem): Date {
  const end = itemEnd(i);
  if (i.allDay) return end;
  const s = itemStart(i);
  return end > s && end.getHours() === 0 && end.getMinutes() === 0 ? subDays(startOfDay(end), 1) : startOfDay(end);
}
export const isMultiDay = (i: FeedItem) => i.allDay || differenceInCalendarDays(itemLastDay(i), itemStart(i)) > 0;
export const coversDay = (i: FeedItem, day: Date) => startOfDay(itemStart(i)) <= day && itemLastDay(i) >= day;

/** 目前檢視的期間（查詢 feed 用）。 */
export function viewRange(view: View, date: Date): { from: Date; to: Date } {
  switch (view) {
    case "month":
      return { from: startOfWeek(startOfMonth(date), WEEK), to: addDays(endOfWeek(endOfMonth(date), WEEK), 1) };
    case "week":
      return { from: startOfWeek(date, WEEK), to: addDays(endOfWeek(date, WEEK), 1) };
    case "day":
      return { from: startOfDay(date), to: addDays(startOfDay(date), 1) };
    case "agenda":
      return { from: startOfMonth(date), to: addDays(endOfMonth(date), 1) };
  }
}

export function stepDate(view: View, date: Date, dir: 1 | -1): Date {
  if (view === "month" || view === "agenda") return dir > 0 ? addMonths(date, 1) : subMonths(date, 1);
  if (view === "week") return dir > 0 ? addWeeks(date, 1) : subWeeks(date, 1);
  return addDays(date, dir);
}

/** 頂列的期間文字；short 用於手機（日期導覽列很窄）。 */
export function rangeLabel(view: View, date: Date, short = false): string {
  if (short) {
    if (view === "month" || view === "agenda") return format(date, "yyyy/M");
    if (view === "day") return `${format(date, "M/d")}（${weekdayShort(date)}）`;
    return `${format(startOfWeek(date, WEEK), "M/d")}–${format(endOfWeek(date, WEEK), "M/d")}`;
  }
  if (view === "month" || view === "agenda") return format(date, "yyyy 年 M 月");
  if (view === "day") return `${format(date, "yyyy 年 M 月 d 日")}（${weekdayShort(date)}）`;
  const s = startOfWeek(date, WEEK);
  const e = endOfWeek(date, WEEK);
  return s.getMonth() === e.getMonth() ? `${format(s, "yyyy 年 M 月 d")}–${format(e, "d 日")}` : `${format(s, "yyyy 年 M 月 d 日")}–${format(e, "M 月 d 日")}`;
}

// 中文星期縮寫；只用到這一項，所以不載入 date-fns 的整份語系。
const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
export const weekdayShort = (d: Date) => WEEKDAY[d.getDay()]!;
export const weekdayHeaders = () => (getPrefs().weekStart === 0 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0]).map((n) => WEEKDAY[n]!);

/** 月格：從週一開始，補滿前後月的日子成整週（big-calendar 的 getCalendarCells，改為週一開頭）。 */
export function monthCells(date: Date): { date: Date; current: boolean }[] {
  const from = startOfWeek(startOfMonth(date), WEEK);
  const to = endOfWeek(endOfMonth(date), WEEK);
  const n = differenceInCalendarDays(to, from) + 1;
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(from, i);
    return { date: d, current: d.getMonth() === date.getMonth() };
  });
}

/**
 * 每一週內，多天事件與單日事件分配列（big-calendar 的 calculateMonthEventPositions，改為以週為單位、不限列數）：
 * 先排較長的多天事件，再排單日事件；同一個事件在這一週的每一天都佔同一列，跨日橫條才連得起來。
 */
export function weekSlots(week: Date[], items: FeedItem[]): Map<string, number> {
  const first = week[0]!;
  const last = week[week.length - 1]!;
  const inWeek = items.filter((i) => startOfDay(itemStart(i)) <= last && itemLastDay(i) >= first);
  const sorted = [...inWeek].sort((a, b) => {
    const am = isMultiDay(a) ? 1 : 0;
    const bm = isMultiDay(b) ? 1 : 0;
    if (am !== bm) return bm - am;
    const ad = differenceInCalendarDays(itemLastDay(a), itemStart(a));
    const bd = differenceInCalendarDays(itemLastDay(b), itemStart(b));
    return bd - ad || itemStart(a).getTime() - itemStart(b).getTime();
  });
  const used: boolean[][] = week.map(() => []);
  const slots = new Map<string, number>();
  for (const it of sorted) {
    const days = week.map((d, idx) => (coversDay(it, d) ? idx : -1)).filter((x) => x >= 0);
    let row = 0;
    while (days.some((d) => used[d]![row])) row++;
    for (const d of days) used[d]![row] = true;
    slots.set(it.key, row);
  }
  return slots;
}

/** 有時間的事件依重疊分欄（big-calendar 的 groupEvents）：同一欄內的事件互不重疊。 */
export function columns(dayItems: FeedItem[]): FeedItem[][] {
  const sorted = [...dayItems].sort((a, b) => itemStart(a).getTime() - itemStart(b).getTime());
  const groups: FeedItem[][] = [];
  for (const it of sorted) {
    const start = itemStart(it);
    const col = groups.find((g) => itemEnd(g[g.length - 1]!) <= start);
    if (col) col.push(it);
    else groups.push([it]);
  }
  return groups;
}

/**
 * 依「重疊群」分欄：彼此有時間重疊（直接或間接）的事件組成一群，群內再用 columns 分欄；
 * 不重疊的事件維持整欄寬（big-calendar 是整天共用欄數，一組重疊會讓整天的事件都變窄）。
 */
export function layoutDay(dayItems: FeedItem[]): Map<string, { col: number; cols: number }> {
  const sorted = [...dayItems].sort((a, b) => itemStart(a).getTime() - itemStart(b).getTime());
  const out = new Map<string, { col: number; cols: number }>();
  let cluster: FeedItem[] = [];
  let clusterEnd = 0;
  const flush = () => {
    const cols = columns(cluster);
    cols.forEach((g, col) => g.forEach((i) => out.set(i.key, { col, cols: cols.length })));
    cluster = [];
  };
  for (const it of sorted) {
    if (cluster.length && itemStart(it).getTime() >= clusterEnd) flush();
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, itemEnd(it).getTime());
  }
  if (cluster.length) flush();
  return out;
}

/** 時間軸上的位置（big-calendar 的 getEventBlockStyle）：以本地牆鐘分鐘換算 top／height 的百分比，避免 DST 轉換日偏移 ±1 小時。 */
export function blockStyle(it: FeedItem, day: Date, col: number, cols: number) {
  const dayStart = startOfDay(day);
  const dayEnd = addDays(dayStart, 1);
  const s = itemStart(it) < dayStart ? dayStart : itemStart(it);
  const e = itemEnd(it) > dayEnd ? dayEnd : itemEnd(it);
  const startMin = s <= dayStart ? 0 : s.getHours() * 60 + s.getMinutes();
  const endMin = e >= dayEnd ? 1440 : e.getHours() * 60 + e.getMinutes();
  const top = (startMin / 1440) * 100;
  // 太短的事件至少顯示 20 分鐘高，標題才看得到。
  const height = Math.max(((endMin - startMin) / 1440) * 100, (20 / 1440) * 100);
  const width = 100 / cols;
  return { top: `${top}%`, height: `${height}%`, left: `${col * width}%`, width: `${width}%` };
}

export const timeLabel = (d: Date) => format(d, "HH:mm");

export function itemTimeText(i: FeedItem): string {
  if (i.allDay) {
    const s = itemStart(i);
    const e = itemEnd(i);
    return isSameDay(s, e) ? format(s, "M/d") : `${format(s, "M/d")}–${format(e, "M/d")}`;
  }
  const s = itemStart(i);
  const e = itemEnd(i);
  return isSameDay(s, e) ? `${timeLabel(s)}–${timeLabel(e)}` : `${format(s, "M/d HH:mm")}–${format(e, "M/d HH:mm")}`;
}
