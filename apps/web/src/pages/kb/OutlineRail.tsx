// 知識庫的快速目錄（Notion 的右側大綱軌）：編輯區右側只有純線條，依 H1／H2／H3 呈現長短不同的短線，不顯示文字；
// 高亮目前閱讀到的章節。游標移進（或用鍵盤聚焦）時展開標題浮層，點擊平滑捲動到該標題。
// 手機與平板沒有游標：頁面頂列的「目錄」按鈕（OutlineButton）開同一份清單。
// 標題從編輯器的 DOM 讀（MutationObserver），不依賴編輯器實例，所以協作內容變動時也會跟著更新。
import { useCallback, useEffect, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { t } from "../../i18n";

export interface OutlineItem {
  el: HTMLElement;
  level: 1 | 2 | 3;
  text: string;
}

/** 讀出 root 底下編輯器的 H1–H3，並追蹤目前捲動到哪一個。 */
export function useOutline(root: HTMLElement | null, enabled = true) {
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [active, setActive] = useState(0);
  const itemsRef = useRef<OutlineItem[]>([]);

  const collect = useCallback(() => {
    const el = root;
    if (!el) return;
    const next = [...el.querySelectorAll<HTMLElement>(".prose-kb h1, .prose-kb h2, .prose-kb h3")].map((h) => ({
      el: h,
      level: Number(h.tagName[1]) as 1 | 2 | 3,
      text: (h.textContent ?? "").trim(),
    }));
    setItems((prev) => (prev.length === next.length && prev.every((p, i) => p.el === next[i]!.el && p.text === next[i]!.text && p.level === next[i]!.level) ? prev : next));
  }, [root]);

  useEffect(() => {
    if (!enabled) return;
    const el = root;
    if (!el) return;
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(collect);
    };
    collect();
    const mo = new MutationObserver(schedule);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
    };
  }, [root, enabled, collect]);

  itemsRef.current = items;
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      const list = itemsRef.current;
      const line = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pagebar-h") || "44") + 48;
      let cur = 0;
      list.forEach((it, i) => {
        if (it.el.getBoundingClientRect().top <= line) cur = i;
      });
      setActive(cur);
    };
    update();
    // 捲動的容器不固定（外框內容區或視窗）：用 capture 在 document 一次接住。
    document.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [enabled, items]);

  const goTo = useCallback((i: number) => {
    itemsRef.current[i]?.el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    setActive(i);
  }, []);

  return { items, active, goTo };
}

const LINE_W = { 1: 20, 2: 14, 3: 8 } as const;
const INDENT = { 1: 0, 2: 12, 3: 24 } as const;

function OutlineList({ items, active, onPick }: { items: OutlineItem[]; active: number; onPick: (i: number) => void }) {
  if (items.length === 0) return <p className="px-2 py-1.5 text-sm text-muted-foreground">{t("kb.outline.empty")}</p>;
  return (
    <ul className="flex flex-col">
      {items.map((it, i) => (
        <li key={i}>
          <button
            type="button"
            aria-current={i === active ? "location" : undefined}
            onClick={() => onPick(i)}
            style={{ paddingLeft: 8 + INDENT[it.level] }}
            className={`flex min-h-8 w-full cursor-pointer items-center rounded-md pr-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none pointer-coarse:min-h-10 ${
              i === active ? "font-medium text-foreground" : "text-muted-foreground"
            }`}
          >
            <span className="truncate">{it.text || t("kb.untitled")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 桌面：編輯區右側的純線條目錄軌。放在 `relative` 的內容容器裡。 */
export function OutlineRail({ items, active, goTo }: { items: OutlineItem[]; active: number; goTo: (i: number) => void }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  if (items.length === 0) return null;
  return (
    <div aria-hidden={false} className="pointer-events-none absolute inset-y-0 right-1 z-10 w-7">
      <nav
        aria-label={t("kb.outline")}
        data-testid="outline-rail"
        className="pointer-events-auto sticky top-[calc(var(--pagebar-h,44px)+96px)] w-7"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) hide();
        }}
      >
        <div className="flex max-h-[calc(100dvh-var(--pagebar-h,44px)-160px)] flex-col items-end overflow-hidden">
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              aria-label={it.text || t("kb.untitled")}
              aria-current={i === active ? "location" : undefined}
              onClick={() => goTo(i)}
              className="group/line flex h-3.5 w-7 cursor-pointer items-center justify-end focus-visible:outline-none"
            >
              <span
                style={{ width: LINE_W[it.level] }}
                className={`h-0.5 rounded-full transition-[background-color,width] duration-120 ease-out group-hover/line:bg-foreground group-focus-visible/line:bg-foreground ${i === active ? "bg-foreground" : "bg-muted-foreground/40"}`}
              />
            </button>
          ))}
        </div>
        {open && (
          <div
            className="absolute right-8 top-0 max-h-[60vh] w-60 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            onMouseEnter={show}
            onMouseLeave={hide}
          >
            <OutlineList items={items} active={active} onPick={goTo} />
          </div>
        )}
      </nav>
    </div>
  );
}

/** 手機與平板：頁面頂列的「目錄」按鈕。 */
export function OutlineButton({ items, active, goTo }: { items: OutlineItem[]; active: number; goTo: (i: number) => void }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <>
      <button
        ref={setEl}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("kb.outline")}
        title={t("kb.outline")}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:size-10"
      >
        <G.outline size={16} strokeWidth={1.5} aria-hidden />
      </button>
      {open && (
        <Popover anchor={el} open onClose={() => setOpen(false)} width={256} label={t("kb.outline")}>
          <div className="max-h-[60vh] overflow-y-auto">
            <OutlineList
              items={items}
              active={active}
              onPick={(i) => {
                setOpen(false);
                goTo(i);
              }}
            />
          </div>
        </Popover>
      )}
    </>
  );
}
