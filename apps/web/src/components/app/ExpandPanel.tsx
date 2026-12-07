// 全螢幕專注檢視（KiCad 預覽、3D 模型）：把內容的容器展開成整個視窗，內容本身不會重新建立，
// 只是容器尺寸改變（3D 的 ResizeObserver 重繪；不會重新下載或解析模型）。見 design.md 7.2。
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { G } from "./glyphs";
import { button } from "./styles";

/**
 * children 收到目前是否展開，讓內容決定自己的高度（展開時 `h-full`）。
 * 外層永遠是同一個元素，只換 className，所以展開、收合不會讓內容卸載。
 * 展開時頂端讓出 `var(--titlebar-h)`（桌面 PWA 的視窗按鈕），並支援 Esc 關閉。
 */
export function ExpandPanel({ title, children }: { /** 展開後頂列顯示的名稱（檔案名稱、commit 短 SHA）。 */ title: string; children: (expanded: boolean) => ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="alertdialog"]')) setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  // 展開時焦點移到關閉鈕；收合時還給展開鈕。
  useEffect(() => {
    if (expanded) closeRef.current?.focus();
    else if (wasExpanded.current) openRef.current?.focus();
    wasExpanded.current = expanded;
  }, [expanded]);

  return (
    <div
      // 專注展開只淡入（舊版 motion.md（已由 RTnexen UI Kit 取代，ADR 0055） 第 3 節）：容器換成全螢幕的那一刻開始播，收合時即時回到原位。
      data-motion={expanded ? "focus" : undefined}
      className={
        expanded
          ? "fixed inset-0 z-40 flex h-dvh flex-col bg-background pt-[calc(env(safe-area-inset-top)+var(--titlebar-h))] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
          : "relative"
      }
    >
      {expanded && (
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
          <h2 className="min-w-0 flex-1 truncate font-mono text-sm">{title}</h2>
          <button ref={closeRef} type="button" className={button.ghost} aria-label={t("view.collapse")} title={t("view.collapse")} onClick={() => setExpanded(false)}>
            <G.collapseView size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      )}
      <div className={expanded ? "min-h-0 flex-1 p-2" : undefined}>{children(expanded)}</div>
      {!expanded && (
        <button
          ref={openRef}
          type="button"
          className={`${button.sm.secondary} absolute right-2 top-2 z-10 !px-2`}
          aria-label={t("view.expand")}
          title={t("view.expand")}
          onClick={() => setExpanded(true)}
        >
          <G.expandView size={16} strokeWidth={1.5} aria-hidden />
        </button>
      )}
    </div>
  );
}
