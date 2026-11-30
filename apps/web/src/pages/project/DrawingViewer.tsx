// 圖面檢視（PRJ-12、ADR 0039）：顯示後端畫好的 SVG（KiCad 符號、封裝），可拖曳平移、滾輪或雙指縮放。
// SVG 以 <img> 載入，瀏覽器不執行其中任何內容；縮放改變圖片的實際尺寸（不是 CSS scale），放大後線條仍然清晰。
import { useCallback, useEffect, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { ErrorText, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";

const MIN = 0.2;
const MAX = 40;

interface View {
  scale: number;
  x: number;
  y: number;
}

export function DrawingViewer({ src, alt, download, dark = false, className = "h-[min(70dvh,640px)]" }: { src: string; alt: string; download?: { href: string; label: string } | null; /** 深色底（PCB 慣例） */ dark?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);

  // 換圖時重設
  useEffect(() => {
    setNatural(null);
    setFailed(false);
  }, [src]);

  /** 「符合視窗」：整張圖放進框內並置中。 */
  const fit = useCallback(() => {
    const el = box.current;
    if (!el || !natural) return;
    const pad = 16;
    const s = Math.min((el.clientWidth - pad * 2) / natural.w, (el.clientHeight - pad * 2) / natural.h);
    const scale = Math.min(Math.max(s, MIN), MAX);
    setView({ scale, x: (el.clientWidth - natural.w * scale) / 2, y: (el.clientHeight - natural.h * scale) / 2 });
  }, [natural]);

  useEffect(() => {
    fit();
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  /** 以框內某點為中心縮放。 */
  const zoomAt = (factor: number, px: number, py: number) =>
    setView((v) => {
      const scale = Math.min(Math.max(v.scale * factor, MIN), MAX);
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });

  const zoomCenter = (factor: number) => {
    const el = box.current;
    if (el) zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2);
  };

  // 滾輪縮放要能 preventDefault，React 的 onWheel 是 passive，所以自己掛。
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button,a")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), scale: view.scale };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 2 && pinch.current) {
      if (pinch.current.dist <= 0) return;
      const [a, b] = [...pointers.current.values()];
      const rect = box.current!.getBoundingClientRect();
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const target = Math.min(Math.max((pinch.current.scale * dist) / pinch.current.dist, MIN), MAX);
      const cx = (a!.x + b!.x) / 2 - rect.left;
      const cy = (a!.y + b!.y) / 2 - rect.top;
      setView((v) => {
        if (v.scale <= 0) return v;
        const k = target / v.scale;
        return { scale: target, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
      });
      return;
    }
    if (pointers.current.size === 1) setView((v) => ({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const tool = "ctl-xs hit-ext inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none bg-card/90 dark:hover:bg-foreground/10";

  return (
    <div
      ref={box}
      className={`${className} relative w-full touch-none select-none overflow-hidden rounded-card border border-border ${dark ? "bg-drawing-dark" : "bg-card"} cursor-grab active:cursor-grabbing`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={fit}
    >
      {!natural && !failed && (
        <div className="absolute inset-0 p-3">
          <Skeleton rows={1} height="h-full" />
        </div>
      )}
      {failed ? (
        <div className="p-4">
          <ErrorText error={{ error: "not_found" }} />
        </div>
      ) : (
        <img
          key={src}
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 400, h: e.currentTarget.naturalHeight || 300 })}
          onError={() => setFailed(true)}
          className="absolute top-0 left-0 max-w-none"
          style={natural ? { left: view.x, top: view.y, width: natural.w * view.scale, height: natural.h * view.scale } : { visibility: "hidden" }}
        />
      )}
      <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-card border border-border bg-card/90 p-0.5 shadow-xs">
        <button type="button" className={tool} aria-label={t("drawing.zoomOut")} title={t("drawing.zoomOut")} onClick={() => zoomCenter(1 / 1.4)}>
          <G.zoomOut size={16} strokeWidth={1.5} aria-hidden />
        </button>
        <button type="button" className={tool} aria-label={t("drawing.zoomIn")} title={t("drawing.zoomIn")} onClick={() => zoomCenter(1.4)}>
          <G.zoomIn size={16} strokeWidth={1.5} aria-hidden />
        </button>
        <button type="button" className={tool} aria-label={t("drawing.fit")} title={t("drawing.fit")} onClick={fit}>
          <G.fit size={16} strokeWidth={1.5} aria-hidden />
        </button>
        {download && (
          <a className={tool} href={download.href} download aria-label={download.label} title={download.label}>
            <G.download size={16} strokeWidth={1.5} aria-hidden />
          </a>
        )}
      </div>
    </div>
  );
}
