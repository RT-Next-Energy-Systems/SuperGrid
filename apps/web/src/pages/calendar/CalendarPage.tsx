// 日曆頁（CAL-5 至 CAL-9，ADR 0048）：個人、團隊、專案、任務與本人的 Google 日曆合在一起看，依分類上色與篩選。
// 檢視、日期、分類放在網址（ux-guidelines：篩選放網址）；裝置各自優化（mobile-tablet.md）：
// - 手機：月格只顯示圓點，點日期在下方列出當天；檢視只有月、日、議程（週在手機太擠）。
// - 平板直式：月格顯示標籤，下方列出選取日；平板橫式：月格右側常駐當天清單（regular 寬度的雙欄）。
// - 電腦：月格的標籤可直接點開，點空白處新增；週、日的時間軸點空白處新增。
// - 觸控裝置在內容區左右滑動切換上一段／下一段（只是捷徑，頂列有按鈕；避開螢幕左右邊緣的系統手勢）。
import { Landmark } from "@kit/UI";
import { Checkbox } from "@/components/ui/checkbox";
import { isSameDay, startOfDay } from "date-fns";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { ExpandChevron, Reveal } from "../../components/app/Reveal";
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { PageBarFilters } from "../../components/app/PageBarFilters";
import { Segmented } from "../../components/app/Segmented";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { type Me, linkGoogleCalendar } from "../../lib/auth-client";
import { useDevice } from "../../lib/device";
import { navigate, useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { type DrawerState, draftAt, EventDrawer } from "./EventDrawer";
import { coversDay, type FeedItem, type GoogleStatus, LAYERS, type Layer, parseDay, rangeLabel, stepDate, type View, VIEWS, viewRange, ymd } from "./model";
import { AgendaView, DayList, MiniCalendar, MonthView, TimeGrid, weekDays } from "./Views";

const VIEW_KEY = "sg:calendar-view";
const HINT_KEY = "sg:calendar-google-hint";
const SWIPE_MIN = 60;
const EDGE = 24;

function readStored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 無痕模式：這次有效 */
  }
}

// 左欄的可摺疊區塊（#47）：標題列整列是按鈕，展開狀態記在這台裝置。
function RailSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const key = `sg:calendar-rail:${id}`;
  const [open, setOpen] = useState(() => readStored(key) !== "0");
  const panel = `cal-rail-${id}`;
  return (
    <section className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => {
          store(key, open ? "0" : "1");
          setOpen(!open);
        }}
        className="flex min-h-9 w-full items-center gap-1.5 rounded-md px-1 text-left text-xs font-medium text-muted-foreground hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
      >
        <ExpandChevron open={open} size={14} />
        {title}
      </button>
      <Reveal id={panel} open={open}>
        <div className="flex flex-col gap-3 pt-1 pb-2">{children}</div>
      </Reveal>
    </section>
  );
}

