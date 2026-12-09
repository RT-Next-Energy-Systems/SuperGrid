// 日曆的四種檢視（CAL-5）：月、週、日、議程。版型參考 lramos33/big-calendar（MIT）的 month-view、week-and-day-view、agenda-view，
// 依 SuperGrid 的裝置規範改寫（mobile-tablet.md）：觸控裝置的月格整格可點（選日期，不靠點小標籤），
// 時間軸的空白處可點來新增；所有手勢都有按鈕可替代。
import { geo } from "@kit/UI";
import { addDays, addMonths, format, isSameDay, isToday, startOfDay, startOfWeek, subMonths } from "date-fns";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";
import {
  blockStyle,
  layoutDay,
  coversDay,
  type FeedItem,
  isMultiDay,
  itemLastDay,
  itemStart,
  itemTimeText,
  monthCells,
  timeLabel,
  WEEK,
  weekdayHeaders,
  weekdayShort,
  weekSlots,
} from "./model";

const focus = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** 一個事件的標籤（月格與全天列）：分類顏色、任務圖示、已完成刪除線。 */
function Chip({ item, onOpen, showTitle = true, interactive }: { item: FeedItem; onOpen: (i: FeedItem) => void; showTitle?: boolean; interactive: boolean }) {
  const cls = `cal-${item.layer} inline-flex h-6 w-full min-w-0 items-center justify-start gap-1 rounded-sm bg-(--cal-bg) px-1.5 text-xs whitespace-nowrap text-(--cal-fg) ${item.done ? "line-through opacity-70" : ""}`;
  const text = (
    <>
      {showTitle && item.layer === "task" && (
        item.done ? <G.ok size={12} aria-hidden className="shrink-0" /> : <G.idle size={12} aria-hidden className="shrink-0" />
      )}
      {!item.allDay && showTitle && <span className="shrink-0 tabular-nums opacity-80">{timeLabel(itemStart(item))}</span>}
      <span className="truncate">{showTitle ? item.title : " "}</span>
    </>
  );
  if (!interactive) return <span className={cls}>{text}</span>;
  return (
    <button
      type="button"
      title={`${item.title}・${itemTimeText(item)}`}
      className={`${cls} ${focus}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(item);
      }}
    >
      {text}
    </button>
  );
}

const dot = (item: FeedItem) => <span key={item.key} aria-hidden className={`cal-${item.layer} size-1.5 rounded-full bg-(--cal-fg)`} />;

export function MonthView({
  date,
  items,
  touch,
  compact,
  selected,
  onSelectDay,
  onOpen,
  onCreate,
}: {
  date: Date;
  items: FeedItem[];
  /** 觸控：整格點擊選日期（不讓 20px 高的標籤當觸控目標，M2）。 */
  touch: boolean;
  /** 手機：格子只顯示圓點。 */
  compact: boolean;
  selected: Date | null;
  onSelectDay: (d: Date) => void;
  onOpen: (i: FeedItem) => void;
  onCreate: (d: Date) => void;
}) {
  const cells = monthCells(date);
  const weeks: Date[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7).map((c) => c.date));
  // 每格最多幾列標籤：手機只有圓點；觸控（平板）2 列，讓下方的當天清單露出來；電腦 3 列。
  const rows = compact ? 0 : touch ? 2 : 3;

  return (
    <div className="flex min-h-0 flex-1 flex-col" role="grid" aria-label={format(date, "yyyy-MM")}>
      <div role="row" className="grid grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">
        {weekdayHeaders().map((w) => (
          <div key={w} role="columnheader" className="py-1.5">
            {w}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 auto-rows-fr">
        {weeks.map((week) => {
          const slots = weekSlots(week, items);
          return (
            <div key={week[0]!.toISOString()} role="row" className="grid grid-cols-7 border-b border-border last:border-b-0">
              {week.map((day) => {
                const inMonth = day.getMonth() === date.getMonth();
                const dayItems = items.filter((i) => coversDay(i, day)).sort((a, b) => (slots.get(a.key) ?? 0) - (slots.get(b.key) ?? 0));
                const shown = dayItems.filter((i) => (slots.get(i.key) ?? 0) < rows);
                const hidden = dayItems.length - shown.length;
                const isSel = selected !== null && isSameDay(day, selected);
                const today = isToday(day);
                const label = `${format(day, "M 月 d 日")}（${weekdayShort(day)}）${dayItems.length ? `，${dayItems.length} 項` : ""}`;
                const numCls = `mx-auto inline-flex size-7 items-center justify-center rounded-full text-xs tabular-nums md:mx-0 ${
                  isSel
                    ? "on-selected bg-selected font-semibold text-selected-foreground"
                    : today
                      ? touch
                        ? "bg-accent font-semibold text-primary ring-1 ring-inset ring-primary"
                        : "bg-primary font-medium text-primary-foreground"
                      : inMonth
                        ? "text-foreground"
                        : "text-muted-foreground"
                }`;
                const dayNumber = touch ? (
                  <span className={numCls}>{day.getDate()}</span>
                ) : (
                  <button
                    type="button"
                    aria-label={`${format(day, "M 月 d 日")} ${t("cal.view.day")}`}
                    className={`${numCls} ${focus} ${!today && !isSel ? "hover:bg-accent" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectDay(day);
                    }}
                  >
                    {day.getDate()}
                  </button>
                );
                const body = (
                  <>
                    {dayNumber}
                    {compact ? (
                      <span className="flex min-h-1.5 items-center justify-center gap-0.5">
                        {dayItems.slice(0, 3).map(dot)}
                        {dayItems.length > 3 && <span aria-hidden className="text-2xs leading-none text-muted-foreground">+</span>}
                      </span>
                    ) : (
                      <span className="flex min-w-0 flex-col gap-0.5">
                        {Array.from({ length: Math.min(rows, Math.max(0, ...shown.map((i) => (slots.get(i.key) ?? 0) + 1))) }, (_, r) => {
                          const it = shown.find((i) => slots.get(i.key) === r);
                          if (!it) return <span key={r} aria-hidden className="h-6" />;
                          // 跨日事件：只在開始那天或每週第一天顯示標題，其餘延續色條。
                          const head = isSameDay(startOfDay(itemStart(it)), day) || day.getDay() === WEEK.weekStartsOn;
                          return <Chip key={it.key} item={it} onOpen={onOpen} showTitle={head || !isMultiDay(it)} interactive={!touch} />;
                        })}
                        {hidden > 0 &&
                          (touch ? (
                            <span className="px-1 text-left text-2xs text-muted-foreground">{t("cal.more", { n: hidden })}</span>
                          ) : (
                            <button
                              type="button"
                              className={`rounded-sm px-1 text-left text-2xs text-muted-foreground hover:bg-accent ${focus}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectDay(day);
                              }}
                            >
                              {t("cal.more", { n: hidden })}
                            </button>
                          ))}
                      </span>
                    )}
                  </>
                );
                const cellCls = `flex min-w-0 flex-col gap-0.5 overflow-hidden border-r border-border p-0.5 last:border-r-0 md:p-1 ${isSel ? "bg-accent/50 ring-1 ring-inset ring-primary/30" : inMonth ? "" : "bg-muted/30"} ${compact ? "min-h-12" : touch ? "min-h-20" : "min-h-24"}`;
                return touch ? (
                  <button key={day.toISOString()} type="button" role="gridcell" aria-selected={isSel} aria-label={label} className={`${cellCls} text-left ${focus} active:bg-accent`} onClick={() => onSelectDay(day)}>
                    {body}
                  </button>
                ) : (
                  // 電腦：單擊選取日期（右側清單同步顯示當天行程），雙擊空白處或點右上角 + 新增事件，點標籤開啟事件。
                  <div
                    key={day.toISOString()}
                    role="gridcell"
                    aria-selected={isSel}
                    aria-label={label}
                    className={`${cellCls} relative cursor-pointer transition-colors hover:bg-accent/30`}
                    onClick={() => onSelectDay(day)}
                    onDoubleClick={() => onCreate(day)}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={`${format(day, "M 月 d 日")} ${t("cal.new")}`}
                      title={t("cal.new")}
                      className="hit-ext absolute top-1 right-1 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreate(day);
                      }}
                    >
                      <G.add size={12} aria-hidden />
                    </button>
                    {body}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const HOUR_PX = 48;

/** 週與日的時間軸（big-calendar 的 week-and-day-view）：上方全天列，下方 24 小時可捲動，現在時間畫一條線。 */
export function TimeGrid({
  days,
  items,
  onOpen,
  onCreateAt,
  onCreateAllDay,
  onSelectDay,
}: {
  days: Date[];
  items: FeedItem[];
  onOpen: (i: FeedItem) => void;
  onCreateAt: (d: Date) => void;
  onCreateAllDay?: (d: Date) => void;
  onSelectDay?: (d: Date) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // 打開時捲到 08:00（或現在時間的前一小時），不是半夜。
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const hour = days.some((d) => isToday(d)) ? Math.max(0, new Date().getHours() - 1) : 8;
    el.scrollTop = hour * HOUR_PX;
    // 只在換期間時捲動
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]?.toISOString(), days.length]);

  const allDay = items.filter((i) => isMultiDay(i));
  const timed = items.filter((i) => !isMultiDay(i));
  const cols = `3rem repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="ui-geo-cols border-b border-border" style={geo({ cols })}>
        <div />
        {days.map((d) => {
          const numCls = `inline-flex size-7 items-center justify-center rounded-full text-sm tabular-nums ${isToday(d) ? "bg-primary font-medium text-primary-foreground" : "text-foreground"}`;
          return (
            <div key={d.toISOString()} className="flex flex-col items-center gap-0.5 py-1.5 text-xs text-muted-foreground">
              <span>{weekdayShort(d)}</span>
              {days.length > 1 && onSelectDay ? (
                <button
                  type="button"
                  aria-label={`${format(d, "M 月 d 日")} ${t("cal.view.day")}`}
                  className={`${numCls} ${focus} ${isToday(d) ? "" : "hover:bg-accent"}`}
                  onClick={() => onSelectDay(d)}
                >
                  {d.getDate()}
                </button>
              ) : (
                <span className={numCls}>{d.getDate()}</span>
              )}
            </div>
          );
        })}
      </div>
      {allDay.length > 0 && (
        <div className="ui-geo-cols max-h-28 overflow-y-auto border-b border-border py-1" style={geo({ cols })}>
          <div className="pr-1 text-right text-2xs text-muted-foreground">{t("cal.allDay")}</div>
          {days.map((d) => (
            <div
              key={d.toISOString()}
              className="flex min-w-0 flex-col gap-0.5 px-0.5"
              onClick={onCreateAllDay ? () => onCreateAllDay(d) : undefined}
            >
              {allDay
                .filter((i) => coversDay(i, d))
                .map((i) => (
                  <Chip key={i.key} item={i} onOpen={onOpen} showTitle={isSameDay(startOfDay(itemStart(i)), d) || isSameDay(d, days[0]!)} interactive />
                ))}
            </div>
          ))}
        </div>
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="relative grid" style={{ /* KIT-GAP: SG-DYNAMIC */ gridTemplateColumns: cols, height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="ui-geo right-1 -translate-y-1/2 text-2xs text-muted-foreground tabular-nums" style={geo({ y: h * HOUR_PX })}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const dayTimed = timed.filter((i) => coversDay(i, d));
            const layout = layoutDay(dayTimed);
            return (
              <div key={d.toISOString()} className="relative border-l border-border">
                {Array.from({ length: 24 }, (_, h) => (
                  // 每小時一格，點空白處在這個時間新增（每格 48px 高，觸控也點得到）。
                  <button
                    key={h}
                    type="button"
                    tabIndex={-1}
                    aria-label={`${format(d, "M/d")} ${String(h).padStart(2, "0")}:00 ${t("cal.new")}`}
                    className="ui-geo right-0 border-t border-border/60 hover:bg-accent/30"
                    style={geo({ x: 0, y: h * HOUR_PX, h: HOUR_PX })}
                    onClick={() => {
                      const at = new Date(d);
                      at.setHours(h, 0, 0, 0);
                      onCreateAt(at);
                    }}
                  />
                ))}
                {dayTimed.map((i) => {
                  const { col, cols } = layout.get(i.key) ?? { col: 0, cols: 1 };
                  return (
                    <button
                      key={i.key}
                      type="button"
                      title={`${i.title}・${itemTimeText(i)}`}
                      onClick={() => onOpen(i)}
                      className={`cal-${i.layer} absolute flex flex-col items-start overflow-hidden rounded-md border border-background bg-(--cal-bg) px-1.5 py-0.5 text-left text-xs leading-tight text-(--cal-fg) ${focus} ${i.done ? "line-through opacity-70" : ""}`}
                      style={blockStyle(i, d, col, cols)}
                    >
                      <span className="flex w-full items-center gap-1 truncate font-medium">
                        {i.layer === "task" && (i.done ? <G.ok size={11} aria-hidden className="shrink-0" /> : <G.idle size={11} aria-hidden className="shrink-0" />)}
                        <span className="truncate">{i.title}</span>
                      </span>
                      <span className="w-full truncate text-2xs opacity-80 tabular-nums">{itemTimeText(i)}</span>
                    </button>
                  );
                })}
                {isToday(d) && (
                  <div aria-hidden className="ui-geo pointer-events-none right-0 z-10 border-t-2 border-danger" style={geo({ x: 0, y: ((now.getHours() * 60 + now.getMinutes()) / 1440) * 24 * HOUR_PX })}>
                    <span className="absolute -top-1.5 -left-1.5 size-3 rounded-full bg-danger" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export const weekDays = (date: Date) => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date, WEEK), i));

/** 一個事件列（議程與手機的當日清單）：整列 ≥ 44px 可點。 */
export function AgendaRow({ item, onOpen }: { item: FeedItem; onOpen: (i: FeedItem) => void }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(item)} className={`flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-accent ${focus}`}>
        <span aria-hidden className={`cal-${item.layer} h-8 w-1 shrink-0 rounded-full bg-(--cal-fg)`} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`flex items-center gap-1.5 text-sm ${item.done ? "text-muted-foreground line-through" : ""}`}>
            {item.layer === "task" && (item.done ? <G.ok size={14} aria-hidden className="shrink-0" /> : <G.idle size={14} aria-hidden className="shrink-0 text-muted-foreground" />)}
            <span className="truncate">{item.title}</span>
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {[item.allDay ? t("cal.allDay") : itemTimeText(item), t(`cal.layer.${item.layer}`), item.projectName, item.location].filter(Boolean).join("・")}
          </span>
        </span>
        {item.done && <span className="shrink-0 text-xs text-muted-foreground">{t("cal.done")}</span>}
      </button>
    </li>
  );
}

/** 議程：依日期分組的清單；跨日事件在每一天都列出（從期間第一天開始），開啟時捲到今天或最近即將到來的日期。 */
export function AgendaView({ from, to, items, onOpen, empty }: { from: Date; to: Date; items: FeedItem[]; onOpen: (i: FeedItem) => void; empty?: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement>(null);
  const days: Date[] = [];
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) days.push(d);
  const groups = days.map((d) => ({ d, list: items.filter((i) => coversDay(i, d)) })).filter((g) => g.list.length > 0);
  const todayStart = startOfDay(new Date());
  const anchorIdx = groups.findIndex((g) => g.d >= todayStart);

  useLayoutEffect(() => {
    const box = scroller.current;
    const target = anchorRef.current;
    if (!box || !target) return;
    box.scrollTop = Math.max(0, target.offsetTop - box.offsetTop);
    // 只在換期間時捲動到今天／最近日期
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.toISOString(), groups.length]);

  if (groups.length === 0) return <div className="p-4">{empty ?? <EmptyState>{t("cal.empty")}</EmptyState>}</div>;
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
      {groups.map(({ d, list }, idx) => (
        <section key={d.toISOString()} ref={idx === anchorIdx ? anchorRef : undefined} className="flex flex-col pt-3" aria-label={format(d, "M 月 d 日")}>
          <h3 className={`sticky top-0 z-10 flex items-baseline gap-2 bg-container px-2 py-1 text-xs font-medium ${isToday(d) ? "text-primary" : "text-muted-foreground"}`}>
            <span className="text-base tabular-nums text-foreground">{format(d, "M/d")}</span>
            <span>{weekdayShort(d)}</span>
            {isToday(d) && <span>{t("cal.today")}</span>}
          </h3>
          <ul className="flex flex-col">
            {list.map((i) => (
              <AgendaRow key={`${i.key}-${d.toISOString()}`} item={i} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 選取日期的清單（手機月格下方、平板橫式月格右側）。 */
export function DayList({ day, items, onOpen, onCreate }: { day: Date; items: FeedItem[]; onOpen: (i: FeedItem) => void; onCreate: (d: Date) => void }) {
  const list = items.filter((i) => coversDay(i, day)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || itemStart(a).getTime() - itemStart(b).getTime());
  return (
    <section className="@container flex min-h-0 flex-col" aria-label={format(day, "M 月 d 日")}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-sm font-medium tabular-nums">
            {format(day, "M 月 d 日")}（{weekdayShort(day)}）
          </h3>
          {isToday(day) && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-2xs font-medium text-primary">{t("cal.today")}</span>}
        </div>
        <button type="button" className={`${button.sm.ghost} shrink-0`} onClick={() => onCreate(day)}>
          <G.add size={14} aria-hidden />
          {/* 右側欄只有 256px（容器 < 20rem）：日期優先顯示完整，按鈕只留圖示（文字給螢幕閱讀器，頂列已有同名按鈕）。 */}
          <span className="@max-xs:sr-only">{t("cal.new")}</span>
        </button>
      </div>
      {list.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-3 py-4">
          <p className="text-sm text-muted-foreground">{t("cal.emptyDay")}</p>
        </div>
      ) : (
        <ul className="flex flex-col px-1 py-1.5">
          {list.map((i) => (
            <AgendaRow key={i.key} item={i} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 桌面左側欄的迷你月曆：快速跳轉日期與月份，並以圓點標示有行程的日子。 */
export function MiniCalendar({
  selected,
  items,
  onSelectDay,
}: {
  selected: Date;
  items: FeedItem[];
  onSelectDay: (d: Date) => void;
}) {
  const [cursor, setCursor] = useState(() => selected);
  const selectedMs = selected.getTime();
  useEffect(() => {
    setCursor(new Date(selectedMs));
  }, [selectedMs]);

  const cells = monthCells(cursor);
  return (
    <section className="flex flex-col gap-1.5" aria-label={format(cursor, "yyyy-MM")}>
      <div className="flex items-center justify-between gap-1 px-0.5">
        <span className="text-xs font-semibold tabular-nums">{format(cursor, "yyyy 年 M 月")}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className={`inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground ${focus}`}
            aria-label={t("cal.miniPrev")}
            onClick={() => setCursor((c) => subMonths(c, 1))}
          >
            <G.chevronLeft size={14} aria-hidden />
          </button>
          <button
            type="button"
            className={`inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground ${focus}`}
            aria-label={t("cal.miniNext")}
            onClick={() => setCursor((c) => addMonths(c, 1))}
          >
            <G.chevronRight size={14} aria-hidden />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-2xs text-muted-foreground">
        {weekdayHeaders().map((w) => (
          <span key={w} className="py-0.5">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {cells.map(({ date: d, current }) => {
          const isSel = isSameDay(d, selected);
          const today = isToday(d);
          const hasItem = items.some((i) => coversDay(i, d));
          return (
            <button
              key={d.toISOString()}
              type="button"
              onClick={() => onSelectDay(d)}
              aria-label={format(d, "yyyy-MM-dd")}
              aria-pressed={isSel}
              className={`relative mx-auto inline-flex size-7 flex-col items-center justify-center rounded-full text-xs tabular-nums transition-colors ${focus} ${
                isSel
                  ? "on-selected bg-selected font-semibold text-selected-foreground"
                  : today
                    ? "bg-accent font-semibold text-primary"
                    : current
                      ? "text-foreground hover:bg-accent"
                      : "text-muted-foreground/60 hover:bg-accent"
              }`}
            >
              <span>{d.getDate()}</span>
              {hasItem && (
                <span
                  aria-hidden
                  className={`absolute bottom-0.5 size-1 rounded-full ${isSel ? "bg-selected-foreground" : "bg-primary"}`}
                />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export { itemLastDay };
