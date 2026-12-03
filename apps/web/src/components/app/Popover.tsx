// 浮層（ADR 0045）：shadcn/ui 的 Popover（Radix）。呼叫端傳 anchor 元素，內部用 PopoverAnchor 的 virtualRef 對位，
// 空間不夠時 Radix 自動翻轉與位移；點外面、Esc、焦點回到錨點、巢狀浮層都由 Radix 處理。
// 手機上改成貼底的底部面板（Sheet，ADR 0044、0047）：保留背後的畫面脈絡；頂端有把手（可向下滑關閉、可點），
// 叫出螢幕鍵盤時停在鍵盤上方（keyboardInset），橫放時左右讓出瀏海的安全區。
// 電腦與平板：頂端讓出視窗控制列（WCO，design.md 6.3），底部讓出螢幕鍵盤（mobile-tablet.md M5）。
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Popover as ShadPopover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useDevice } from "../../lib/device";
import { titlebarHeight } from "../../lib/pwa";
import { keyboardInset, onVisibleAreaChange } from "../../lib/viewport";
import { SheetGrabber, useSheetSwipe } from "./SheetGrabber";

export function Popover({
  anchor,
  open,
  onClose,
  children,
  className = "",
  width,
  label,
  onOpenAutoFocus,
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  width?: number;
  label?: string;
  /** 開啟後的初始焦點：preventDefault() 後自行 focus 浮層裡的元素（例如清單，上下鍵才收得到）。預設 Radix 會聚焦容器。 */
  onOpenAutoFocus?: (e: Event) => void;
}) {
  const { isPhone } = useDevice();
  const sheetSwipe = useSheetSwipe(onClose);
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (!open) return;
    const sync = () => setInset(keyboardInset());
    sync();
    return onVisibleAreaChange(sync);
  }, [open]);

  if (!open || !anchor) return null;

  if (isPhone) {
    return (
      <Sheet open onOpenChange={(next) => !next && onClose()}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          onOpenAutoFocus={onOpenAutoFocus}
          // 關閉後把焦點還給錨點（與桌面分支一致）；不然焦點會掉到 body，鍵盤與螢幕閱讀器的使用者要從頭找。
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            anchor.focus?.();
          }}
          style={{ bottom: inset }}
          data-popover
          {...sheetSwipe}
          className="max-h-[min(70dvh,calc(100dvh-var(--titlebar-h)-env(safe-area-inset-top)-16px))] gap-0 overflow-y-auto rounded-t-xl border-x-0 border-b-0 bg-popover pt-1 pr-[max(8px,env(safe-area-inset-right))] pb-[max(8px,env(safe-area-inset-bottom))] pl-[max(8px,env(safe-area-inset-left))] text-sm text-popover-foreground"
        >
          <SheetTitle className="sr-only">{label ?? ""}</SheetTitle>
          <SheetGrabber onDismiss={onClose} />
          {children}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <ShadPopover open onOpenChange={(next) => !next && onClose()}>
      <PopoverAnchor virtualRef={{ current: anchor }} />
      <PopoverContent
        data-popover
        role="dialog"
        aria-label={label}
        align="start"
        sideOffset={4}
        collisionPadding={{ top: titlebarHeight() + 4, left: 8, right: 8, bottom: inset + 8 }}
        style={{ width }}
        onOpenAutoFocus={onOpenAutoFocus}
        // 點到錨點本身（例如再按一次開關按鈕）交給按鈕自己的 onClick 切換，不要先被當成「點外面」關掉又重開。
        onInteractOutside={(e) => {
          if (anchor.contains(e.target as Node)) e.preventDefault();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          anchor.focus?.();
        }}
        className={cn("max-h-[min(480px,calc(100dvh-16px))] overflow-y-auto p-1 text-sm shadow-lg", className)}
      >
        {children}
      </PopoverContent>
    </ShadPopover>
  );
}

/** 浮層裡的一般選單項目。 */
export function MenuItem({
  icon,
  children,
  onClick,
  danger = false,
  active = false,
  disabled = false,
  trailing,
  indent = 0,
  current = false,
  keepFocus = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
  /** 階層縮排（px），用於目錄這類有層級的清單。 */
  indent?: number;
  /** 目前所在的項目（目錄的目前章節）：標 aria-current 並加粗。 */
  current?: boolean;
  /** 點擊時不搶走焦點（編輯器內的浮動選單，焦點要留在文字上）。 */
  keepFocus?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      aria-current={current ? "location" : undefined}
      style={indent ? { paddingLeft: 8 + indent } : undefined}
      className={`ctl ctl-row flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-120 ease-out hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50 pointer-coarse:h-(--control-h) ${danger ? "text-danger" : ""} ${active ? "bg-accent" : ""} ${current ? "font-medium" : ""}`}
    >
      {icon && <span className="inline-flex size-(--control-icon) shrink-0 items-center justify-center text-muted-foreground">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}

/** 選單最上面的「搜尋動作…」（Notion）：放在 Popover 的第一個子項目，打字時只留下名稱相符的 MenuItem，Enter 執行第一個。 */
export function MenuSearch({ placeholder }: { placeholder: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  // 每次重繪都重新套用（選單內容可能隨狀態改變）。
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const query = q.trim().toLowerCase();
    for (const el of Array.from(box.children) as HTMLElement[]) {
      if (el === ref.current) continue;
      el.hidden = Boolean(query) && !(el.matches("button.ctl-row") && (el.textContent ?? "").toLowerCase().includes(query));
    }
  });
  return (
    <div ref={ref} className="p-1">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const first = Array.from(ref.current?.parentElement?.querySelectorAll<HTMLButtonElement>("button.ctl-row") ?? []).find((b) => !b.hidden && !b.disabled);
          if (first) { e.preventDefault(); first.click(); }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="ctl h-8 w-full rounded-md border border-input bg-transparent px-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
      />
    </div>
  );
}