export function CalendarPage({ me }: { me: Me }) {
  const search = useSearch();
  const { isPhone, isTabletLandscape, touch } = useDevice();
  const allowed: View[] = isPhone ? ["month", "day", "agenda"] : [...VIEWS];
  const rawView = (search.get("view") ?? readStored(VIEW_KEY) ?? "month") as View;
  const view: View = allowed.includes(rawView) ? rawView : "month";
  const date = parseDay(search.get("date"));
  const layersParam = search.get("layers");
  const layers = new Set<Layer>(layersParam === null ? LAYERS : (layersParam.split(",").filter((l) => (LAYERS as readonly string[]).includes(l)) as Layer[]));
  const tasksAll = search.get("tasks") === "all";
  const openId = search.get("event");

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    navigate(`/calendar${qs ? `?${qs}` : ""}`, { replace: true });
  };
  const setView = (v: View) => {
    store(VIEW_KEY, v);
    setParams({ view: v });
  };
  const setDate = (d: Date) => setParams({ date: ymd(d) });
  const toggleLayer = (l: Layer) => {
    const next = new Set(layers);
    if (next.has(l)) next.delete(l);
    else next.add(l);
    setParams({ layers: next.size === LAYERS.length ? null : [...next].join(",") });
  };

  const { from, to } = viewRange(view, date);
  const feedPath =
    layers.size === 0
      ? null
      : `/calendar/feed?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), layers: [...layers].join(","), tasks: tasksAll ? "all" : "mine" })}`;
  const { state, reload } = useApi<{ items: FeedItem[]; google: GoogleStatus }>(feedPath);
  // 換期間時保留上一份資料（不閃骨架）；第一次載入超過 400ms 才顯示骨架（Skeleton 自己延遲）。
  const last = useRef<{ items: FeedItem[]; google: GoogleStatus } | null>(null);
  if (state.status === "ready") last.current = state.data;
  const data = state.status === "ready" ? state.data : last.current;
  const items = layers.size === 0 ? [] : (data?.items ?? []);

  const projects = useApi<{ projects: { id: string; name: string }[] }>("/projects");
  const departments = useApi<{ departments: { id: string; name: string }[] }>("/kb/departments");
  const googleLinkedState = useApi<{ linked: boolean; hasGoogle: boolean }>("/me/calendar");
  const googleLinked = googleLinkedState.state.status === "ready" && googleLinkedState.state.data.linked;

  const [drawer, setDrawer] = useState<DrawerState>(null);
  // 從 Google 日曆或通知帶 ?event= 進來：讀那個事件並開啟。
  useEffect(() => {
    if (!openId) return;
    let alive = true;
    void api<FeedItem>("GET", `/calendar/events/${openId}`).then((res) => {
      if (alive && res.ok) setDrawer({ mode: "view", item: res.data });
    });
    return () => {
      alive = false;
    };
  }, [openId]);
  const closeDrawer = () => {
    setDrawer(null);
    if (openId) setParams({ event: null });
  };

  const linkGoogle = () => void linkGoogleCalendar(me.email, `/calendar${window.location.search}`);
  const [hintHidden, setHintHidden] = useState(() => readStored(HINT_KEY) === "1");
  const google = data?.google;
  const showGoogleNote = layers.has("google") && (google === "auth_error" || google === "error" || (google === "unlinked" && !hintHidden && googleLinkedState.state.status === "ready" && googleLinkedState.state.data.hasGoogle));

  const create = (at: Date, allDay: boolean) => setDrawer({ mode: "new", draft: draftAt(at, allDay) });
  const createOnDay = (d: Date) => {
    const at = new Date(d);
    const now = new Date();
    at.setHours(isSameDay(d, now) ? Math.min(now.getHours() + 1, 23) : 9, 0, 0, 0);
    create(at, false);
  };
  const open = (i: FeedItem) => setDrawer({ mode: "view", item: i });

  // 觸控的左右滑動：只在內容區、不從螢幕左右邊緣起手（那是系統的返回手勢）。
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const swipeHandlers = touch
    ? {
        onPointerDown: (e: PointerEvent) => {
          if (e.pointerType === "mouse" || e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
          swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        },
        onPointerUp: (e: PointerEvent) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s || s.id !== e.pointerId) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.abs(dx) > SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 2) setDate(stepDate(view, date, dx < 0 ? 1 : -1));
        },
        onPointerCancel: () => {
          swipe.current = null;
        },
      }
    : {};

  const layerCount = LAYERS.length - layers.size + (tasksAll ? 1 : 0);
  const days = useMemo(() => (view === "week" ? weekDays(date) : [startOfDay(date)]), [view, date]);
  const selectedDay = startOfDay(date);
  const desktopRail = !touch;
  const belowPanel = touch && view === "month" && !isTabletLandscape;
  const sidePanel = view === "month" && (isTabletLandscape || !touch);

  // 電腦版快速鍵：T 今天、M/W/D/A 切檢視、C 新增、←/→ 上下段（輸入中或對話框開啟時不攔截）。
  useEffect(() => {
    if (touch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === "t") setDate(startOfDay(new Date()));
      else if (k === "m") setView("month");
      else if (k === "w") setView("week");
      else if (k === "d") setView("day");
      else if (k === "a") setView("agenda");
      else if (k === "c") createOnDay(startOfDay(new Date()));
      else if (e.key === "ArrowLeft") setDate(stepDate(view, date, -1));
      else if (e.key === "ArrowRight") setDate(stepDate(view, date, 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const body = (() => {
    if (layers.size === 0) return <div className="p-4"><EmptyState>{t("cal.allLayersOff")}</EmptyState></div>;
    if (!data) {
      if (state.status === "error") return <div className="p-4"><LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} /></div>;
      return <div className="p-4"><Skeleton rows={6} height="h-16" /></div>;
    }
    if (view === "month")
      return (
        // 月格下方有當天清單時（手機、平板直式）：月格與清單一起捲動，清單永遠捲得到；平板橫式與電腦版清單在右側常駐。
        <div className={`flex min-h-0 flex-1 ${sidePanel ? "flex-row" : "flex-col"} ${belowPanel ? "overflow-y-auto overscroll-contain" : ""}`}>
          <div className={`flex min-w-0 flex-col ${belowPanel ? "shrink-0" : "min-h-0 flex-1"} ${sidePanel ? "border-r border-border" : ""}`}>
            <MonthView date={date} items={items} touch={touch} compact={isPhone} selected={touch || sidePanel ? selectedDay : null} onSelectDay={(d) => (touch || sidePanel ? setDate(d) : setParams({ view: "day", date: ymd(d) }))} onOpen={open} onCreate={createOnDay} />
          </div>
          {(sidePanel || belowPanel) && (
            <div className={sidePanel ? "min-h-0 w-64 shrink-0 overflow-y-auto overscroll-contain 2xl:w-80" : "shrink-0 border-t border-border"}>
              <DayList day={selectedDay} items={items} onOpen={open} onCreate={createOnDay} />
            </div>
          )}
        </div>
      );
    if (view === "agenda") return <AgendaView from={from} to={to} items={items} onOpen={open} />;
    return (
      <TimeGrid
        days={days}
        items={items.filter((i) => days.some((d) => coversDay(i, d)))}
        onOpen={open}
        onCreateAt={(at) => create(at, false)}
        onCreateAllDay={(d) => create(d, true)}
        onSelectDay={(d) => setParams({ view: "day", date: ymd(d) })}
      />
    );
  })();

  const layerControls = (
    <>
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">{t("cal.layers")}</legend>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {LAYERS.map((l) => (
            <label key={l} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={layers.has(l)} onCheckedChange={() => toggleLayer(l)} aria-label={t(`cal.layer.${l}`)} />
              <span aria-hidden className={`cal-${l} size-2.5 rounded-full bg-(--cal-fg)`} />
              {t(`cal.layer.${l}`)}
            </label>
          ))}
        </div>
      </fieldset>
      {layers.has("task") && (
        <Segmented
          label={t("cal.tasks")}
          value={tasksAll ? "all" : "mine"}
          onChange={(v) => setParams({ tasks: v === "all" ? "all" : null })}
          options={[
            { value: "mine", label: t("cal.tasks.mine") },
            { value: "all", label: t("cal.tasks.all") },
          ]}
        />
      )}
      {layers.has("google") && google === "unlinked" && (
        <button type="button" className={`${button.sm.secondary} w-fit`} onClick={linkGoogle}>
          <G.sync size={14} aria-hidden />
          {t("cal.google.link")}
        </button>
      )}
    </>
  );

  return (
    <main className="flex h-full min-h-0 flex-col px-4">
      <PageBar>
        {/* 手機的日期導覽列放不下期間文字：改顯示在標題（底部分頁列與工具箱已表明這是日曆）。 */}
        <PageTitle>
          {isPhone ? (
            <span aria-live="polite">{rangeLabel(view, date, true)}</span>
          ) : (
            <Link href="/calendar" className="block truncate rounded-md transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              {t("cal.title")}
            </Link>
          )}
        </PageTitle>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div className={desktopRail ? "xl:hidden" : undefined}>
            <PageBarFilters label={t("cal.layers")} activeCount={layerCount}>
              {layerControls}
            </PageBarFilters>
          </div>
          <button type="button" aria-label={t("cal.new")} className={`${button.sm.primary} shrink-0`} onClick={() => createOnDay(touch || sidePanel ? selectedDay : startOfDay(new Date()))}>
            <G.add size={16} aria-hidden />
            <span className="phone-sr-only">{t("cal.new")}</span>
          </button>
        </div>
      </PageBar>
      {/* 日期導覽與檢視切換：頂列下方的次要工具列（M12 允許；頂列本身維持單列）。內容區自己捲動，這一列不必黏頂。 */}
      <div role="toolbar" aria-label={t("cal.view")} className="-mx-4 flex min-h-11 items-center gap-1.5 border-b border-border bg-container px-4 py-1 sm:gap-2">
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className={button.sm.ghost} aria-label={t("cal.prev")} title={t("cal.prev")} onClick={() => setDate(stepDate(view, date, -1))}>
            <G.chevronLeft size={16} aria-hidden />
          </button>
          <button type="button" className={button.sm.secondary} onClick={() => setDate(startOfDay(new Date()))}>
            {t("cal.today")}
          </button>
          <button type="button" className={button.sm.ghost} aria-label={t("cal.next")} title={t("cal.next")} onClick={() => setDate(stepDate(view, date, 1))}>
            <G.chevronRight size={16} aria-hidden />
          </button>
        </div>
        {isPhone ? (
          <span className="flex-1" />
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium tabular-nums" aria-live="polite">
            {rangeLabel(view, date)}
          </h2>
        )}
        <Segmented label={t("cal.view")} value={view} onChange={setView} options={allowed.map((v) => ({ value: v, label: t(`cal.view.${v}`) }))} />
      </div>
      {showGoogleNote && (
        <div role="status" className="-mx-4 flex flex-wrap items-center gap-2 border-b border-border bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1">{t(`cal.google.${google as "unlinked" | "auth_error" | "error"}`)}</span>
          {google !== "error" && (
            <button type="button" className={button.sm.secondary} onClick={linkGoogle}>
              {t("cal.google.link")}
            </button>
          )}
          {google === "unlinked" && (
            <button
              type="button"
              className={button.sm.ghost}
              aria-label={t("task.close")}
              onClick={() => {
                store(HINT_KEY, "1");
                setHintHidden(true);
              }}
            >
              <G.close size={14} aria-hidden />
            </button>
          )}
        </div>
      )}
      <div className="-mx-4 flex min-h-0 flex-1 flex-row">
        {desktopRail && (
          <Landmark as="aside" label={t("cal.layers")} className="hidden w-60 shrink-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r border-border p-3 xl:flex">
            <RailSection id="month" title={t("cal.miniMonth")}>
              <MiniCalendar selected={selectedDay} items={items} onSelectDay={setDate} />
            </RailSection>
            <div className="border-t border-border pt-2">
              <RailSection id="layers" title={t("cal.layers")}>
                {layerControls}
              </RailSection>
            </div>
          </Landmark>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col touch-pan-y" {...swipeHandlers}>
          {body}
        </div>
      </div>
      <EventDrawer
        state={drawer}
        onClose={closeDrawer}
        onSaved={() => void reload()}
        projects={projects.state.status === "ready" ? projects.state.data.projects : []}
        departments={departments.state.status === "ready" ? departments.state.data.departments : []}
        googleLinked={googleLinked}
        onLinkGoogle={linkGoogle}
      />
    </main>
  );
}
