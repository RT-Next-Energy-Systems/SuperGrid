// 浮層（ADR 0055）：RTnexen UI Kit 的 Popover。呼叫端傳 anchor 元素，內部包成 kit 要的 anchorRef；
// kit 依錨點定位、空間不夠時翻到上方、避開螢幕鍵盤，並處理點外面關閉、Esc、關閉後焦點回到錨點。
// 手機（isPhone）改成貼底的底部面板（kit 的 BottomSheet，ADR 0044、0047）；平板與電腦維持浮層。
// 呼叫端 API 不變（anchor、open、onClose、width、label、onOpenAutoFocus）。
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { MenuItem as KitMenuItem, MenuSeparator as KitMenuSeparator, Popover as KitPopover } from "@kit/UI";
import { useDevice } from "../../lib/device";

const TABBABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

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
  /** 開啟後的初始焦點：preventDefault() 後自行 focus 浮層裡的元素（例如清單，上下鍵才收得到）。預設聚焦第一個可聚焦的元素。 */
  onOpenAutoFocus?: (e: Event) => void;
}) {
  const { isPhone } = useDevice();
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor]);
  const box = useRef<HTMLDivElement>(null);
  // kit 的 Popover 不做初始聚焦（role="dialog"），這裡補上：先問呼叫端，沒有 preventDefault 才聚焦第一個可聚焦元素。
  const shown = open && Boolean(anchor);
  const autoFocus = useRef(onOpenAutoFocus);
  autoFocus.current = onOpenAutoFocus;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(shown);
  }, [shown]);
  useEffect(() => {
    if (!ready) return;
    const ev = new Event("popover-open", { cancelable: true });
    autoFocus.current?.(ev);
    if (!ev.defaultPrevented) box.current?.querySelector<HTMLElement>(TABBABLE)?.focus();
  }, [ready]);

  if (!shown) return null;

  return (
    <KitPopover
      ref={box}
      open
      onClose={onClose}
      anchorRef={anchorRef}
      role="dialog"
      aria-label={label}
      sheetOnTouch={isPhone}
      sheetTitle={label ?? ""}
      data-popover
      className={`max-h-[min(480px,calc(100dvh-16px))] text-sm ${className}`}
      style={{ /* KIT-GAP: SG-DYNAMIC */ width }}
    >
      {children}
    </KitPopover>
  );
}

/** 浮層裡的一般選單項目（kit 的 MenuItem；浮層是 role="dialog"，所以不掛 menuitem 角色）。 */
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
    <KitMenuItem
      role={undefined}
      disabled={disabled}
      danger={danger}
      onClick={onClick}
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      aria-current={current ? "location" : undefined}
      style={indent ? { paddingLeft: 8 + indent } : undefined}
      icon={icon && <span className="inline-flex size-(--ui-icon-s) shrink-0 items-center justify-center text-muted-foreground">{icon}</span>}
      className={`ctl-row ${active ? "bg-accent!" : ""} ${current ? "font-medium" : ""}`}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </KitMenuItem>
  );
}

export function MenuSeparator() {
  return <KitMenuSeparator />;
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
        className="ui-input"
      />
    </div>
  );
}
