// RTnexen UI Kit：零外部相依的 React 介面元件庫（ui-kit/README.md）。
// 與 Solar Icons 互補：圖示可由呼叫端傳入 @solar-icons/react 的元件（icon={<CalendarIcon />}），內建基本 SVG 備援。
// 只依賴 React（>= 18）與同資料夾的 ui.css（不分層載入）；不綁定特定路由、狀態管理或 CSS 框架。
import {
  Children,
  cloneElement,
  Component,
  createContext,
  forwardRef,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type DialogHTMLAttributes,
  type ForwardedRef,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
} from "react";
import "./ui.css";

/** SSR 安全：伺服器端自動降級為 useEffect，避免 React useLayoutEffect 警告 */
const useSafeLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface UILabels {
  closeLabel: string;
  cancelLabel: string;
  confirmLabel: string;
  clearSearchLabel: string;
  backLabel: string;
  toastCloseLabel: string;
  retryLabel: string;
  loadErrorMessage: string;
  forbiddenMessage: string;
  selectPlaceholder: string;
  commandPlaceholder: string;
  commandEmptyText: string;
  toolboxLabel: string;
  navLabel: string;
  sidebarLabel: string;
  collapseSidebarLabel: string;
  skipLabel: string;
  offlineLabel: string;
  expandGroupLabel: string;
  collapseGroupLabel: string;
  pinLabel: string;
  unpinLabel: string;
  commandLabel: string;
  unreadLabel: string;
  backHomeLabel: string;
  pageCrashedMessage: string;
  copyFailedMessage: string;
}

export interface UIIcons {
  close?: Icon;
  search?: Icon;
  back?: Icon;
  chevronDown?: Icon;
  check?: Icon;
}

export type UINavigateHandler = (href: string, event: MouseEvent<HTMLAnchorElement>) => void;

export interface UIContextValue {
  locale: string;
  labels: UILabels;
  icons: UIIcons;
  onNavigate?: UINavigateHandler;
}

const DEFAULT_UI_LABELS: UILabels = {
  closeLabel: "關閉",
  cancelLabel: "取消",
  confirmLabel: "確認",
  clearSearchLabel: "清除搜尋",
  backLabel: "返回上一層",
  toastCloseLabel: "關閉通知",
  retryLabel: "重試",
  loadErrorMessage: "載入失敗，請重試。",
  forbiddenMessage: "沒有權限檢視此內容。",
  selectPlaceholder: "請選擇…",
  commandPlaceholder: "輸入指令或搜尋…",
  commandEmptyText: "找不到符合的指令",
  toolboxLabel: "工具箱",
  navLabel: "主要導覽",
  sidebarLabel: "側欄",
  collapseSidebarLabel: "收起側欄",
  skipLabel: "跳到主要內容",
  offlineLabel: "目前離線，部分功能暫時無法使用。",
  expandGroupLabel: "展開",
  collapseGroupLabel: "收合",
  pinLabel: "釘選側欄",
  unpinLabel: "收合側欄",
  commandLabel: "指令面板",
  unreadLabel: "未讀通知",
  backHomeLabel: "回首頁",
  pageCrashedMessage: "這個頁面發生錯誤，請重試。",
  copyFailedMessage: "無法自動複製，請手動複製：",
};

const UIContext = createContext<UIContextValue>({
  locale: "zh-Hant",
  labels: DEFAULT_UI_LABELS,
  icons: {},
});

export interface UIProviderProps {
  locale?: string;
  labels?: Partial<UILabels>;
  icons?: UIIcons;
  /** 接管 <html> 的裝置屬性與顯示模式（預設 true）；已自行寫入 data-ui-device 的專案載入時會自動不接管 */
  manageDevice?: boolean;
  /** 接管主題（.dark class）：套用已存主題並跟隨系統（預設 true）；自行管理主題的專案設 false */
  manageTheme?: boolean;
  /** 偵測 PWA 安裝提示（預設 true），供 usePwaInstall 使用 */
  managePwa?: boolean;
  /** SPA 路由攔截：一般左鍵點擊套件內站內連結時呼叫（自動 e.preventDefault()）；中鍵與 Ctrl/Cmd/Shift/Alt 修飾鍵保留原生開新分頁行為 */
  onNavigate?: UINavigateHandler;
  children: ReactNode;
}

/** 全域介面設定提供者：一次覆寫所有元件的預設文字、內建圖示與語系；並接管裝置屬性、主題與 PWA 安裝偵測，使全新專案開箱即有一致行為。 */
export function UIProvider({ locale = "zh-Hant", labels, icons, manageDevice = true, manageTheme = true, managePwa = true, onNavigate, children }: UIProviderProps) {
  useEffect(() => (manageDevice ? startUiDevice() : undefined), [manageDevice]);
  useEffect(() => (manageTheme ? startUiTheme() : undefined), [manageTheme]);
  useEffect(() => (managePwa ? startUiPwa() : undefined), [managePwa]);
  const value = useMemo<UIContextValue>(
    () => ({
      locale,
      labels: { ...DEFAULT_UI_LABELS, ...labels },
      icons: icons ?? {},
      onNavigate,
    }),
    [locale, labels, icons, onNavigate],
  );
  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

/** 讀取目前 UIProvider 設定（未包 UIProvider 時回傳繁體中文預設值）。 */
export function useUI(): UIContextValue {
  return useContext(UIContext);
}

function handleUiNavigate(ui: UIContextValue, e: MouseEvent<HTMLAnchorElement>, href?: string) {
  if (!ui.onNavigate || !href || href.startsWith("#")) return;
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const target = e.currentTarget.target;
  if ((target && target !== "_self") || e.currentTarget.hasAttribute("download")) return;
  e.preventDefault();
  ui.onNavigate(href, e);
}

/** 圖示插槽：可傳 Solar 圖示元件（例如 <MagnifierIcon />）或任意 SVG；尺寸由 CSS 依元件決定，不必傳 size。 */
export type Icon = ReactNode;

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
  icon?: Icon;
  disabled?: boolean;
  tone?: "default" | "danger";
  /** Tabs 連結分頁用：有 href 時渲染成 <a> */
  href?: string;
  /** Tabs 分組標題用：切換群組時自動在前方插入分隔線與不可點小標 */
  group?: string;
}

const join = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

function mergeRefs<T>(...refs: (Ref<T> | undefined)[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === "function") ref(node);
      else (ref as { current: T | null }).current = node;
    }
  };
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 內建純 SVG 關閉圖示（避免使用文字字元 "×"） */
function CloseSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

/** 內建純 SVG 返回圖示 */
function BackSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

/** 內建純 SVG 搜尋圖示 */
function SearchSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/** 內建純 SVG 下拉箭頭 */
function ChevronDownSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** 內建純 SVG 勾號 */
function CheckSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** 共用背景捲動鎖計數（避免巢狀對話框提前解鎖） */
let bodyLockCount = 0;
let savedBodyOverflow = "";

/** 追蹤目前最上層開啟的原生 modal <dialog> ID，讓 Toaster 掛載於其內以避開 modal inert 限制 */
let modalIdSeq = 0;
let openModalStack: number[] = [];
const modalStackListeners = new Set<() => void>();

function pushOpenModal(id: number) {
  openModalStack = [...openModalStack.filter((x) => x !== id), id];
  modalStackListeners.forEach((l) => l());
}

function popOpenModal(id: number) {
  const next = openModalStack.filter((x) => x !== id);
  if (next.length === openModalStack.length) return;
  openModalStack = next;
  modalStackListeners.forEach((l) => l());
}

function subscribeModalStack(listener: () => void) {
  modalStackListeners.add(listener);
  return () => {
    modalStackListeners.delete(listener);
  };
}

function getTopOpenModalId(): number | null {
  return openModalStack.length > 0 ? (openModalStack[openModalStack.length - 1] ?? null) : null;
}

/** 記錄 <Toaster /> 的設定（maxVisible / closeLabel），供 modal 內接手顯示時共用 */
let toasterConfig = { mounted: false, maxVisible: 3, closeLabel: "關閉通知" };
const toasterConfigListeners = new Set<() => void>();
function updateToasterConfig(next: Partial<typeof toasterConfig>) {
  toasterConfig = { ...toasterConfig, ...next };
  toasterConfigListeners.forEach((l) => l());
}
function subscribeToasterConfig(listener: () => void) {
  toasterConfigListeners.add(listener);
  return () => {
    toasterConfigListeners.delete(listener);
  };
}
function getToasterConfig() {
  return toasterConfig;
}

function lockBodyScroll() {
  if (typeof document === "undefined") return () => {};
  if (bodyLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  bodyLockCount++;
  return () => {
    bodyLockCount = Math.max(0, bodyLockCount - 1);
    if (bodyLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

/** 偵測螢幕鍵盤高度（visualViewport），回傳應預留的底部像素值 */
function useVisualViewportInset(active: boolean) {
  const [kbInset, setKbInset] = useState(0);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      setKbInset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKbInset(inset);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);

  return kbInset;
}

export type UiDevice = "desktop" | "tablet" | "phone";
export type UiTabletLayout = "portrait" | "landscape";

/** 偵測目前裝置類型（desktop / tablet / phone）：優先讀取 data-ui-device，否則依寬度與 pointer 推斷 */
export function useDevice(breakpoint = 640, elRef?: RefObject<HTMLElement | null>): UiDevice {
  const [device, setDevice] = useState<UiDevice>("desktop");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => {
      const explicitEl =
        elRef?.current?.closest?.("[data-ui-device]") ??
        document.documentElement;
      const explicit = explicitEl?.getAttribute?.("data-ui-device");
      if (explicit === "desktop" || explicit === "tablet" || explicit === "phone") {
        setDevice(explicit);
        return;
      }
      const coarse = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
      const narrow = window.innerWidth < breakpoint;
      const forcedTouch = Boolean(
        elRef?.current?.closest?.('[data-ui-touch="true"]') ??
          document.querySelector('[data-ui-touch="true"]'),
      );
      // 觸控為主且短邊 <600 是手機（手機橫放寬度雖大仍是手機）；觸控為主且寬度 ≤1366 是平板，更寬視為桌面
      const phoneTouch = coarse && Math.min(window.innerWidth, window.innerHeight) < 600;
      if (narrow || phoneTouch) setDevice("phone");
      else if (forcedTouch || (coarse && window.innerWidth <= 1366)) setDevice("tablet");
      else setDevice("desktop");
    };
    check();
    window.addEventListener("resize", check);
    const mq = window.matchMedia?.("(pointer: coarse)");
    mq?.addEventListener?.("change", check);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(check)
        : undefined;
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-ui-device", "data-ui-tablet-layout", "data-ui-touch"],
    });
    return () => {
      window.removeEventListener("resize", check);
      mq?.removeEventListener?.("change", check);
      mo?.disconnect();
    };
  }, [breakpoint, elRef]);

  return device;
}

/** 開合動畫生命週期：open=false 時先標記 data-state="closing"，待動畫結束或逾時才卸載 */
function useAnimatedPresence(open: boolean, fallbackMs = 240) {
  const [mounted, setMounted] = useState(open);
  // state 與 mounted 由 open 同步推導，避免多一次 render 才開始動畫（關閉起跑延遲）
  const state: "open" | "closing" = open ? "open" : "closing";

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);
    const timer = window.setTimeout(() => setMounted(false), reduced ? 20 : fallbackMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, fallbackMs]);

  const handleAnimationEnd = useCallback(
    (e: { target: EventTarget | null; currentTarget: EventTarget | null }) => {
      if (e.target === e.currentTarget && state === "closing") {
        setMounted(false);
      }
    },
    [state],
  );

  return { mounted: open || mounted, state, handleAnimationEnd };
}

/** 讀取頂端視窗標題列高度（var(--ui-titlebar-h, 0px)）供 Popover 碰撞避讓 */
function readTitlebarTopInset(): number {
  if (typeof window === "undefined") return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--ui-titlebar-h").trim();
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * 原生 <dialog> 生命週期掛鉤：
 * - showModal() 提供原生頂層呈現、Esc 關閉、焦點移入與焦點圈住
 * - 關閉後還原先前焦點
 * - 鎖定背景捲動
 * - 支援可設定的遮罩點擊關閉（closeOnBackdrop）
 */
function useModalDialog(open: boolean, onClose: () => void, closeOnBackdrop: boolean) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const modalIdRef = useRef<number | null>(null);
  if (modalIdRef.current === null) modalIdRef.current = ++modalIdSeq;
  const modalId = modalIdRef.current;

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!el.open && typeof el.showModal === "function") {
        el.showModal();
      }
      pushOpenModal(modalId);
      const unlock = lockBodyScroll();
      return () => {
        popOpenModal(modalId);
        unlock();
        if (el.open && typeof el.close === "function") {
          el.close();
        }
        const prev = previousFocusRef.current;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      };
    } else if (el.open && typeof el.close === "function") {
      popOpenModal(modalId);
      el.close();
    }
  }, [open, modalId]);

  const handleCancel = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      e.preventDefault();
      onClose();
    },
    [onClose],
  );

  const handleClick = useCallback(
    (e: MouseEvent<HTMLDialogElement>) => {
      if (!closeOnBackdrop) return;
      const el = dialogRef.current;
      if (!el || e.target !== el) return;
      const rect = el.getBoundingClientRect();
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!inside) onClose();
    },
    [closeOnBackdrop, onClose],
  );

  return { dialogRef, modalId, handleCancel, handleClick };
}

/** Tabs／Segmented 滑動選取指示器量測（純 CSS 變數驅動，無額外相依） */
function useSlidingIndicator(
  containerRef: RefObject<HTMLDivElement | null>,
  selector: string,
  activeKey: string,
  itemCount: number,
) {
  const [indStyle, setIndStyle] = useState<CSSProperties | undefined>(undefined);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(selector);
    if (!activeEl) {
      setIndStyle(undefined);
      return;
    }
    setIndStyle({
      "--ui-ind-x": `${activeEl.offsetLeft}px`,
      "--ui-ind-y": `${activeEl.offsetTop}px`,
      "--ui-ind-w": `${activeEl.offsetWidth}px`,
      "--ui-ind-h": `${activeEl.offsetHeight}px`,
    } as CSSProperties);
  }, [containerRef, selector]);

  useSafeLayoutEffect(() => {
    measure();
  }, [measure, activeKey, itemCount]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef, measure]);

  return indStyle;
}

/* ── Button / ToggleButton / Tooltip ──────────────────────────────────────── */

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "danger-solid";
  size?: "s" | "m" | "l";
  icon?: Icon;
  label?: string;
  /** 送出中：顯示轉圈、停用點擊並標示 aria-busy；寬度不變，避免版面跳動 */
  loading?: boolean;
}

/** 按鈕：variant 決定外觀，size 決定尺寸階層（標準 S/M 32、L 40；觸控 S/M 36、L 48）。只有圖示時要給 label 當無障礙名稱。 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "m", icon, label, loading = false, disabled, children, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={rest["aria-label"] ?? (children ? undefined : label)}
      className={join(
        "ui-btn ui-hit-ext",
        loading && "ui-btn--loading",
        `ui-btn--${variant}`,
        size !== "m" && `ui-btn--${size}`,
        !children && "ui-btn--icon",
        className,
      )}
      {...rest}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
});

export interface SpinnerProps extends HTMLAttributes<HTMLSpanElement> {
  size?: "s" | "m" | "l";
  /** 無障礙名稱（讀屏讀出「載入中」） */
  label: string;
}

/** 不確定進度的載入指示（區塊、頁面中央）；已知進度改用 ProgressBar，按鈕內請用 Button loading。 */
export const Spinner = forwardRef<HTMLSpanElement, SpinnerProps>(function Spinner({ size = "m", label, className, ...rest }, ref) {
  return <span ref={ref} role="status" aria-label={label} className={join("ui-spinner", size !== "m" && `ui-spinner--${size}`, className)} {...rest} />;
});

export interface ToggleButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  pressed: boolean;
  onChange: (v: boolean) => void;
  icon?: Icon;
  children: ReactNode;
}

/** 開關鈕（例：「指派給我」）：次要小按鈕，開啟時實心選取。 */
export const ToggleButton = forwardRef<HTMLButtonElement, ToggleButtonProps>(function ToggleButton(
  { pressed, onChange, icon, children, className, onClick, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={pressed}
      className={join("ui-btn ui-btn--secondary ui-btn--s ui-hit-ext", pressed && "ui-selected", className)}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onChange(!pressed);
      }}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export interface TooltipProps extends HTMLAttributes<HTMLSpanElement> {
  content: string;
  shortcut?: string;
  /** 強制顯示狀態（例如預覽或受控場景） */
  open?: boolean;
  children: ReactNode;
}

/** 桌面版懸停與鍵盤焦點提示；觸控裝置自動隱藏。純圖示按鈕應搭配 Tooltip 使用。 */
export const Tooltip = forwardRef<HTMLSpanElement, TooltipProps>(function Tooltip(
  { content, shortcut, open, children, className, onMouseEnter, onMouseLeave, onFocus, onBlur, onKeyDown, ...rest },
  ref,
) {
  const tipId = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const [dismissed, setDismissed] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePosition = useCallback(() => {
    const wrap = wrapRef.current;
    const tip = tipRef.current;
    if (!wrap || !tip) return;
    const wr = wrap.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    const gap = 6;
    const topBound = readTitlebarTopInset() + 8;
    let top = wr.top - tr.height - gap;
    if (top < topBound) {
      top = wr.bottom + gap;
    }
    let left = wr.left + wr.width / 2 - tr.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tr.width - 8));
    setCoords({ top, left });
  }, []);

  const trigger = isValidElement(children)
    ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
        "aria-describedby": join((children.props as { "aria-describedby"?: string })["aria-describedby"], tipId),
      })
    : children;

  return (
    <span
      ref={mergeRefs(ref, wrapRef)}
      className={join("ui-tooltip-wrap", className)}
      data-dismissed={dismissed ? "true" : undefined}
      onMouseEnter={(e) => {
        setDismissed(false);
        updatePosition();
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setDismissed(false);
        onMouseLeave?.(e);
      }}
      onFocus={(e) => {
        setDismissed(false);
        updatePosition();
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setDismissed(false);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setDismissed(true);
        onKeyDown?.(e);
      }}
      {...rest}
    >
      {trigger}
      <span
        ref={tipRef}
        id={tipId}
        role="tooltip"
        data-open={open ? "true" : undefined}
        className={join("ui-tooltip", !open && coords && "ui-tooltip--floating")}
        style={!open && coords ? { top: `${coords.top}px`, left: `${coords.left}px` } : undefined}
      >
        {content}
        {shortcut && (
          <>
            {" "}
            <kbd className="ui-kbd">{shortcut}</kbd>
          </>
        )}
      </span>
    </span>
  );
});

/* ── Form Controls ────────────────────────────────────────────────────────── */

export type InputProps = InputHTMLAttributes<HTMLInputElement>;
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, ...props }, ref) {
  return <input ref={ref} {...props} className={join("ui-input", className)} />;
});

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} {...props} className={join("ui-textarea", className)} />;
});

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ children, className, ...rest }, ref) {
  return (
    <select ref={ref} {...rest} className={join("ui-select", className)}>
      {children}
    </select>
  );
});

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  icon?: Icon;
  clearIcon?: Icon;
  clearLabel?: string;
  compact?: boolean;
}

/** 頂列或頁內搜尋欄：含左側搜尋圖示、清除鈕與選填快捷鍵提示。 */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  {
    value,
    onChange,
    onClear,
    icon,
    clearIcon,
    clearLabel,
    compact = false,
    placeholder = "搜尋…",
    className,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const resolvedClearLabel = clearLabel ?? ui.labels.clearSearchLabel;
  const resolvedClearIcon = clearIcon ?? ui.icons.close;
  const resolvedIcon = icon ?? ui.icons.search;
  return (
    <div className={join("ui-search", compact && "ui-search--compact", className)}>
      {resolvedIcon && (
        <span className="ui-search-icon" aria-hidden="true">
          {resolvedIcon}
        </span>
      )}
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={rest["aria-label"] ?? placeholder}
        className="ui-search-input"
        {...rest}
      />
      {value && (
        <button
          type="button"
          className="ui-search-clear ui-hit-ext"
          aria-label={resolvedClearLabel}
          onClick={() => (onClear ? onClear() : onChange(""))}
        >
          {resolvedClearIcon ?? <CloseSvg />}
        </button>
      )}
    </div>
  );
});

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  id?: string;
  label: string;
  required?: boolean;
  helper?: string;
  error?: string;
  /** 字數計數顯示於右下（例「12 / 200」）；數值由應用層計算 */
  counter?: string;
  children: ReactNode;
}

/** 表單欄位容器：統一處理標籤、必填星號、輔助說明與錯誤訊息。 */
export const Field = forwardRef<HTMLDivElement, FieldProps>(function Field(
  { id, label, required, helper, error, counter, children, className, ...rest },
  ref,
) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const msgId = `${fieldId}-msg`;
  // 單一控制項子元素時自動接線：id、aria-describedby、aria-invalid、aria-required（子元素已自帶者不覆蓋）
  const control =
    isValidElement<Record<string, unknown>>(children) && children.type !== Fragment
      ? cloneElement(children as ReactElement<Record<string, unknown>>, {
          id: (children as ReactElement<Record<string, unknown>>).props.id ?? fieldId,
          "aria-describedby": (children as ReactElement<Record<string, unknown>>).props["aria-describedby"] ?? (error || helper ? msgId : undefined),
          "aria-invalid": (children as ReactElement<Record<string, unknown>>).props["aria-invalid"] ?? (error ? true : undefined),
          "aria-required": (children as ReactElement<Record<string, unknown>>).props["aria-required"] ?? (required ? true : undefined),
        })
      : children;
  return (
    <div ref={ref} className={join("ui-field", className)} {...rest}>
      <label htmlFor={(isValidElement<Record<string, unknown>>(children) && (children.props.id as string | undefined)) || fieldId} className="ui-label">
        {label}
        {required && (
          <span className="ui-required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {control}
      {error ? (
        <p id={msgId} className="ui-error-text" role="alert">
          {error}
        </p>
      ) : helper ? (
        <p id={msgId} className="ui-helper">{helper}</p>
      ) : null}
      {counter ? <p className="ui-helper ui-field-counter" aria-hidden="true">{counter}</p> : null}
    </div>
  );
});

export interface CheckboxProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  /** 部分選取（全選框用）：顯示橫線，點擊時由 checked 決定下一步 */
  indeterminate?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox({ label, indeterminate, className, ...rest }, ref) {
  const innerRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (innerRef.current) innerRef.current.indeterminate = Boolean(indeterminate);
  }, [indeterminate]);
  const input = <input ref={mergeRefs(ref, innerRef)} type="checkbox" aria-checked={indeterminate ? "mixed" : undefined} {...rest} className={join("ui-checkbox ui-hit-ext", className)} />;
  return label ? (
    <label className="ui-check-row">
      {input}
      <span>{label}</span>
    </label>
  ) : (
    input
  );
});

export interface SwitchProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(function Switch({ label, className, ...rest }, ref) {
  const input = <input ref={ref} type="checkbox" role="switch" {...rest} className={join("ui-switch ui-hit-ext", className)} />;
  return label ? (
    <label className="ui-check-row">
      {input}
      <span>{label}</span>
    </label>
  ) : (
    input
  );
});

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  options: RadioOption[];
  value: string | null;
  onChange: (value: string) => void;
  /** 群組名稱（無障礙，必填） */
  label: string;
  /** 表單 name；省略時自動產生 */
  name?: string;
  disabled?: boolean;
  invalid?: boolean;
  orientation?: "vertical" | "horizontal";
}

/** 單選群組：選項 2–5 個且需要一眼看全時使用（>5 個改 ListSelect；2 個互斥且為檢視切換用 Segmented）。原生 radio，方向鍵切換。 */
export const RadioGroup = forwardRef<HTMLDivElement, RadioGroupProps>(function RadioGroup(
  { options, value, onChange, label, name, disabled, invalid, orientation = "vertical", className, ...rest },
  ref,
) {
  const autoName = useId();
  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={join("ui-radiogroup", orientation === "horizontal" && "ui-radiogroup--horizontal", className)}
      {...rest}
    >
      {options.map((o) => (
        <label key={o.value} className="ui-check-row ui-radio-row">
          <input
            type="radio"
            name={name ?? autoName}
            value={o.value}
            checked={value === o.value}
            disabled={disabled || o.disabled}
            onChange={() => onChange(o.value)}
            className="ui-radio ui-hit-ext"
          />
          <span>
            {o.label}
            {o.description ? <span className="ui-helper ui-radio-desc">{o.description}</span> : null}
          </span>
        </label>
      ))}
    </div>
  );
});

export interface SliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** 無障礙名稱（必填） */
  label: string;
  /** 在滑桿右側顯示目前值（含單位格式化） */
  formatValue?: (v: number) => string;
}

/** 單值滑桿（音量、縮放、閾值等「大約即可」的連續數值）；需精確輸入請用 NumberInput。 */
export const Slider = forwardRef<HTMLInputElement, SliderProps>(function Slider(
  { value, onChange, min = 0, max = 100, step = 1, label, formatValue, className, ...rest },
  ref,
) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={join("ui-slider-row", className)}>
      <input
        ref={ref}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="ui-slider ui-hit-ext"
        style={{ "--ui-slider-pct": `${pct}%` } as CSSProperties}
        {...rest}
      />
      {formatValue ? <span className="ui-slider-value" aria-hidden="true">{formatValue(value)}</span> : null}
    </div>
  );
});

export interface NumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "size"> {
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  decrementLabel?: string;
  incrementLabel?: string;
}

/** 數量／數值輸入：可直接鍵入，亦有 −／＋ 步進鈕（↑↓ 鍵同效）；超出範圍時於失焦夾回 min／max。 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  { value, onChange, min, max, step = 1, decrementLabel = "減少", incrementLabel = "增加", disabled, className, onBlur, ...rest },
  ref,
) {
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const bump = (d: number) => onChange(clamp((value ?? 0) + d * step));
  return (
    <div className={join("ui-numberinput", className)}>
      <Button variant="secondary" size="s" label={decrementLabel} disabled={disabled || (min !== undefined && value !== null && value <= min)} onClick={() => bump(-1)} icon={<span aria-hidden="true">−</span>} />
      <input
        ref={ref}
        type="text"
        inputMode={step % 1 === 0 ? "numeric" : "decimal"}
        value={value ?? ""}
        disabled={disabled}
        className="ui-input ui-numberinput-field"
        onChange={(e) => {
          const t = e.target.value.trim();
          if (t === "" || t === "-") return onChange(null);
          const n = Number(t);
          if (!Number.isNaN(n)) onChange(n);
        }}
        onBlur={(e) => {
          if (value !== null) onChange(clamp(value));
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") { e.preventDefault(); bump(1); }
          if (e.key === "ArrowDown") { e.preventDefault(); bump(-1); }
        }}
        {...rest}
      />
      <Button variant="secondary" size="s" label={incrementLabel} disabled={disabled || (max !== undefined && value !== null && value >= max)} onClick={() => bump(1)} icon={<span aria-hidden="true">＋</span>} />
    </div>
  );
});

function ChevronRightSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export interface AccordionItem {
  value: string;
  title: string;
  summary?: ReactNode;
  content: ReactNode;
}

export interface AccordionProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  items: AccordionItem[];
  /** 目前展開的項目 */
  value: string[];
  onChange: (value: string[]) => void;
  /** single：同時只展開一項（FAQ、設定分節）；multiple：可多項（預設） */
  type?: "single" | "multiple";
}

/** 手風琴：多個 Collapsible 組成一組，single 模式展開一項時自動收合其他項。 */
export const Accordion = forwardRef<HTMLDivElement, AccordionProps>(function Accordion({ items, value, onChange, type = "multiple", className, ...rest }, ref) {
  const toggle = (v: string) => {
    const open = value.includes(v);
    onChange(open ? value.filter((x) => x !== v) : type === "single" ? [v] : [...value, v]);
  };
  return (
    <div ref={ref} className={join("ui-accordion", className)} {...rest}>
      {items.map((it) => (
        <Collapsible key={it.value} title={it.title} summary={it.summary} open={value.includes(it.value)} onToggle={() => toggle(it.value)} chevron={<ChevronRightSvg />}>
          {it.content}
        </Collapsible>
      ))}
    </div>
  );
});

export interface RatingProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: number;
  onChange?: (value: number) => void;
  max?: number;
  /** 群組名稱（無障礙，必填） */
  label: string;
  /** 星數的讀出文字，預設「N / max」 */
  formatValue?: (value: number, max: number) => string;
}

/** 評分：整數星等；省略 onChange 為唯讀顯示（平均評價）。方向鍵調整、Home／End 跳首尾。 */
export const Rating = forwardRef<HTMLDivElement, RatingProps>(function Rating({ value, onChange, max = 5, label, formatValue, className, ...rest }, ref) {
  const readOnly = !onChange;
  const text = (n: number) => (formatValue ? formatValue(n, max) : `${n} / ${max}`);
  return (
    <div
      ref={ref}
      role={readOnly ? "img" : "radiogroup"}
      aria-label={readOnly ? `${label}：${text(value)}` : label}
      className={join("ui-rating", readOnly && "ui-rating--readonly", className)}
      {...rest}
    >
      {Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        const filled = n <= value;
        return readOnly ? (
          <span key={n} className="ui-rating-star" data-filled={filled} aria-hidden="true">★</span>
        ) : (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={n === value}
            aria-label={text(n)}
            tabIndex={n === value || (value === 0 && n === 1) ? 0 : -1}
            data-filled={filled}
            className="ui-rating-star ui-hit-ext"
            onClick={() => onChange(n === value ? 0 : n)}
            onKeyDown={(e) => {
              const next = e.key === "ArrowRight" || e.key === "ArrowUp" ? Math.min(max, value + 1) : e.key === "ArrowLeft" || e.key === "ArrowDown" ? Math.max(1, value - 1) : e.key === "Home" ? 1 : e.key === "End" ? max : null;
              if (next === null) return;
              e.preventDefault();
              onChange(next);
              (e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[next - 1])?.focus();
            }}
          >
            ★
          </button>
        );
      })}
    </div>
  );
});

export interface RangeSliderProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: [number, number];
  onChange: (value: [number, number]) => void;
  min?: number;
  max?: number;
  step?: number;
  /** 兩端點的無障礙名稱，例：["最低價", "最高價"] */
  labels: [string, string];
  formatValue?: (v: number) => string;
}

/** 雙端點區間滑桿（價格區間、時間範圍）；兩端點不可交錯。精確輸入請搭配兩個 NumberInput。 */
export const RangeSlider = forwardRef<HTMLDivElement, RangeSliderProps>(function RangeSlider(
  { value, onChange, min = 0, max = 100, step = 1, labels, formatValue, className, ...rest },
  ref,
) {
  const [lo, hi] = value;
  const pct = (v: number) => (max > min ? ((v - min) / (max - min)) * 100 : 0);
  return (
    <div ref={ref} role="group" className={join("ui-slider-row", className)} {...rest}>
      <div className="ui-range" style={{ "--ui-range-lo": `${pct(lo)}%`, "--ui-range-hi": `${pct(hi)}%` } as CSSProperties}>
        <input type="range" className="ui-slider ui-range-input ui-hit-ext" min={min} max={max} step={step} value={lo} aria-label={labels[0]} onChange={(e) => onChange([Math.min(Number(e.target.value), hi), hi])} />
        <input type="range" className="ui-slider ui-range-input ui-hit-ext" min={min} max={max} step={step} value={hi} aria-label={labels[1]} onChange={(e) => onChange([lo, Math.max(Number(e.target.value), lo)])} />
      </div>
      {formatValue ? <span className="ui-slider-value ui-range-value" aria-hidden="true">{formatValue(lo)} – {formatValue(hi)}</span> : null}
    </div>
  );
});

export type TreeDropPosition = "before" | "inside" | "after";

export interface TreeNode {
  id: string;
  label: string;
  icon?: Icon;
  children?: TreeNode[];
  /** 提供後標籤渲染成連結（可中鍵／右鍵開新分頁）；一般點擊不跳轉，交給 onSelect 處理前端路由 */
  href?: string;
  /** 取代標籤顯示的內容（例：InlineRename 進入改名）；label 仍用於連結與拖曳的無障礙名稱 */
  content?: ReactNode;
  /** 列尾動作（更多選單、新增子頁）：游標移入或焦點在列內才顯示，觸控裝置常駐；點擊不會觸發選取 */
  actions?: ReactNode;
  /** 可被拖曳（需同時提供 Tree 的 onMove）；拖曳不是唯一途徑，請同時在 actions 提供「移到…」 */
  draggable?: boolean;
  /** 可作為「放進去」的目標（變成子項）；預設 true */
  nest?: boolean;
}

export interface TreeProps extends Omit<HTMLAttributes<HTMLUListElement>, "onSelect"> {
  nodes: TreeNode[];
  expanded: string[];
  onExpandedChange: (ids: string[]) => void;
  selected?: string | null;
  onSelect?: (id: string) => void;
  /** 樹的名稱（無障礙，必填） */
  label: string;
  /** 拖曳放開時呼叫：把 id 移到 targetId 的前／裡面／後；已排除放到自己或自己的子孫 */
  onMove?: (id: string, targetId: string, position: TreeDropPosition) => void;
}

/** 樹狀檢視（檔案、分類階層）：↑↓ 移動、→ 展開／進入子層、← 收合／回父層、Enter 選取。層級過深（>4）請改用 Drawer 分層導覽。 */
export const Tree = forwardRef<HTMLUListElement, TreeProps>(function Tree({ nodes, expanded, onExpandedChange, selected, onSelect, label, onMove, className, ...rest }, ref) {
  const rootRef = useRef<HTMLUListElement | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: TreeDropPosition } | null>(null);
  const subtreeIds = (id: string): Set<string> => {
    const out = new Set<string>();
    const find = (list: TreeNode[]): TreeNode | undefined => {
      for (const n of list) {
        if (n.id === id) return n;
        const hit = n.children && find(n.children);
        if (hit) return hit;
      }
    };
    const add = (n: TreeNode) => { out.add(n.id); n.children?.forEach(add); };
    const root = find(nodes);
    if (root) add(root);
    return out;
  };
  const visible: { node: TreeNode; level: number; parent: string | null }[] = [];
  const walk = (list: TreeNode[], level: number, parent: string | null) => {
    for (const n of list) {
      visible.push({ node: n, level, parent });
      if (n.children?.length && expanded.includes(n.id)) walk(n.children, level + 1, n.id);
    }
  };
  walk(nodes, 1, null);
  const tabId = visible.some((v) => v.node.id === focusId) ? focusId : (selected && visible.some((v) => v.node.id === selected) ? selected : visible[0]?.node.id);
  const focusNode = (id: string) => {
    setFocusId(id);
    rootRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)?.focus();
  };
  const toggle = (id: string) => onExpandedChange(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);
  return (
    <ul ref={mergeRefs(ref, rootRef)} role="tree" aria-label={label} className={join("ui-tree", className)} {...rest}>
      {visible.map(({ node, level, parent }, idx) => {
        const hasKids = Boolean(node.children?.length);
        const open = expanded.includes(node.id);
        return (
          <li key={node.id} role="none">
            <div
              role="treeitem"
              data-node-id={node.id}
              aria-level={level}
              aria-expanded={hasKids ? open : undefined}
              aria-selected={selected === node.id}
              tabIndex={node.id === tabId ? 0 : -1}
              className={join("ui-treeitem ui-hit-ext", selected === node.id && "ui-nav-active", drag === node.id && "ui-treeitem--dragging")}
              data-drop={drop?.id === node.id ? drop.pos : undefined}
              style={{ paddingLeft: `calc(${level - 1} * 0.75rem + 0.5rem)` }}
              draggable={Boolean(onMove && node.draggable)}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", node.id);
                setDrag(node.id);
              }}
              onDragEnd={() => {
                setDrag(null);
                setDrop(null);
              }}
              onDragOver={(e) => {
                if (!onMove || !drag || drag === node.id || subtreeIds(drag).has(node.id)) return;
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                const pos: TreeDropPosition = node.nest !== false && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after";
                e.preventDefault();
                if (drop?.id !== node.id || drop.pos !== pos) setDrop({ id: node.id, pos });
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop((d) => (d?.id === node.id ? null : d));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const from = drag;
                const pos = drop?.id === node.id ? drop.pos : "inside";
                setDrag(null);
                setDrop(null);
                if (from) onMove?.(from, node.id, pos);
              }}
              onFocus={() => setFocusId(node.id)}
              onClick={() => {
                onSelect?.(node.id);
                if (hasKids) toggle(node.id);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return; // 列尾動作鈕自己的按鍵不當成樹導覽
                const go = (i: number) => visible[i] && focusNode(visible[i].node.id);
                if (e.key === "ArrowDown") { e.preventDefault(); go(idx + 1); }
                else if (e.key === "ArrowUp") { e.preventDefault(); go(idx - 1); }
                else if (e.key === "Home") { e.preventDefault(); go(0); }
                else if (e.key === "End") { e.preventDefault(); go(visible.length - 1); }
                else if (e.key === "ArrowRight") { e.preventDefault(); if (hasKids && !open) toggle(node.id); else if (hasKids) go(idx + 1); }
                else if (e.key === "ArrowLeft") { e.preventDefault(); if (hasKids && open) toggle(node.id); else if (parent) focusNode(parent); }
                else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.(node.id); if (hasKids) toggle(node.id); }
              }}
            >
              <span className="ui-treeitem-caret" data-open={open} aria-hidden="true">{hasKids ? <ChevronRightSvg /> : null}</span>
              {node.icon}
              {node.content ?? (
                <span className="ui-treeitem-label">
                  {node.href ? (
                    <a
                      href={node.href}
                      tabIndex={-1}
                      draggable={false}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) e.stopPropagation(); // 開新分頁不觸發選取
                        else e.preventDefault();
                      }}
                    >
                      {node.label}
                    </a>
                  ) : (
                    node.label
                  )}
                </span>
              )}
              {node.actions && (
                <span className="ui-treeitem-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  {node.actions}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
});

export interface CardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
}

export const Card = forwardRef<HTMLElement, CardProps>(function Card({ children, className, ...rest }, ref) {
  return (
    <section ref={ref} className={join("ui-card", className)} {...rest}>
      {children}
    </section>
  );
});

/** 設定列右側控制項類型；順序即強制排序（窄 → 寬），patterns.md 第 3 節。 */
export type SettingsControl = "toggle" | "segmented" | "select" | "input";
const SETTINGS_ORDER: SettingsControl[] = ["toggle", "segmented", "select", "input"];

export interface SettingsRowProps extends HTMLAttributes<HTMLDivElement> {
  label: ReactNode;
  description?: ReactNode;
  control: SettingsControl;
  children: ReactNode;
}

export function SettingsRow({ label, description, control: _control, children, className, ...rest }: SettingsRowProps) {
  return (
    <div className={join("ui-settings-row", className)} {...rest}>
      <div className="ui-settings-text">
        <span className="ui-settings-label">{label}</span>
        {description && <span className="ui-helper">{description}</span>}
      </div>
      <div className="ui-settings-control">{children}</div>
    </div>
  );
}

export interface SettingsCardProps extends Omit<CardProps, "title"> {
  title: ReactNode;
  /** 標題列右側動作（如「還原預設」）。 */
  actions?: ReactNode;
}

/** 設定卡：子層 SettingsRow 依 control 類型自動排序（同類型保持傳入順序），使用方無法排錯。 */
export const SettingsCard = forwardRef<HTMLElement, SettingsCardProps>(function SettingsCard(
  { title, actions, children, className, ...rest },
  ref,
) {
  const rank = (c: ReactNode) => {
    const i = isValidElement<SettingsRowProps>(c) ? SETTINGS_ORDER.indexOf(c.props.control) : -1;
    if (i < 0 && isValidElement(c) && c.type === SettingsRow && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
      console.warn("[RTnexen UI Kit] SettingsRow 缺少 control，將排在最後；請指定 toggle／segmented／select／input。");
    }
    return i < 0 ? SETTINGS_ORDER.length : i;
  };
  const rows = Children.toArray(children).sort((a, b) => rank(a) - rank(b));
  return (
    <Card ref={ref} className={join("ui-settings-card", className)} {...rest}>
      {actions ? (
        <div className="ui-settings-head">
          <h2 className="ui-settings-title">{title}</h2>
          <div className="ui-settings-actions">{actions}</div>
        </div>
      ) : (
        <h2 className="ui-settings-title">{title}</h2>
      )}
      {rows}
    </Card>
  );
});

/* ── 平台層：裝置屬性、顯示模式、主題、PWA 安裝、共用輔助（全新專案開箱即得一致行為） ───────── */

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* 無痕模式：本次有效，重新整理後恢復預設 */
    }
  },
};

export type UiDisplayMode = "auto" | UiDevice;
export type UiFold = "none" | "spanned" | "stacked";

const DISPLAY_KEY = "ui:display";
const THEME_KEY = "ui:theme";
const WIDE_MIN = 1024;

function detectFold(win: Window = window): UiFold {
  const mq = (q: string) => win.matchMedia?.(q).matches ?? false;
  const segs = (win.visualViewport as { segments?: unknown[] } | null | undefined)?.segments;
  if (mq("(horizontal-viewport-segments: 2)") || (Array.isArray(segs) && segs.length === 2)) return "spanned";
  if (mq("(vertical-viewport-segments: 2)")) return "stacked";
  return "none";
}

/**
 * 自動偵測裝置類型：並排雙螢幕＝平板；觸控為主且短邊 <600 ＝手機（手機橫放仍是手機）；
 * 寬度 <640 手機、<1024 平板；觸控為主且寬度 ≤1366 ＝平板（橫放 iPad 不被當電腦），其餘電腦。
 */
export function detectUiDevice(win: Window = window): UiDevice {
  const w = win.innerWidth;
  if (detectFold(win) === "spanned") return "tablet";
  const coarse = win.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (coarse && Math.min(w, win.innerHeight) < 600) return "phone";
  if (w < 640) return "phone";
  if (w < WIDE_MIN) return "tablet";
  if (coarse && w <= 1366) return "tablet";
  return "desktop";
}

interface DeviceState {
  mode: UiDisplayMode;
  detected: UiDevice;
  wide: boolean;
  fold: UiFold;
}

const SERVER_DEVICE: DeviceState = { mode: "auto", detected: "desktop", wide: true, fold: "none" };
let deviceState: DeviceState | null = null;
let deviceOwner = false;
const deviceListeners = new Set<() => void>();

function readDevice(): DeviceState {
  const m = storage.get(DISPLAY_KEY);
  return { mode: m === "phone" || m === "tablet" || m === "desktop" ? m : "auto", detected: detectUiDevice(), wide: window.innerWidth >= WIDE_MIN, fold: detectFold() };
}

function paintDevice(s: DeviceState) {
  const d = document.documentElement.dataset;
  const device = s.mode === "auto" ? s.detected : s.mode;
  d.uiDevice = device;
  d.uiTouch = String(device !== "desktop");
  if (device === "tablet") d.uiTabletLayout = s.wide ? "landscape" : "portrait";
  else delete d.uiTabletLayout;
  d.uiFold = s.fold;
}

function updateDevice(next: Partial<DeviceState>) {
  const cur = (deviceState ??= readDevice());
  const merged = { ...cur, ...next };
  if (merged.mode === cur.mode && merged.detected === cur.detected && merged.wide === cur.wide && merged.fold === cur.fold) return;
  deviceState = merged;
  paintDevice(merged);
  deviceListeners.forEach((l) => l());
}

/**
 * 把裝置類型寫到 <html>（data-ui-device／data-ui-touch／data-ui-tablet-layout／data-ui-fold），kit 的 CSS 與元件都依這些屬性切換電腦、平板、手機行為。
 * UIProvider 預設呼叫；若頁面載入時 <html> 已有 data-ui-device（使用方自行管理）則不接管。回傳停止監聽的函式。
 */
export function startUiDevice(): () => void {
  if (typeof window === "undefined") return () => {};
  if (!deviceOwner && document.documentElement.dataset.uiDevice) return () => {};
  deviceOwner = true;
  deviceState ??= readDevice();
  paintDevice(deviceState);
  const refresh = () => updateDevice({ detected: detectUiDevice(), wide: window.innerWidth >= WIDE_MIN, fold: detectFold() });
  refresh();
  const queries = [`(min-width: 640px)`, `(min-width: ${WIDE_MIN}px)`, "(orientation: portrait)", "(pointer: coarse)", "(horizontal-viewport-segments: 2)", "(vertical-viewport-segments: 2)"].map((q) => window.matchMedia(q));
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  window.visualViewport?.addEventListener("resize", refresh);
  queries.forEach((m) => m.addEventListener?.("change", refresh));
  return () => {
    window.removeEventListener("resize", refresh);
    window.removeEventListener("orientationchange", refresh);
    window.visualViewport?.removeEventListener("resize", refresh);
    queries.forEach((m) => m.removeEventListener?.("change", refresh));
  };
}

/** 使用者強制指定顯示模式（個人設定用）：auto 為自動偵測；其餘三種強制，並記在本機瀏覽器。 */
export function setUiDisplayMode(mode: UiDisplayMode) {
  storage.set(DISPLAY_KEY, mode === "auto" ? null : mode);
  updateDevice({ mode });
}

/** 目前的顯示模式與實際生效的裝置類型；搭配 SettingsRow 的 segmented 做「顯示模式：自動／電腦／平板／手機」。 */
export function useDisplayMode(): { mode: UiDisplayMode; device: UiDevice; fold: UiFold; setMode: (m: UiDisplayMode) => void } {
  const s = useSyncExternalStore(
    (cb) => {
      deviceListeners.add(cb);
      return () => deviceListeners.delete(cb);
    },
    () => (deviceState ??= readDevice()),
    () => SERVER_DEVICE,
  );
  return { mode: s.mode, device: s.mode === "auto" ? s.detected : s.mode, fold: s.fold, setMode: setUiDisplayMode };
}

export type UiTheme = "system" | "light" | "dark";

let themeValue: UiTheme | null = null;
const themeListeners = new Set<() => void>();

function currentTheme(): UiTheme {
  if (themeValue === null) {
    const v = typeof window === "undefined" ? null : storage.get(THEME_KEY);
    themeValue = v === "light" || v === "dark" ? v : "system";
  }
  return themeValue;
}

function paintTheme() {
  const t = currentTheme();
  document.documentElement.classList.toggle("dark", t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches));
}

/** 設定主題：system 跟隨系統，light／dark 強制；以 <html> 的 .dark class 切換，偏好記在本機瀏覽器。 */
export function setUiTheme(theme: UiTheme) {
  themeValue = theme;
  storage.set(THEME_KEY, theme === "system" ? null : theme);
  paintTheme();
  themeListeners.forEach((l) => l());
}

/** 主題狀態（全站共用同一份，多處切換鈕不會不同步）。 */
export function useTheme(): [UiTheme, (theme: UiTheme) => void] {
  const theme = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    currentTheme,
    () => "system" as UiTheme,
  );
  return [theme, setUiTheme];
}

/** 套用已存的主題並在系統深淺色變化時更新（UIProvider 預設呼叫）；首屏防閃爍請在 index.html 內嵌啟動腳本（見啟動範本）。 */
export function startUiTheme(): () => void {
  if (typeof window === "undefined") return () => {};
  paintTheme();
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener?.("change", paintTheme);
  return () => mq.removeEventListener?.("change", paintTheme);
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let installEvent: InstallPromptEvent | null = null;
let installedFlag = false;
let installSnap = { canInstall: false, installed: false };
const installListeners = new Set<() => void>();
const publishInstall = () => {
  installSnap = { canInstall: installEvent !== null, installed: installedFlag };
  installListeners.forEach((l) => l());
};

function startUiPwa(): () => void {
  if (typeof window === "undefined") return () => {};
  installedFlag = window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)").matches;
  publishInstall();
  const onPrompt = (e: Event) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    publishInstall();
  };
  const onInstalled = () => {
    installEvent = null;
    installedFlag = true;
    publishInstall();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** PWA 安裝：canInstall 為 true 時可呼叫 install() 顯示瀏覽器的安裝提示（回傳是否接受）；installed 表示已在獨立視窗執行。 */
export function usePwaInstall(): { canInstall: boolean; installed: boolean; install: () => Promise<boolean> } {
  const snap = useSyncExternalStore(
    (cb) => {
      installListeners.add(cb);
      return () => installListeners.delete(cb);
    },
    () => installSnap,
    () => installSnap,
  );
  const install = useCallback(async () => {
    const p = installEvent;
    if (!p) return false;
    await p.prompt();
    const { outcome } = await p.userChoice;
    installEvent = null;
    publishInstall();
    return outcome === "accepted";
  }, []);
  return { ...snap, install };
}

/** 是否在線上（navigator.onLine）。 */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/**
 * 「確定」的 Enter：排除注音／拼音選字時用來確認候選字的 Enter（Safari 在選字時送 isComposing，部分瀏覽器送 keyCode 229）。
 * 所有「按 Enter 送出」的輸入框都該用它判斷。
 */
export function isCommitEnter(e: { key: string; nativeEvent: { isComposing?: boolean; keyCode?: number } }): boolean {
  return e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229;
}

const TAP_SLOP = 10;

/**
 * 開啟期間，點到 inside 以外的地方時呼叫 onOutside。滑鼠在 pointerdown 就關；觸控等到 pointerup 且手指沒移動（點擊而非捲動）才關，
 * 避免 iOS 點在沒有處理器的空白處收不到滑鼠事件而關不掉。inside 與 onOutside 每次渲染可以換。
 */
export function useOutsidePress(enabled: boolean, inside: (target: Node) => boolean, onOutside: () => void) {
  const insideRef = useRef(inside);
  const outsideRef = useRef(onOutside);
  insideRef.current = inside;
  outsideRef.current = onOutside;
  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    const isOutside = (e: PointerEvent) => e.target instanceof Node && !insideRef.current(e.target);
    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        start = { x: e.clientX, y: e.clientY };
        return;
      }
      start = null;
      if (isOutside(e)) outsideRef.current();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || !start) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP;
      start = null;
      if (!moved && isOutside(e)) outsideRef.current();
    };
    const cancel = () => {
      start = null;
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }, [enabled]);
}

/** 複製文字：全站唯一的複製入口。失敗（權限被拒、非安全環境）時用提示顯示內容讓使用者手動複製。 */
export async function copyText(text: string, failedMessage = DEFAULT_UI_LABELS.copyFailedMessage): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast({ tone: "danger", message: `${failedMessage}${text}` });
    return false;
  }
}

export interface PageErrorBoundaryProps {
  children: ReactNode;
  /** 換頁時重置（例：目前路徑），讓使用者離開壞掉的頁面後其他頁面照常 */
  resetKey?: string;
  /** 提供後顯示「回首頁」連結 */
  homeHref?: string;
}

function PageCrashed({ onRetry, homeHref }: { onRetry: () => void; homeHref?: string }) {
  const ui = useUI();
  return (
    <div role="alert">
      <EmptyState
        action={
          <div className="ui-pageerror-actions">
            <Button variant="secondary" size="s" onClick={onRetry}>{ui.labels.retryLabel}</Button>
            {homeHref && (
              <a className="ui-btn ui-btn--secondary ui-btn--s" href={homeHref} onClick={(e) => handleUiNavigate(ui, e, homeHref)}>
                {ui.labels.backHomeLabel}
              </a>
            )}
          </div>
        }
      >
        {ui.labels.pageCrashedMessage}
      </EmptyState>
    </div>
  );
}

/** 頁面層級錯誤邊界：頁面渲染丟出例外時只換掉頁面內容（外殼與導覽仍可用），並給「重試」與「回首頁」。AppShell 已內建。 */
export class PageErrorBoundary extends Component<PageErrorBoundaryProps, { failed: boolean; key?: string }> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: PageErrorBoundaryProps, state: { failed: boolean; key?: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }
  componentDidCatch(error: unknown) {
    console.error("page crashed", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <PageCrashed homeHref={this.props.homeHref} onRetry={() => this.setState({ failed: false })} />;
  }
}

/** 全螢幕專注檢視：內容容器展開成整個視窗（頂端讓出 PWA 標題列），內容不重新建立；Esc 關閉，焦點進出展開／關閉鈕。 */
export function ExpandPanel({ title, openLabel = "全螢幕", children }: { title: string; openLabel?: string; children: (expanded: boolean) => ReactNode }) {
  const ui = useUI();
  const [expanded, setExpanded] = useState(false);
  const openRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const was = useRef(false);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="alertdialog"]')) setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  useEffect(() => {
    if (expanded) closeRef.current?.focus();
    else if (was.current) openRef.current?.focus();
    was.current = expanded;
  }, [expanded]);
  return (
    <div className="ui-expand" data-expanded={expanded || undefined}>
      {expanded ? (
        <div className="ui-expand-bar">
          <strong>{title}</strong>
          <Button ref={closeRef} variant="ghost" onClick={() => setExpanded(false)}>{ui.labels.closeLabel}</Button>
        </div>
      ) : (
        <Button ref={openRef} variant="ghost" size="s" className="ui-expand-open" onClick={() => setExpanded(true)}>{openLabel}</Button>
      )}
      <div className="ui-expand-body">{children(expanded)}</div>
    </div>
  );
}

/* ── AppShell ─────────────────────────────────────────────────────────────── */

export interface ShellTool {
  label: string;
  icon: Icon;
  href?: string;
  onClick?: () => void;
  badge?: number | string;
  /** 工具箱分組標題；同標題的項目併成一區，未設的排最前且無標題 */
  group?: string;
}

export interface ShellAccount {
  name: string;
  href: string;
  src?: string;
}

type ShellPage = { level?: "root"; onBack?: never } | { level: "child"; onBack: () => void };

export type MobileHeaderMode = "full" | "minimal" | "none";

export interface ShellContextValue {
  device: UiDevice;
  sideLayout: boolean;
  mobileHeader: MobileHeaderMode;
  unread: number;
  openDrawer: () => void;
  openTools: () => void;
  openCommand?: () => void;
  onUnread?: () => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

/** 讀取外層 AppShell 提供的裝置、側欄抽屜、工具箱、指令面板與未讀通知控制介面（未在 AppShell 內時回傳 null）。 */
export function useShell(): ShellContextValue | null {
  return useContext(ShellContext);
}

export type AppShellProps = ShellPage & {
  nav: SideNavProps["groups"];
  /** 目前所在頁的 href（對應 nav 項目或其子項） */
  current: string;
  /** 工具箱項目（必填，全站固定入口） */
  tools: ShellTool[];
  brand?: ReactNode;
  /** 頁面標題；省略時 AppShell 不渲染外殼 PageBar，改由各頁面自行渲染 <PageBar>（避免雙頂列） */
  title?: ReactNode;
  breadcrumbs?: PageBarProps["breadcrumbs"];
  search?: ReactNode;
  filters?: ReactNode;
  /** 緊接外殼 PageBar 下方的第二層黏頂工具列（僅在提供 title 時顯示） */
  subbar?: ReactNode;
  /** 頂列右側動作：次要在前、唯一 primary 在最右 */
  actions?: ReactNode;
  /** 移除內容區預設 1rem 內距（適用於日曆、知識庫等滿寬／全高頁面） */
  flush?: boolean;
  /** 手機／平板頂端列模式：full（預設，含選單鈕與搜尋）、minimal（僅手機於 unread > 0 時顯示通知入口；平板不顯示）、none */
  mobileHeader?: MobileHeaderMode;
  /** 覆寫外殼內站內連結的 SPA 導覽攔截（若已在 UIProvider 設定則可省略） */
  onNavigate?: UINavigateHandler;
  /** 導覽群組之外的側欄內容（專案樹、頁面樹、可展開區塊，可用 SidebarSection 分區）；平板／手機放在左側抽屜。傳函式可同時提供窄軌版本（rail 為 true 時只留圖示） */
  sidebar?: ReactNode | ((ctx: { rail: boolean }) => ReactNode);
  /** 目前使用者：側欄底部帳號列；平板／手機成為底部分頁的最後一格 */
  account?: ShellAccount;
  /** 桌面（≥1024px）側欄是否釘選：固定佔位、推開內容；否則為窄軌，點開以疊蓋方式展開 */
  defaultPinned?: boolean;
  onPinnedChange?: (pinned: boolean) => void;
  /** 提供後頂列顯示全站指令面板入口，並啟用 Ctrl/Cmd+K */
  onCommand?: () => void;
  /** 提供後頂列顯示通知入口；unread > 0 顯示未讀數徽章 */
  onUnread?: () => void;
  unread?: number;
  /** 頁面錯誤時顯示「回首頁」連結 */
  homeHref?: string;
  /** 內建右下角提示（Toaster）；專案自行掛載時設 false（預設 true） */
  toaster?: boolean;
  children: ReactNode;
};

export interface SidebarSectionProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  /** 標題可點擊收合；未設 open 時由 defaultOpen（預設展開）決定初始狀態 */
  collapsible?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 標題列右側動作（例：新增頁面） */
  action?: ReactNode;
  children: ReactNode;
}

/** 側欄分區（我的最愛、團隊知識、專案知識…）：小標題＋可選的收合與動作鈕；內容放 Tree 或清單。 */
export function SidebarSection({ title, collapsible = false, open, defaultOpen = true, onOpenChange, action, children, className, ...rest }: SidebarSectionProps) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = collapsible ? (open ?? inner) : true;
  const toggle = () => {
    if (open === undefined) setInner(!isOpen);
    onOpenChange?.(!isOpen);
  };
  return (
    <section className={join("ui-sidesection", className)} {...rest}>
      <div className="ui-sidesection-head">
        <h2 className="ui-sidesection-title">
          {collapsible ? (
            <button type="button" className="ui-sidesection-toggle" aria-expanded={isOpen} onClick={toggle}>
              <span className="ui-navgroup-caret" data-open={isOpen} aria-hidden="true"><ChevronRightSvg /></span>
              {title}
            </button>
          ) : (
            title
          )}
        </h2>
        {action}
      </div>
      {isOpen && <div className="ui-sidesection-body">{children}</div>}
    </section>
  );
}

function ToolboxSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1.5" />
      <rect x="14" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" />
      <rect x="14" y="14" width="6" height="6" rx="1.5" />
    </svg>
  );
}

function MenuSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function SidebarOpenSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13 10l2 2-2 2" />
    </svg>
  );
}

function SidebarCloseSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 10l-2 2 2 2" />
    </svg>
  );
}

function PinSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

function BellSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

function UserSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener?.("change", cb);
      return () => m.removeEventListener?.("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

type WindowControlsOverlay = EventTarget & { visible: boolean };
const getWco = () => (typeof navigator === "undefined" ? undefined : (navigator as unknown as { windowControlsOverlay?: WindowControlsOverlay }).windowControlsOverlay);

/** 桌面 PWA 啟用視窗控制列覆蓋（window-controls-overlay）時為 true；並在 <html> 設 data-ui-wco 讓出標題列高度。 */
function useWindowControlsOverlay(): boolean {
  const on = useSyncExternalStore(
    (cb) => {
      const o = getWco();
      o?.addEventListener("geometrychange", cb);
      return () => o?.removeEventListener("geometrychange", cb);
    },
    () => getWco()?.visible ?? false,
    () => false,
  );
  useEffect(() => {
    document.documentElement.dataset.uiWco = on ? "on" : "off";
    return () => {
      delete document.documentElement.dataset.uiWco;
    };
  }, [on]);
  return on;
}

/** 並排雙螢幕（折疊裝置）：標準 media feature，並以 visualViewport.segments 作為舊版瀏覽器的退路 */
function useSpannedScreens(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(horizontal-viewport-segments: 2)");
      m.addEventListener?.("change", cb);
      window.visualViewport?.addEventListener("resize", cb);
      return () => {
        m.removeEventListener?.("change", cb);
        window.visualViewport?.removeEventListener("resize", cb);
      };
    },
    () =>
      window.matchMedia("(horizontal-viewport-segments: 2)").matches ||
      (window.visualViewport as { segments?: unknown[] } | null | undefined)?.segments?.length === 2,
    () => false,
  );
}

const PIN_MIN_WIDTH = 1024;

/**
 * 整個應用外殼（patterns.md 第 1 節）：版面、導覽、頂列、返回、工具箱全部內建，使用方只傳資料與頁面內容。
 * 桌面：預設釘選的側欄（≥1024px），否則為窄軌圖示列，點開以疊蓋方式展開（Ctrl/Cmd+\ 切換、Esc 收回）。
 * 並排雙螢幕（折疊裝置）：側欄在左螢幕、內容在右螢幕。
 * 平板／手機：底部膠囊導覽（導覽項目、工具箱、帳號；可橫滑切換）＋頂列選單開啟左側抽屜（完整導覽與自訂側欄）。
 * 桌面 PWA 視窗控制列覆蓋時自繪可拖曳標題列。可用 data-ui-device 強制三種模式測試。
 * level="child" 必須提供 onBack，型別即強制深層頁面有返回。
 */
export function AppShell({ nav, current, tools, brand, title, breadcrumbs, search, filters, subbar, actions, flush = false, mobileHeader = "full", onNavigate, sidebar, account, defaultPinned = true, onPinnedChange, onCommand, onUnread, unread = 0, homeHref, toaster = true, level, onBack, children }: AppShellProps) {
  const parentUi = useUI();
  const ui = useMemo(() => (onNavigate ? { ...parentUi, onNavigate } : parentUi), [parentUi, onNavigate]);
  const device = useDevice();
  const wide = useMediaQuery(`(min-width: ${PIN_MIN_WIDTH}px)`);
  const segments = useSpannedScreens();
  const overlay = useWindowControlsOverlay();
  const online = useOnline();
  const [pinned, setPinned] = useState(defaultPinned);
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  const firstCurrent = useRef(current);

  // 強制手機時不分左右螢幕；其餘雙螢幕視為側欄版面
  const spanned = segments && device !== "phone";
  const sideLayout = device === "desktop" || spanned;
  const landscape = device === "tablet" && wide;
  const canPin = wide && device === "desktop" && !spanned;
  const docked = spanned || (canPin && pinned);
  const titlebar = overlay && device !== "phone";
  const scrim = useAnimatedPresence(!docked && expanded, 150);

  const setPin = (v: boolean) => {
    setPinned(v);
    setExpanded(false);
    onPinnedChange?.(v);
  };

  useEffect(() => {
    setExpanded(false);
    setDrawerOpen(false);
    setToolsOpen(false);
    // 換頁後把焦點移到內容區，讓鍵盤與螢幕閱讀器使用者從新頁面開頭開始
    if (firstCurrent.current !== current) main.current?.focus({ preventScroll: true });
    firstCurrent.current = current;
  }, [current]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k" && onCommand) {
        e.preventDefault();
        onCommand();
      } else if (mod && e.key === "\\" && sideLayout && !docked) {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
        e.preventDefault();
        setExpanded((v) => !v);
      } else if (e.key === "Escape" && expanded && !e.defaultPrevented && !document.querySelector("dialog[open]")) {
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCommand, sideLayout, docked, expanded]);

  // 底部分頁列實際高度（含安全區）寫進 --ui-bottom-nav-h，讓 Toast 等貼底浮層停在它上方
  useLayoutEffect(() => {
    const el = bottomRef.current;
    const root = document.documentElement;
    if (sideLayout || !el) return;
    const set = () => root.style.setProperty("--ui-bottom-nav-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--ui-bottom-nav-h");
    };
  }, [sideLayout]);

  // 焦點框只給鍵盤：記下最後一次輸入方式，ui.css 在指標輸入之後不畫按鈕、分頁等的 :focus-visible 框
  useEffect(() => {
    const root = document.documentElement;
    const pointer = () => (root.dataset.uiInput = "pointer");
    const keyboard = () => (root.dataset.uiInput = "keyboard");
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("keydown", keyboard, true);
      delete root.dataset.uiInput;
    };
  }, []);

  // iOS 主畫面 App 的 dvh 比實際螢幕矮，底部會露出一截：外框高度撐到實際螢幕高度
  useEffect(() => {
    const root = document.documentElement;
    if (!/iPhone|iPad|iPod/.test(navigator.userAgent) || !window.matchMedia("(display-mode: standalone)").matches) return;
    const sync = () => {
      const portrait = window.innerHeight >= window.innerWidth;
      const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
      root.style.setProperty("--ui-app-height", `${Math.max(window.innerHeight, full)}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("resize", sync);
      root.style.removeProperty("--ui-app-height");
    };
  }, []);

  const accountActive = account?.href === current;
  const sideContent = (rail: boolean) => (typeof sidebar === "function" ? sidebar({ rail }) : rail ? null : sidebar);
  const renderSidebar = (rail: boolean, inDrawer = false) => {
    const onRepeat = () => {
      if (inDrawer) setDrawerOpen(false);
      else if (!spanned && !docked) setExpanded((v) => !v);
    };
    return (
      <>
        {(!titlebar || inDrawer) && (
          <div className={join("ui-shell-sidehead", rail && "ui-shell-sidehead--rail")}>
            {!rail && brand && <div className="ui-shell-brand">{brand}</div>}
            {inDrawer ? (
              <Button variant="ghost" size="s" className="ui-shell-side-icon" icon={ui.icons.close ?? <CloseSvg />} label={ui.labels.closeLabel} onClick={() => setDrawerOpen(false)} />
            ) : !spanned && !docked ? (
              <>
                {!rail && canPin && (
                  <Button variant="ghost" size="s" className="ui-shell-side-icon" icon={<PinSvg />} label={ui.labels.pinLabel} onClick={() => setPin(true)} />
                )}
                <Button
                  variant="ghost"
                  size="s"
                  className="ui-shell-side-icon"
                  icon={rail ? <SidebarOpenSvg /> : <SidebarCloseSvg />}
                  label={rail ? ui.labels.sidebarLabel : ui.labels.collapseSidebarLabel}
                  aria-expanded={!rail}
                  onClick={() => setExpanded(rail)}
                />
              </>
            ) : !spanned && docked ? (
              <Button variant="ghost" size="s" className="ui-shell-side-icon" icon={<PinSvg />} label={ui.labels.unpinLabel} onClick={() => setPin(false)} />
            ) : null}
          </div>
        )}
        <div className={join("ui-shell-sidenav", rail && "ui-shell-sidenav--rail")}>
          <SideNav groups={nav} current={current} label={ui.labels.navLabel} rail={rail} onRepeat={onRepeat} />
          {sideContent(rail)}
        </div>
        {(onCommand || account) && (
          <div className={join("ui-shell-sidefoot", rail && "ui-shell-sidefoot--rail")}>
            {onCommand && (
              <button
                type="button"
                title={rail ? `${ui.labels.commandLabel} (Ctrl K)` : undefined}
                onClick={() => {
                  if (inDrawer) setDrawerOpen(false);
                  onCommand();
                }}
                className={join("ui-navitem", rail && "ui-navitem--rail")}
              >
                {ui.icons.search ?? <SearchSvg />}
                {rail ? <span className="ui-sr-only">{ui.labels.commandLabel}</span> : <span className="ui-navitem-label">{ui.labels.commandLabel}</span>}
                {!rail && device === "desktop" && <kbd className="ui-shell-kbd">Ctrl K</kbd>}
              </button>
            )}
            {account && (
              <a
                href={account.href}
                aria-current={accountActive ? "page" : undefined}
                title={rail ? account.name : undefined}
                onClick={(e) => {
                  if (accountActive) onRepeat();
                  handleUiNavigate(ui, e, account.href);
                }}
                className={join("ui-navitem ui-shell-account", rail && "ui-navitem--rail", accountActive && "ui-nav-active")}
              >
                <Avatar name={account.name} src={account.src} size="s" />
                {rail ? <span className="ui-sr-only">{account.name}</span> : <span className="ui-shell-account-name">{account.name}</span>}
              </a>
            )}
          </div>
        )}
      </>
    );
  };

  // 底部分頁：導覽項目（手機 5 格、平板 7 格，扣掉工具箱與帳號）＋工具箱＋帳號；不在任何一格的頁面視為工具箱的內容
  const slots = (device === "phone" ? 5 : 7) - 1 - (account ? 1 : 0);
  const navTabs = nav
    .flatMap((g) => g.items)
    .filter((i): i is SideNavItem & { icon: Icon } => Boolean(i.icon))
    .slice(0, slots);
  const activeTab =
    navTabs.find((i) => i.href === current || i.children?.some((c) => c.href === current))?.href ?? (accountActive ? account!.href : "__tools");
  const bottomItems = [
    ...navTabs.map((i) => ({ value: i.href, href: i.href, label: i.label, icon: i.icon, badge: i.badge })),
    { value: "__tools", label: ui.labels.toolboxLabel, icon: <ToolboxSvg />, onClick: () => setToolsOpen(true) },
    ...(account ? [{ value: account.href, href: account.href, label: account.name, icon: account.src ? <Avatar name={account.name} src={account.src} size="s" /> : <UserSvg /> }] : []),
  ];

  const toolGroups = tools.reduce<{ title?: string; items: ShellTool[] }[]>((acc, t) => {
    const g = acc.find((x) => x.title === t.group);
    if (g) g.items.push(t);
    else acc.push({ title: t.group, items: [t] });
    return acc;
  }, []);
  toolGroups.sort((a, b) => Number(Boolean(a.title)) - Number(Boolean(b.title)));
  const toolGrid = (
    <div className="ui-shell-tools">
      {toolGroups.map((g) => (
        <section key={g.title ?? ""}>
          {g.title && <h3 className="ui-shell-toolgroup">{g.title}</h3>}
          <ToolTiles>
            {g.items.map((t) => (
              <ToolTile
                key={t.href ?? t.label}
                icon={t.icon}
                label={t.label}
                href={t.href}
                badge={t.badge}
                active={Boolean(t.href) && t.href === current}
                as={t.href ? "a" : "button"}
                onClick={() => {
                  setToolsOpen(false);
                  t.onClick?.();
                }}
              />
            ))}
          </ToolTiles>
        </section>
      ))}
    </div>
  );
  const shellCtx = useMemo<ShellContextValue>(
    () => ({
      device,
      sideLayout,
      mobileHeader,
      unread,
      openDrawer: () => setDrawerOpen(true),
      openTools: () => setToolsOpen(true),
      openCommand: onCommand,
      onUnread,
    }),
    [device, sideLayout, mobileHeader, unread, onCommand, onUnread],
  );
  const unreadButton = onUnread ? (
    <span className="ui-shell-bell">
      <Button variant="ghost" size="s" icon={<BellSvg />} label={unread > 0 ? `${ui.labels.unreadLabel} ${unread}` : ui.labels.unreadLabel} onClick={onUnread} />
      {unread > 0 && <Badge tone="danger" aria-hidden="true">{unread > 99 ? "99+" : unread}</Badge>}
    </span>
  ) : null;
  const showShellPageBar = title !== undefined;
  const showPhoneUnreadOnly = !showShellPageBar && mobileHeader === "minimal" && device === "phone" && onUnread && unread > 0;
  const shellTree = (
    <ShellContext.Provider value={shellCtx}>
      <div className="ui-shell" data-device={device} data-tablet-layout={device === "tablet" ? (landscape ? "landscape" : "portrait") : undefined} data-nav={sideLayout ? "side" : "bottom"} data-spanned={spanned || undefined}>
        <a
          className="ui-skip"
          href="#ui-shell-main"
          onClick={(e) => {
            e.preventDefault();
            main.current?.focus();
          }}
        >
          {ui.labels.skipLabel}
        </a>
        {titlebar && (
          <div className="ui-shell-titlebar">
            {brand && <div className="ui-wco-nodrag">{brand}</div>}
            {!docked && sideLayout && (
              <Button
                variant="ghost"
                size="s"
                className="ui-wco-nodrag ui-shell-side-icon"
                icon={expanded ? <SidebarCloseSvg /> : <SidebarOpenSvg />}
                label={expanded ? ui.labels.collapseSidebarLabel : ui.labels.sidebarLabel}
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
              />
            )}
          </div>
        )}
        <div className="ui-shell-body">
          {spanned && (
            <aside className="ui-shell-side ui-shell-side--spanned">
              <div className="ui-shell-side-inner ui-shell-side-inner--full">{renderSidebar(false)}</div>
            </aside>
          )}
          {sideLayout && !spanned && (
            <div className={join("ui-shell-side-wrap", docked && "ui-shell-side-wrap--docked")}>
              {!docked && scrim.mounted && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={ui.labels.collapseSidebarLabel}
                  data-state={scrim.state}
                  className="ui-scrim ui-shell-scrim"
                  onClick={() => setExpanded(false)}
                />
              )}
              <aside className={join("ui-shell-side", docked ? "ui-shell-side--docked" : expanded && "ui-shell-side--open")}>
                <div className={join("ui-shell-side-inner", !docked && !expanded && "ui-shell-side-inner--rail")}>
                  {renderSidebar(!docked && !expanded)}
                </div>
              </aside>
            </div>
          )}
          <div className="ui-shell-main">
            {showShellPageBar && (
              <PageBar
                title={title}
                breadcrumbs={breadcrumbs}
                onBack={level === "child" ? onBack : undefined}
                search={search}
                filters={filters}
                subbar={subbar}
              >
                {!sideLayout && mobileHeader === "full" && (
                  <Button variant="ghost" size="s" icon={<MenuSvg />} label={ui.labels.sidebarLabel} onClick={() => setDrawerOpen(true)} />
                )}
                {!sideLayout && mobileHeader === "full" && onCommand && (
                  <Button variant="ghost" size="s" icon={ui.icons.search ?? <SearchSvg />} label={ui.labels.commandLabel} onClick={onCommand} />
                )}
                {(sideLayout || mobileHeader === "full" || (mobileHeader === "minimal" && device === "phone" && unread > 0)) && unreadButton}
                {sideLayout && <Button variant="ghost" size="s" icon={<ToolboxSvg />} label={ui.labels.toolboxLabel} onClick={() => setToolsOpen(true)} />}
                {actions}
              </PageBar>
            )}
            {showPhoneUnreadOnly && (
              <div className="ui-shell-unreadbar">
                {unreadButton}
              </div>
            )}
            {!online && (
              <div className="ui-shell-banner">
                <Banner tone="warn" aria-live="polite">{ui.labels.offlineLabel}</Banner>
              </div>
            )}
            <main id="ui-shell-main" ref={main} tabIndex={-1} className={join("ui-shell-content", flush && "ui-shell-content--flush")}>
              <PageErrorBoundary resetKey={current} homeHref={homeHref}>{children}</PageErrorBoundary>
            </main>
            {!sideLayout && (
              <BottomNav
                ref={bottomRef}
                className="ui-shell-bottomnav"
                items={bottomItems}
                current={toolsOpen ? "__tools" : activeTab}
                allLabels={landscape}
                label={ui.labels.navLabel}
              />
            )}
          </div>
        </div>
        {!sideLayout && (
          <Drawer open={drawerOpen} side="left" title={ui.labels.sidebarLabel} className="ui-shell-drawer" onClose={() => setDrawerOpen(false)}>
            <div className="ui-shell-side-inner ui-shell-side-inner--full">{renderSidebar(false, true)}</div>
          </Drawer>
        )}
        {toaster && <Toaster />}
        {!sideLayout ? (
          <BottomSheet open={toolsOpen} title={ui.labels.toolboxLabel} onClose={() => setToolsOpen(false)}>
            {toolGrid}
          </BottomSheet>
        ) : (
          <Drawer open={toolsOpen} title={ui.labels.toolboxLabel} onClose={() => setToolsOpen(false)}>
            {toolGrid}
          </Drawer>
        )}
      </div>
    </ShellContext.Provider>
  );
  return onNavigate ? <UIContext.Provider value={ui}>{shellTree}</UIContext.Provider> : shellTree;
}

/* ── Tabs & Segmented ─────────────────────────────────────────────────────── */

/** 分頁（橫向）：支援按鈕分頁與連結分頁（Option.href）、群組標題（Option.group）、滑動指示器、自動捲入可視範圍與溢位淡出。 */
export interface TabsProps<T extends string> extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  items: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** 連結分頁（Option.href）點擊時的回呼，不攔截預設導覽（呼叫 e.preventDefault() 即可接管前端路由） */
  onNavigate?: (value: T, e: MouseEvent<HTMLAnchorElement>) => void;
  /** 與外部 tabpanel 對應的 ID 前綴或產生函式 */
  idPrefix?: string;
  getPanelId?: (value: T) => string;
}

function findNextEnabledIndex<T extends string>(list: Option<T>[], start: number, step: 1 | -1): number {
  const len = list.length;
  if (len === 0) return -1;
  for (let offset = 1; offset <= len; offset++) {
    const idx = (start + step * offset + len) % len;
    const item = list[idx];
    if (item && !item.disabled) return idx;
  }
  return -1;
}

/** 橫向捲動容器溢位狀態與自動捲入可視範圍（Tabs / Segmented / 麵包屑 / ScrollStrip 共用） */
export function useScrollStrip(
  containerRef: RefObject<HTMLElement | null>,
  activeSelector?: string,
  activeKey?: string | number,
  itemCount = 0,
) {
  const [overflow, setOverflow] = useState<"left" | "right" | "both" | undefined>(undefined);

  const updateOverflow = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    if (left && right) setOverflow("both");
    else if (left) setOverflow("left");
    else if (right) setOverflow("right");
    else setOverflow(undefined);
  }, [containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    updateOverflow();
    el.addEventListener("scroll", updateOverflow, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOverflow);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", updateOverflow);
      ro?.disconnect();
    };
  }, [containerRef, updateOverflow, itemCount]);

  useEffect(() => {
    if (!activeSelector) return;
    const c = containerRef.current;
    const a = c?.querySelector<HTMLElement>(activeSelector);
    if (!c || !a) return;
    // 只捲容器本身；scrollIntoView 會連整頁一起捲，造成進頁面不在最上方
    const cr = c.getBoundingClientRect();
    const ar = a.getBoundingClientRect();
    if (ar.left < cr.left) c.scrollLeft += ar.left - cr.left;
    else if (ar.right > cr.right) c.scrollLeft += ar.right - cr.right;
  }, [containerRef, activeSelector, activeKey]);

  return overflow;
}

export interface ScrollStripProps extends HTMLAttributes<HTMLDivElement> {
  activeSelector?: string;
  activeKey?: string | number;
  itemCount?: number;
  children: ReactNode;
}

/** 橫向捲動條：自動追蹤溢位方向（data-overflow）並將目前項目捲進可視範圍 */
export const ScrollStrip = forwardRef<HTMLDivElement, ScrollStripProps>(function ScrollStrip(
  { activeSelector, activeKey, itemCount = 0, children, className, ...rest },
  ref,
) {
  const innerRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(innerRef, activeSelector, activeKey, itemCount);
  return (
    <div ref={mergeRefs(ref, innerRef)} data-overflow={overflow} className={join("ui-scrollstrip", className)} {...rest}>
      {children}
    </div>
  );
});

function TabsInner<T extends string>(
  { items, value, onChange, label, onNavigate, idPrefix, getPanelId, className, style, onKeyDown, ...rest }: TabsProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const ui = useUI();
  const autoPrefix = useId();
  const prefix = idPrefix ?? autoPrefix;
  const listRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(listRef, ".ui-tab.ui-selected", value, items.length);
  const indStyle = useSlidingIndicator(listRef, ".ui-tab.ui-selected", value, items.length);
  const hasLinks = items.some((i) => Boolean(i.href));

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || items.length === 0) return;
    const currentIdx = items.findIndex((i) => i.value === value);
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = findNextEnabledIndex(items, currentIdx < 0 ? -1 : currentIdx, 1);
    else if (e.key === "ArrowLeft") nextIdx = findNextEnabledIndex(items, currentIdx < 0 ? 0 : currentIdx, -1);
    else if (e.key === "Home") nextIdx = items.findIndex((i) => !i.disabled);
    else if (e.key === "End") {
      for (let i = items.length - 1; i >= 0; i--) {
        if (!items[i]?.disabled) {
          nextIdx = i;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      const next = items[nextIdx];
      if (!next) return;
      e.preventDefault();
      if (!next.href) onChange(next.value);
      const tabEls = listRef.current?.querySelectorAll<HTMLElement>(".ui-tab");
      tabEls?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={mergeRefs(ref, listRef)}
      role={hasLinks ? "navigation" : "tablist"}
      aria-label={label}
      data-overflow={overflow}
      className={join("ui-tabs", indStyle && "ui-tabs--animated", className)}
      style={{ ...indStyle, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {indStyle && <span className="ui-indicator" aria-hidden="true" />}
      {items.map((i, idx) => {
        const selected = i.value === value;
        const prevGroup = idx > 0 ? items[idx - 1]?.group : undefined;
        const showGroup = Boolean(i.group && i.group !== prevGroup);
        const panelId = getPanelId ? getPanelId(i.value) : `${prefix}-panel-${i.value}`;

        const control = i.href ? (
          <a
            id={`${prefix}-tab-${i.value}`}
            href={i.disabled ? undefined : i.href}
            aria-current={selected ? "page" : undefined}
            aria-disabled={i.disabled ? "true" : undefined}
            tabIndex={i.disabled ? -1 : selected ? 0 : -1}
            className={join("ui-tab ui-hit-ext", selected && "ui-selected")}
            onClick={(e) => {
              if (i.disabled) {
                e.preventDefault();
                return;
              }
              onNavigate?.(i.value, e);
              handleUiNavigate(ui, e, i.href);
              onChange(i.value);
            }}
          >
            {i.icon}
            {i.label}
          </a>
        ) : (
          <button
            id={`${prefix}-tab-${i.value}`}
            type="button"
            role="tab"
            disabled={i.disabled}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            className={join("ui-tab ui-hit-ext", selected && "ui-selected")}
            onClick={() => !i.disabled && onChange(i.value)}
          >
            {i.icon}
            {i.label}
          </button>
        );

        return (
          <Fragment key={i.value}>
            {showGroup && idx > 0 && <span className="ui-tabs-group-sep" aria-hidden="true" />}
            {showGroup && (
              <span className="ui-tabs-group-label" aria-hidden="true">
                {i.group}
              </span>
            )}
            {control}
          </Fragment>
        );
      })}
    </div>
  );
}

export const Tabs = forwardRef(TabsInner) as <T extends string>(
  props: TabsProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;

/** 切換器（橫向）：同組互斥、一定有一個選中；灰底軌道，支援滑動指示器、danger 語意、disabled 與鍵盤導覽。 */
export interface SegmentedProps<T extends string> extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}

function SegmentedInner<T extends string>(
  { options, value, onChange, label, className, style, onKeyDown, ...rest }: SegmentedProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const groupRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(groupRef, '[role="radio"][aria-checked="true"]', value, options.length);
  const indStyle = useSlidingIndicator(groupRef, '[role="radio"][aria-checked="true"]', value, options.length);
  const activeOpt = options.find((o) => o.value === value);
  const activeDanger = activeOpt?.tone === "danger";

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || options.length === 0) return;
    const currentIdx = options.findIndex((o) => o.value === value);
    let nextIdx = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = findNextEnabledIndex(options, currentIdx < 0 ? -1 : currentIdx, 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = findNextEnabledIndex(options, currentIdx < 0 ? 0 : currentIdx, -1);
    } else if (e.key === "Home") {
      nextIdx = options.findIndex((o) => !o.disabled);
    } else if (e.key === "End") {
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) {
          nextIdx = i;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      const next = options[nextIdx];
      if (!next) return;
      e.preventDefault();
      onChange(next.value);
      const btns = groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
      btns?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={mergeRefs(ref, groupRef)}
      role="radiogroup"
      aria-label={label}
      data-overflow={overflow}
      className={join("ui-segmented", indStyle && "ui-segmented--animated", className)}
      style={{ ...indStyle, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {indStyle && <span className={join("ui-indicator", activeDanger && "ui-indicator--danger")} aria-hidden="true" />}
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            disabled={o.disabled}
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={join(
              "ui-segment ui-hit-ext",
              o.tone === "danger" && "ui-segment--danger",
              checked && "ui-selected",
            )}
            onClick={() => !o.disabled && onChange(o.value)}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Segmented = forwardRef(SegmentedInner) as <T extends string>(
  props: SegmentedProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;

/* ── Navigation & Display ─────────────────────────────────────────────────── */

export interface SideNavItem {
  href: string;
  label: string;
  icon?: Icon;
  /** 未讀數：>0 顯示數字徽章（窄軌為小圓點） */
  badge?: number;
  /** 可展開的子項（例：專案清單）；窄軌不顯示 */
  children?: { href: string; label: string }[];
}

export interface SideNavProps extends HTMLAttributes<HTMLElement> {
  groups: { title: string; items: SideNavItem[] }[];
  current: string;
  label: string;
  /** 窄軌：只留圖示（文字轉為 title 與螢幕閱讀器文字），群組標題與子項隱藏 */
  rail?: boolean;
  /** 點擊目前已在的項目時觸發（例：側欄 rail 切換展開／收合） */
  onRepeat?: () => void;
}

/** 分組導覽（縱向）：選中與左側導覽相同（往右緣漸層 + 右緣實線）。群組標題不可點；支援徽章、可展開子項與窄軌。 */
export const SideNav = forwardRef<HTMLElement, SideNavProps>(function SideNav({ groups, current, label, rail = false, onRepeat, className, ...rest }, ref) {
  const ui = useUI();
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(groups.flatMap((g) => g.items).filter((i) => i.children?.some((c) => c.href === current)).map((i) => i.href)),
  );
  const toggle = (href: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(href)) next.add(href);
      return next;
    });
  return (
    <nav ref={ref} aria-label={label} className={join("ui-sidenav", className)} {...rest}>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g, gi) => {
          const groupId = g.title ? `ui-sidenav-${gi}-${g.title}` : undefined;
          return (
            <div key={g.title || gi} role={groupId ? "group" : undefined} aria-labelledby={!rail ? groupId : undefined} className="ui-sidenav-group">
              {!rail && g.title && (
                <div id={groupId} className="ui-sidenav-title">
                  {g.title}
                </div>
              )}
              {g.items.map((i) => {
                const cur = i.href === current;
                const childActive = Boolean(i.children?.some((c) => c.href === current));
                const kids = !rail && i.children?.length ? i.children : null;
                const isOpen = Boolean(kids) && open.has(i.href);
                const link = (
                  <a
                    href={i.href}
                    aria-current={cur ? "page" : undefined}
                    title={rail ? i.label : undefined}
                    onClick={(e) => {
                      if (cur || childActive) onRepeat?.();
                      handleUiNavigate(ui, e, i.href);
                    }}
                    className={join("ui-navitem", rail && "ui-navitem--rail", !kids && (cur || (rail && childActive)) && "ui-nav-active")}
                  >
                    {i.icon}
                    {rail ? <span className="ui-sr-only">{i.label}</span> : <span className="ui-navitem-label">{i.label}</span>}
                    {i.badge && i.badge > 0 ? (
                      rail ? (
                        <>
                          <span className="ui-navitem-dot" aria-hidden="true" />
                          <span className="ui-sr-only">{i.badge}</span>
                        </>
                      ) : (
                        <span className="ui-navitem-badge">{i.badge > 99 ? "99+" : i.badge}</span>
                      )
                    ) : null}
                  </a>
                );
                if (!kids) return <Fragment key={i.href}>{link}</Fragment>;
                return (
                  <Fragment key={i.href}>
                    <div className={join("ui-navgroup", cur && "ui-nav-active")}>
                      {link}
                      <Button
                        variant="ghost"
                        size="s"
                        className="ui-navgroup-toggle ui-shell-side-icon"
                        icon={<span className="ui-navgroup-caret" data-open={isOpen}><ChevronRightSvg /></span>}
                        label={`${isOpen ? ui.labels.collapseGroupLabel : ui.labels.expandGroupLabel} ${i.label}`}
                        aria-expanded={isOpen}
                        onClick={() => toggle(i.href)}
                      />
                    </div>
                    <div className="ui-navgroup-reveal" data-open={isOpen}>
                      <div>
                        <ul className="ui-navgroup-list">
                          {kids.map((c) => (
                            <li key={c.href}>
                              <a
                                href={c.href}
                                aria-current={c.href === current ? "page" : undefined}
                                onClick={(e) => {
                                  if (c.href === current) onRepeat?.();
                                  handleUiNavigate(ui, e, c.href);
                                }}
                                className={join("ui-navitem ui-navitem--child", c.href === current && "ui-nav-active")}
                              >
                                <span className="ui-navitem-label">{c.label}</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Fragment>
                );
              })}
            </div>
          );
        })}
    </nav>
  );
});

export interface BottomNavProps extends HTMLAttributes<HTMLElement> {
  /** 有 href 渲染成連結；沒有 href 渲染成按鈕（例：開啟工具箱），以 onClick 處理 */
  items: (Option<string> & { icon: Icon; onClick?: () => void; badge?: number })[];
  current: string;
  label: string;
  docked?: boolean;
  /** 平板橫式：每格都顯示文字標籤；預設 false（只有選中格展開並顯示文字） */
  allLabels?: boolean;
}

const SWIPE_THRESHOLD = 10;

/**
 * 手機與平板的底部分頁膠囊（橫向）：完全對齊 SuperGrid 樣式——圖示 24px、選中項展開顯示文字（平板橫式全顯示）、
 * 滑動底色藥丸指示器（180ms），橫向滑動時藥丸 1:1 跟著手指、放開才切換。
 */
export const BottomNav = forwardRef<HTMLElement, BottomNavProps>(function BottomNav(
  { items, current, label, docked = false, allLabels = false, className, ...rest },
  ref,
) {
  const ui = useUI();
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [dragX, setDragX] = useState<number | null>(null);
  const [box, setBox] = useState<{ animate: boolean; x: number; y: number; w: number; h: number } | null>(null);
  const measured = useRef(false);
  const settling = useRef(false);
  const swipe = useRef<{ id: number; x: number; rects: { l: number; r: number }[]; moved: boolean; idx: number | null } | null>(null);
  const swallow = useRef(false);

  const dragging = dragX !== null;
  if (dragging) settling.current = true;
  useLayoutEffect(() => {
    if (dragging || !settling.current) return;
    const id = setTimeout(() => (settling.current = false), 300);
    return () => clearTimeout(id);
  }, [dragging]);

  useLayoutEffect(() => {
    if (!listEl) return;
    const measure = (select: boolean) => {
      const a = listEl.querySelector<HTMLElement>('[data-active="true"]');
      if (!a || a.offsetWidth === 0) return;
      const next = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, animate: select && measured.current };
      measured.current = true;
      setBox((p) => (p && p.x === next.x && p.y === next.y && p.w === next.w && p.h === next.h && (p.animate === next.animate || !next.animate) ? p : next));
    };
    measure(true);
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(listEl);
    listEl.querySelectorAll("[data-active]").forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [listEl, current, allLabels, items.length]);

  const end = () => {
    swipe.current = null;
    setDrag(null);
    setDragX(null);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rects = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => {
      const b = el.getBoundingClientRect();
      return { l: b.left, r: b.right };
    });
    swipe.current = { id: e.pointerId, x: e.clientX, rects, moved: false, idx: null };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved) {
      if (Math.abs(e.clientX - s.x) < SWIPE_THRESHOLD) return;
      s.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDragX(e.clientX);
    const hit = s.rects.findIndex((c) => e.clientX >= c.l && e.clientX < c.r);
    const idx = hit >= 0 ? hit : e.clientX < (s.rects[0]?.l ?? 0) ? 0 : s.rects.length - 1;
    if (idx !== s.idx) {
      s.idx = idx;
      setDrag(idx);
      if (idx !== null) navigator.vibrate?.(6);
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    const idx = s.idx;
    const moved = s.moved;
    end();
    if (!moved) return;
    if (idx !== null) {
      const tabs = listEl?.querySelectorAll<HTMLElement>("[data-tab]");
      tabs?.[idx]?.click();
    }
    // 滑動結束後瀏覽器仍可能補一個 click；吃掉避免重複切換
    swallow.current = true;
    setTimeout(() => (swallow.current = false), 0);
  };

  let dragBox: { x: number; w: number } | null = null;
  if (dragging && listEl && box) {
    const r = listEl.getBoundingClientRect();
    const w = 48;
    dragBox = { w, x: Math.min(Math.max(dragX - r.left - listEl.clientLeft - w / 2, 0), Math.max(0, listEl.clientWidth - w)) };
  }
  const settle = Boolean(box?.animate || settling.current);

  return (
    <nav ref={ref} aria-label={label} className={join(docked && "ui-bottomnav-dock", className)} {...rest}>
      <div
        ref={setListEl}
        className={join("ui-bottomnav", box && "ui-bottomnav--animated", allLabels && "ui-bottomnav--all-labels")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (swallow.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {box && (
          <span
            aria-hidden="true"
            data-dragging={dragBox ? "true" : undefined}
            data-settle={!dragBox && settle ? "true" : undefined}
            className="ui-bottomnav-indicator"
            style={{
              width: dragBox ? dragBox.w : box.w,
              height: box.h,
              transform: `translate(${dragBox ? dragBox.x : box.x}px, ${box.y}px)`,
            }}
          />
        )}
        {items.map((i, n) => {
          const real = i.value === current;
          const on = drag === null ? real : drag === n;
          const name = typeof i.label === "string" ? i.label : i.value;
          const content = (
            <>
              <span className="ui-bottomnav-icon">
                {i.icon}
                {i.badge && i.badge > 0 ? <span className="ui-navitem-dot" aria-hidden="true" /> : null}
              </span>
              <span className={real || allLabels ? "ui-bottomnav-label" : "ui-sr-only"}>{i.label}</span>
              {i.badge && i.badge > 0 ? <span className="ui-sr-only">{i.badge}</span> : null}
            </>
          );
          const cls = join("ui-bottomnav-item", on && "ui-selected");
          return i.href ? (
            <a
              key={i.value}
              href={i.href}
              draggable={false}
              data-tab=""
              data-active={real}
              aria-label={name}
              aria-current={real ? "page" : undefined}
              className={cls}
              onClick={(e) => {
                i.onClick?.();
                handleUiNavigate(ui, e, i.href);
              }}
            >
              {content}
            </a>
          ) : (
            <button key={i.value} type="button" data-tab="" data-active={real} aria-label={name} aria-haspopup="dialog" className={cls} onClick={i.onClick}>
              {content}
            </button>
          );
        })}
      </div>
    </nav>
  );
});

export interface ToolTilesProps extends HTMLAttributes<HTMLDivElement> {
  /** 指定固定欄數；未指定時維持 auto-fill 自適應欄數 */
  columns?: number;
  children: ReactNode;
}

/** 工具箱方格容器：預設 auto-fill，可傳 columns 固定欄數。 */
export const ToolTiles = forwardRef<HTMLDivElement, ToolTilesProps>(function ToolTiles(
  { columns, children, className, style, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={join("ui-tiles", columns !== undefined && "ui-tiles--fixed", className)}
      style={columns !== undefined ? ({ "--ui-tiles-cols": columns, ...style } as CSSProperties) : style}
      {...rest}
    >
      {children}
    </div>
  );
});

function formatTileBadge(badge: number | string | undefined): string | null {
  if (badge === undefined || badge === "") return null;
  if (typeof badge === "number") {
    if (badge <= 0) return null;
    return badge >= 99 ? "99+" : String(badge);
  }
  return badge;
}

export interface ToolTileProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "onClick"> {
  icon: Icon;
  label: string;
  href?: string;
  active: boolean;
  /** 右上角提示數字或文字（數字 >= 99 自動顯示 99+） */
  badge?: number | string;
  /** 提供給螢幕閱讀器的 badge 說明（sr-only） */
  badgeLabel?: string;
  /** 設為 "button" 時渲染成動作按鈕（亦可直接使用 ToolTileButton） */
  as?: "a" | "button";
  onClick?: (e: MouseEvent<HTMLElement>) => void;
}

/** 工具箱方格：圖示 22px＋文字，支援右上角 badge 與 as="button" 非連結動作格。 */
export const ToolTile = forwardRef<HTMLElement, ToolTileProps>(function ToolTile(
  { icon, label, href, active, badge, badgeLabel, as = "a", className, onClick, ...rest },
  ref,
) {
  const ui = useUI();
  const badgeText = formatTileBadge(badge);
  const content = (
    <>
      {icon}
      <span>{label}</span>
      {badgeText && (
        <span className="ui-tile-badge">
          <span aria-hidden="true">{badgeText}</span>
          {badgeLabel && <span className="ui-sr-only">{badgeLabel}</span>}
        </span>
      )}
    </>
  );

  if (as === "button") {
    return (
      <button
        ref={ref as ForwardedRef<HTMLButtonElement>}
        type="button"
        aria-pressed={active || undefined}
        className={join("ui-tile", active && "ui-selected", className)}
        onClick={onClick}
        {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        {content}
      </button>
    );
  }

  return (
    <a
      ref={ref as ForwardedRef<HTMLAnchorElement>}
      href={href ?? "#"}
      aria-current={active ? "page" : undefined}
      className={join("ui-tile", active && "ui-selected", className)}
      onClick={(e) => {
        onClick?.(e);
        if (href) handleUiNavigate(ui, e, href);
      }}
      {...rest}
    >
      {content}
    </a>
  );
});

export interface ToolTileButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: Icon;
  label: string;
  active?: boolean;
  badge?: number | string;
  badgeLabel?: string;
}

/** 工具箱動作方格按鈕（非連結版 ToolTile）。 */
export const ToolTileButton = forwardRef<HTMLButtonElement, ToolTileButtonProps>(function ToolTileButton(
  { icon, label, active = false, badge, badgeLabel, className, type = "button", ...rest },
  ref,
) {
  const badgeText = formatTileBadge(badge);
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={active || undefined}
      className={join("ui-tile", active && "ui-selected", className)}
      {...rest}
    >
      {icon}
      <span>{label}</span>
      {badgeText && (
        <span className="ui-tile-badge">
          <span aria-hidden="true">{badgeText}</span>
          {badgeLabel && <span className="ui-sr-only">{badgeLabel}</span>}
        </span>
      )}
    </button>
  );
});

export interface DayCellProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  day: number;
  selected: boolean;
  label: string;
  onSelect: () => void;
}

/** 日曆的日期格。 */
export const DayCell = forwardRef<HTMLButtonElement, DayCellProps>(function DayCell(
  { day, selected, label, onSelect, className, onClick, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={selected}
      aria-label={label}
      className={join("ui-day ui-hit-ext", selected && "ui-selected", className)}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onSelect();
      }}
      {...rest}
    >
      {day}
    </button>
  );
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  icon?: Icon;
  selected?: boolean;
  tone?: "neutral" | "ok" | "warn" | "danger";
  children: ReactNode;
}

/** 標籤；selected 時表示目前視角（例：總覽的「團隊」）。 */
export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { icon, selected, tone = "neutral", children, className, ...rest },
  ref,
) {
  return (
    <span ref={ref} className={join("ui-badge", tone !== "neutral" && `ui-badge--${tone}`, selected && "ui-selected", className)} {...rest}>
      {icon}
      {children}
    </span>
  );
});

export interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  icon?: Icon;
  /** 提供後顯示移除鈕（輸入的篩選條件、已選項目）；純顯示的狀態請用 Badge */
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}

/** 可移除標籤（Chip）：代表「使用者選入的值」，例如已套用的篩選、收件人、標籤。 */
export const Tag = forwardRef<HTMLSpanElement, TagProps>(function Tag(
  { icon, onRemove, removeLabel = "移除", children, className, ...rest },
  ref,
) {
  return (
    <span ref={ref} className={join("ui-badge ui-tag", className)} {...rest}>
      {icon}
      <span className="ui-tag-text">{children}</span>
      {onRemove ? (
        <button type="button" className="ui-tag-remove ui-hit-ext" aria-label={`${removeLabel}：${typeof children === "string" ? children : ""}`.replace(/：$/, "")} onClick={onRemove}>
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </span>
  );
});

export interface StepItem {
  label: string;
  description?: string;
}

export interface StepsProps extends HTMLAttributes<HTMLOListElement> {
  steps: StepItem[];
  /** 目前步驟索引（0 起算）；之前為已完成 */
  current: number;
  label?: string;
  /** 提供後，已完成的步驟可點擊返回修改（未到的步驟仍不可跳）；回傳點擊的索引 */
  onStepClick?: (index: number) => void;
}

/** 流程步驟指示（結帳、精靈、匯入）：預設僅顯示進度；傳 onStepClick 時已完成步驟可點擊返回，未到步驟不可跳；步驟 ≤ 5，超過請拆頁。 */
export const Steps = forwardRef<HTMLOListElement, StepsProps>(function Steps({ steps, current, label = "進度", onStepClick, className, ...rest }, ref) {
  return (
    <ol ref={ref} aria-label={label} className={join("ui-steps", className)} {...rest}>
      {steps.map((s, i) => (
        <li key={`${i}-${s.label}`} className="ui-step" data-state={i < current ? "done" : i === current ? "current" : "todo"} aria-current={i === current ? "step" : undefined}>
          <span className="ui-step-dot" aria-hidden="true">{i < current ? "✓" : i + 1}</span>
          <span className="ui-step-text">
            {onStepClick && i < current ? (
              <button type="button" className="ui-step-label ui-step-link ui-hit-ext" onClick={() => onStepClick(i)}>{s.label}</button>
            ) : (
              <span className="ui-step-label">{s.label}</span>
            )}
            {s.description ? <span className="ui-helper">{s.description}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
});

export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  src?: string;
  name: string;
  size?: "s" | "m" | "l";
}

/** 頭像：使用 Array.from 避免切斷 emoji／代理對；無圖片時標記 role="img" 讀出完整名稱，有圖片時由 img alt 負責。 */
export const Avatar = forwardRef<HTMLSpanElement, AvatarProps>(function Avatar({ src, name, size = "m", className, ...rest }, ref) {
  const initials = Array.from(name.trim()).slice(0, 2).join("").toUpperCase();
  return (
    <span
      ref={ref}
      role={src ? undefined : "img"}
      aria-label={src ? undefined : name}
      className={join("ui-avatar", size !== "m" && `ui-avatar--${size}`, className)}
      {...rest}
    >
      {src ? <img src={src} alt={name} /> : <span aria-hidden="true">{initials}</span>}
    </span>
  );
});

export interface AvatarGroupProps extends HTMLAttributes<HTMLDivElement> {
  people: { name: string; src?: string }[];
  /** 最多顯示幾個，其餘收成「+N」；預設 4 */
  max?: number;
  size?: "s" | "m" | "l";
}

/** 多人重疊頭像（成員、指派對象）；超過 max 顯示「+N」，整組以 aria-label 讀出全部姓名。 */
export const AvatarGroup = forwardRef<HTMLDivElement, AvatarGroupProps>(function AvatarGroup({ people, max = 4, size = "m", className, ...rest }, ref) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div ref={ref} role="group" aria-label={people.map((p) => p.name).join("、")} className={join("ui-avatar-group", className)} {...rest}>
      {shown.map((p, i) => (
        <Avatar key={`${i}-${p.name}`} name={p.name} src={p.src} size={size} aria-hidden="true" role="presentation" />
      ))}
      {extra > 0 ? <span className={join("ui-avatar", size !== "m" && `ui-avatar--${size}`)} aria-hidden="true">+{extra}</span> : null}
    </div>
  );
});

/* ── Layout & Feedback ────────────────────────────────────────────────────── */

export interface BackButtonProps extends Omit<ButtonProps, "variant" | "size" | "icon" | "label" | "children"> {
  label?: string;
  icon?: Icon;
}

/** 返回上一層（patterns.md 第 2 節）：全站唯一的返回按鈕，固定為左上角 ghost 圖示鈕；不得自刻或改放他處。 */
export const BackButton = forwardRef<HTMLButtonElement, BackButtonProps>(function BackButton(
  { label, icon, ...rest },
  ref,
) {
  const ui = useUI();
  return <Button ref={ref} variant="ghost" size="s" icon={icon ?? <BackSvg />} label={label ?? ui.labels.backLabel} {...rest} />;
});

export interface PageBarProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  breadcrumbLabel?: string;
  onBack?: () => void;
  backLabel?: string;
  backIcon?: Icon;
  search?: ReactNode;
  filters?: ReactNode;
  /** 第二層黏頂工具列（緊接主頂列下方，共享黏頂定位） */
  subbar?: ReactNode;
  /** 頁面自行渲染 PageBar 時（AppShell 未傳 title），自動附帶外殼動作鈕（桌面工具箱／未讀通知／手機完整模式抽屜與指令面板） */
  shellActions?: boolean;
  children?: ReactNode;
}

/**
 * 頂列（patterns.md 第 2 節）：
 * 左側依序為「標題／麵包屑 → 搜尋 → 篩選／檢視切換」，右側 children 為「次要動作 → 最右唯一 Primary 動作」。
 * 同時提供 breadcrumbs 與 onBack 時，窄螢幕會自動將麵包屑摺疊為「返回上一層」按鈕；傳入 subbar 可於下方附掛第二層黏頂工具列。
 */
export const PageBar = forwardRef<HTMLElement, PageBarProps>(function PageBar(
  {
    title,
    breadcrumbs,
    breadcrumbLabel = "麵包屑",
    onBack,
    backLabel,
    backIcon,
    search,
    filters,
    subbar,
    shellActions = false,
    children,
    className,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const shell = useShell();
  const hasBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
  const bcRef = useRef<HTMLElement>(null);
  const bcOverflow = useScrollStrip(bcRef, ".ui-breadcrumb-item:last-of-type", breadcrumbs?.length ?? 0, breadcrumbs?.length ?? 0);
  const extraShellActions = shellActions && shell ? (
    <>
      {!shell.sideLayout && shell.mobileHeader === "full" && (
        <Button variant="ghost" size="s" icon={<MenuSvg />} label={ui.labels.sidebarLabel} onClick={shell.openDrawer} />
      )}
      {!shell.sideLayout && shell.mobileHeader === "full" && shell.openCommand && (
        <Button variant="ghost" size="s" icon={ui.icons.search ?? <SearchSvg />} label={ui.labels.commandLabel} onClick={shell.openCommand} />
      )}
      {shell.onUnread && (shell.sideLayout || shell.mobileHeader === "full") && (
        <span className="ui-shell-bell">
          <Button
            variant="ghost"
            size="s"
            icon={<BellSvg />}
            label={shell.unread > 0 ? `${ui.labels.unreadLabel} ${shell.unread}` : ui.labels.unreadLabel}
            onClick={shell.onUnread}
          />
          {shell.unread > 0 && <Badge tone="danger" aria-hidden="true">{shell.unread > 99 ? "99+" : shell.unread}</Badge>}
        </span>
      )}
      {shell.sideLayout && (
        <Button variant="ghost" size="s" icon={<ToolboxSvg />} label={ui.labels.toolboxLabel} onClick={shell.openTools} />
      )}
    </>
  ) : null;
  const mainRow = (
    <>
      <div className="ui-pagebar-left">
        {onBack && (
          <BackButton icon={backIcon} label={backLabel} className="ui-pagebar-back" onClick={onBack} />
        )}
        {hasBreadcrumbs && breadcrumbs && (
          <nav ref={bcRef} aria-label={breadcrumbLabel} data-overflow={bcOverflow} className="ui-breadcrumbs">
            {breadcrumbs.map((b, idx) => (
              <span key={`${b.href ?? ""}-${b.label}-${idx}`} className="ui-breadcrumb-item">
                {idx > 0 && <span aria-hidden="true">/</span>}
                {b.href ? (
                  <a href={b.href} className="ui-hit-ext" onClick={(e) => handleUiNavigate(ui, e, b.href)}>
                    {b.label}
                  </a>
                ) : (
                  <span>{b.label}</span>
                )}
              </span>
            ))}
            <span aria-hidden="true">/</span>
          </nav>
        )}
        <h1 className="ui-pagebar-title">{title}</h1>
        {search}
        {filters}
      </div>
      {(extraShellActions || children) && (
        <div className="ui-pagebar-actions">
          {extraShellActions}
          {children}
        </div>
      )}
    </>
  );
  return (
    <header
      ref={ref}
      className={join("ui-pagebar", hasBreadcrumbs && onBack && "ui-pagebar--has-back", Boolean(subbar) && "ui-pagebar--with-subbar", className)}
      {...rest}
    >
      {subbar ? (
        <>
          <div className="ui-pagebar-main">{mainRow}</div>
          <div className="ui-pagebar-sub">{subbar}</div>
        </>
      ) : (
        mainRow
      )}
    </header>
  );
});

export interface SplitPaneProps extends HTMLAttributes<HTMLDivElement> {
  side: ReactNode;
  children: ReactNode;
}

/** 雙欄版面（左側樹狀/分類 + 右側主視圖）。 */
export const SplitPane = forwardRef<HTMLDivElement, SplitPaneProps>(function SplitPane({ side, children, className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-split", className)} {...rest}>
      <aside className="ui-split-side">{side}</aside>
      <div className="ui-split-main">{children}</div>
    </div>
  );
});

export interface ActionsProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /** 釘在捲動區底部（表單、建立流程）或頂部，不隨內容捲動；省略則為一般按鈕列。 */
  pinned?: "top" | "bottom";
}

/** 按鈕列：依「危險 → 次要 → 主要」排（CSS 會把 .ui-btn--danger 推到最左），主要動作放最右（patterns.md 第 3 節）。 */
export const Actions = forwardRef<HTMLDivElement, ActionsProps>(function Actions({ children, className, pinned, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-actions", pinned && `ui-actions--pinned-${pinned}`, className)} {...rest}>
      {children}
    </div>
  );
});

export interface CollapsibleProps extends HTMLAttributes<HTMLElement> {
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  addLabel?: string;
  addIcon?: Icon;
  /** 向右的箭頭（例：Solar 的 AltArrowRightIcon）；展開時 CSS 轉 90°。 */
  chevron: Icon;
  variant?: "group" | "card";
  children: ReactNode;
}

/**
 * 摺疊群組：箭頭在左，點整列展開／收合；內容有縮排導線。
 * 受控：open 與 onToggle 由呼叫端管（收合狀態要記住時存 localStorage 或網址）。
 * variant="card" 時整組包成卡片。
 */
export const Collapsible = forwardRef<HTMLElement, CollapsibleProps>(function Collapsible(
  { title, summary, open, onToggle, onAdd, addLabel, addIcon, chevron, variant = "group", children, className, ...rest },
  ref,
) {
  return (
    <section
      ref={ref}
      className={join("ui-group", variant === "card" && "ui-card ui-card--collapsible", className)}
      {...rest}
    >
      <div className="ui-grouprow-wrap">
        <button
          type="button"
          aria-expanded={open}
          className="ui-btn ui-btn--ghost ui-grouprow ui-grouprow-btn"
          onClick={onToggle}
        >
          {chevron}
          <span>{title}</span>
          {summary && <span className="ui-grouprow-summary">{summary}</span>}
        </button>
        {onAdd && <Button variant="ghost" size="s" icon={addIcon} label={addLabel} onClick={onAdd} />}
      </div>
      {open && <div className={variant === "group" ? "ui-groupbody" : undefined}>{children}</div>}
    </section>
  );
});

export interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  action?: ReactNode;
  variant?: "empty" | "no-results";
}

/** 空狀態：區分「尚無資料 (empty)」與「搜尋／篩選無結果 (no-results)」，動作最多一個。 */
export const EmptyState = forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState(
  { children, action, variant = "empty", className, ...rest },
  ref,
) {
  return (
    <div ref={ref} className={join("ui-empty", className)} data-variant={variant} {...rest}>
      <p>{children}</p>
      {action}
    </div>
  );
});

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  width?: string;
  height?: string;
  /** 延遲顯示毫秒數（預設 400ms，期間版面先佔位但不可見） */
  delay?: number;
}

export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(function Skeleton(
  { width = "100%", height = "1rem", delay = 400, className, style, ...rest },
  ref,
) {
  const [visible, setVisible] = useState(delay <= 0);
  useEffect(() => {
    if (delay <= 0) {
      setVisible(true);
      return;
    }
    setVisible(false);
    const t = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(t);
  }, [delay]);
  return (
    <div
      ref={ref}
      data-visible={visible ? "true" : "false"}
      className={join("ui-skeleton", className)}
      aria-hidden="true"
      style={{ width, height, ...style }}
      {...rest}
    />
  );
});

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: "idle" | "progress" | "ok" | "warn" | "danger";
  /** 必填文字標籤（顏色之外一定有文字） */
  label: string;
}

/** 狀態點：8px 圓點搭配文字標籤（idle / progress / ok / warn / danger） */
export const StatusDot = forwardRef<HTMLSpanElement, StatusDotProps>(function StatusDot(
  { tone = "idle", label, className, ...rest },
  ref,
) {
  return (
    <span ref={ref} className={join("ui-status-dot", `ui-status-dot--${tone}`, className)} {...rest}>
      <span className="ui-status-dot-circle" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
});

export interface BannerProps extends HTMLAttributes<HTMLDivElement> {
  tone?: "info" | "ok" | "warn" | "danger";
  icon?: Icon;
  action?: ReactNode;
  /** 提供後顯示關閉鈕（可忽略的提示）；離線、配額等需持續可見的狀態不要傳 */
  onDismiss?: () => void;
  dismissLabel?: string;
  children: ReactNode;
}

export const Banner = forwardRef<HTMLDivElement, BannerProps>(function Banner(
  { tone = "info", icon, action, onDismiss, dismissLabel, children, className, ...rest },
  ref,
) {
  const ui = useUI();
  return (
    <div ref={ref} role={tone === "danger" || tone === "warn" ? "alert" : "status"} className={join("ui-banner", `ui-banner--${tone}`, className)} {...rest}>
      {icon}
      <div className="ui-banner-body">{children}</div>
      {action}
      {onDismiss ? <Button variant="ghost" size="s" icon={ui.icons.close ?? <CloseSvg />} label={dismissLabel ?? ui.labels.closeLabel} onClick={onDismiss} /> : null}
    </div>
  );
});

export interface LoadErrorProps extends HTMLAttributes<HTMLDivElement> {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export const LoadError = forwardRef<HTMLDivElement, LoadErrorProps>(function LoadError(
  { message, onRetry, retryLabel, ...rest },
  ref,
) {
  const ui = useUI();
  return (
    <EmptyState
      ref={ref}
      action={
        onRetry && (
          <Button variant="secondary" size="s" onClick={onRetry}>
            {retryLabel ?? ui.labels.retryLabel}
          </Button>
        )
      }
      {...rest}
    >
      {message ?? ui.labels.loadErrorMessage}
    </EmptyState>
  );
});

export interface ForbiddenProps extends HTMLAttributes<HTMLDivElement> {
  message?: string;
}

export const Forbidden = forwardRef<HTMLDivElement, ForbiddenProps>(function Forbidden(
  { message, ...rest },
  ref,
) {
  const ui = useUI();
  return (
    <EmptyState ref={ref} {...rest}>
      {message ?? ui.labels.forbiddenMessage}
    </EmptyState>
  );
});

export interface ProgressBarProps extends HTMLAttributes<HTMLDivElement> {
  /** 結果語意：失敗（danger）、完成（ok）、接近上限（warn）；預設為主色 */
  tone?: "ok" | "warn" | "danger";
  value: number;
  max?: number;
  label: string;
}

export const ProgressBar = forwardRef<HTMLDivElement, ProgressBarProps>(function ProgressBar(
  { value, max = 100, label, tone, className, ...rest },
  ref,
) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      ref={ref}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={join("ui-progress", tone && `ui-progress--${tone}`, className)}
      {...rest}
    >
      <div className="ui-progress-bar" style={{ width: `${pct}%` }} />
    </div>
  );
});

export interface PagerLabels {
  prev?: string;
  next?: string;
  page?: (page: number, totalPages: number) => string;
  range?: (start: number, end: number, total: number) => string;
}

export interface PagerProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  getHref?: (page: number) => string;
  onNavigate?: (page: number, e: MouseEvent<HTMLAnchorElement>) => void;
  total?: number;
  pageSize?: number;
  hideWhenSingle?: boolean;
  labels?: PagerLabels;
}

/** 分頁器：支援按鈕版與連結版（getHref），並可顯示筆數範圍（total / pageSize）或單頁隱藏（hideWhenSingle）。 */
export const Pager = forwardRef<HTMLDivElement, PagerProps>(function Pager(
  { page, totalPages, onChange, getHref, onNavigate, total, pageSize, hideWhenSingle = false, labels, className, ...rest },
  ref,
) {
  const ui = useUI();
  if (hideWhenSingle && totalPages <= 1) return null;

  const prevDisabled = page <= 1;
  const nextDisabled = page >= totalPages;
  const prevText = labels?.prev ?? "上一頁";
  const nextText = labels?.next ?? "下一頁";

  let summaryText: string;
  if (total !== undefined && pageSize !== undefined && total > 0) {
    const start = Math.min(total, (page - 1) * pageSize + 1);
    const end = Math.min(total, page * pageSize);
    summaryText = labels?.range ? labels.range(start, end, total) : `第 ${start}–${end} 筆，共 ${total} 筆`;
  } else {
    summaryText = labels?.page ? labels.page(page, totalPages) : `第 ${page} / ${totalPages} 頁`;
  }

  const renderLink = (targetPage: number, disabled: boolean, text: string) => {
    const targetHref = disabled ? undefined : getHref?.(targetPage);
    return (
      <a
        href={targetHref}
        aria-disabled={disabled ? "true" : undefined}
        tabIndex={disabled ? -1 : undefined}
        className="ui-btn ui-btn--secondary ui-btn--s ui-hit-ext"
        onClick={(e) => {
          if (disabled) {
            e.preventDefault();
            return;
          }
          onNavigate?.(targetPage, e);
          handleUiNavigate(ui, e, targetHref);
          if (!e.defaultPrevented) {
            onChange(targetPage);
          }
        }}
      >
        {text}
      </a>
    );
  };

  return (
    <div ref={ref} className={join("ui-pager", className)} {...rest}>
      <span className="ui-muted-text">{summaryText}</span>
      <div className="ui-pager-actions">
        {getHref ? (
          <>
            {renderLink(page - 1, prevDisabled, prevText)}
            {renderLink(page + 1, nextDisabled, nextText)}
          </>
        ) : (
          <>
            <Button size="s" disabled={prevDisabled} onClick={() => onChange(page - 1)}>
              {prevText}
            </Button>
            <Button size="s" disabled={nextDisabled} onClick={() => onChange(page + 1)}>
              {nextText}
            </Button>
          </>
        )}
      </div>
    </div>
  );
});

export interface BulkActionBarLabels {
  region?: string;
  selected?: (count: number) => string;
  clear?: string;
}

export interface BulkActionBarProps extends HTMLAttributes<HTMLDivElement> {
  count: number;
  onClear: () => void;
  labels?: BulkActionBarLabels;
  children: ReactNode;
}

export const BulkActionBar = forwardRef<HTMLDivElement, BulkActionBarProps>(function BulkActionBar(
  { count, onClear, labels, children, className, ...rest },
  ref,
) {
  if (count <= 0) return null;
  const regionLabel = labels?.region ?? "批次操作";
  const selectedText = labels?.selected ? labels.selected(count) : `已選取 ${count} 項`;
  const clearText = labels?.clear ?? "取消選取";

  return (
    <div ref={ref} role="region" aria-label={regionLabel} className={join("ui-bulkbar", className)} {...rest}>
      <span>{selectedText}</span>
      {children}
      <Button variant="ghost" size="s" onClick={onClear}>
        {clearText}
      </Button>
    </div>
  );
});

export interface DropzoneProps extends HTMLAttributes<HTMLDivElement> {
  active?: boolean;
  icon?: Icon;
  children: ReactNode;
}

export const Dropzone = forwardRef<HTMLDivElement, DropzoneProps>(function Dropzone(
  { active = false, icon, children, className, ...rest },
  ref,
) {
  return (
    <div ref={ref} className={join("ui-dropzone", className)} data-active={active} {...rest}>
      {icon}
      <div>{children}</div>
    </div>
  );
});

/* ── Popover, MenuItem, ListSelect ────────────────────────────────────────── */

const PopoverRoleContext = createContext<"menu" | "dialog" | "region" | "listbox" | undefined>(undefined);

export interface MenuItemProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "role"> {
  icon?: Icon;
  trailing?: ReactNode;
  danger?: boolean;
  /** 持續高亮（例如目前鍵盤聚焦或預選） */
  active?: boolean;
  /** 目前所在項目（加 aria-current="true" 與粗體） */
  current?: boolean;
  /** 左側縮排層級（每層 0.75rem） */
  indent?: number;
  /** 傳 null 時不輸出 role 屬性；未傳時於 Popover(role="dialog"/"region") 內自動省略 menuitem */
  role?: string | null;
  children: ReactNode;
}

export const MenuItem = forwardRef<HTMLButtonElement, MenuItemProps>(function MenuItem(
  { icon, trailing, danger, active = false, current = false, indent, role, children, className, style, type = "button", ...rest },
  ref,
) {
  const parentRole = useContext(PopoverRoleContext);
  const resolvedRole =
    role === null
      ? undefined
      : role !== undefined
        ? role
        : parentRole === "dialog" || parentRole === "region"
          ? undefined
          : "menuitem";

  return (
    <button
      ref={ref}
      type={type}
      role={resolvedRole}
      aria-current={current ? "true" : undefined}
      className={join(
        "ui-menuitem ui-hit-ext",
        danger && "ui-menuitem--danger",
        active && "ui-menuitem--active",
        current && "ui-menuitem--current",
        className,
      )}
      style={indent !== undefined ? ({ "--ui-indent": indent, ...style } as CSSProperties) : style}
      {...rest}
    >
      {icon}
      <span className="ui-menuitem-label">{children}</span>
      {trailing && <span className="ui-menuitem-trailing">{trailing}</span>}
    </button>
  );
});

export type MenuSeparatorProps = HTMLAttributes<HTMLDivElement>;

export const MenuSeparator = forwardRef<HTMLDivElement, MenuSeparatorProps>(function MenuSeparator({ className, ...rest }, ref) {
  return <div ref={ref} role="separator" className={join("ui-menusep", className)} {...rest} />;
});

export interface PopoverProps extends Omit<HTMLAttributes<HTMLDivElement>, "autoFocus"> {
  open: boolean;
  onClose?: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  align?: "start" | "end";
  role?: "menu" | "dialog" | "region" | "listbox";
  /** 開啟時的初始聚焦策略：role="dialog"/"menu" 預設 "first"，其餘預設 "none" */
  autoFocus?: "first" | "container" | "none";
  /** 開啟自動聚焦前的回呼；呼叫 e.preventDefault() 可由使用方自行決定焦點 */
  onOpenAutoFocus?: (e: Event) => void;
  sheetOnTouch?: boolean;
  sheetTitle?: string;
  swipeToClose?: boolean;
  closeLabel?: string;
  breakpoint?: number;
  lockScroll?: boolean;
  children: ReactNode;
}

/**
 * 浮層 Popover：
 * - 傳入 anchorRef 時自動依錨點計算位置：兩側皆放不下時選空間較大的一側並縮小 maxHeight，頂端避開 --ui-titlebar-h，底部避開 visualViewport 螢幕鍵盤，左右至少留 8px
 * - 支援 autoFocus 與 onOpenAutoFocus，以及點外面／Esc 關閉並還原焦點
 * - 支援 sheetOnTouch：於觸控裝置或窄螢幕（< breakpoint）改以 BottomSheet 呈現（含下拉手勢與 closeLabel）
 */
export const Popover = forwardRef<HTMLDivElement, PopoverProps>(function Popover(
  {
    open,
    onClose,
    anchorRef,
    align = "start",
    role = "menu",
    autoFocus,
    onOpenAutoFocus,
    sheetOnTouch = false,
    sheetTitle = "選項",
    swipeToClose = true,
    closeLabel,
    breakpoint = 640,
    lockScroll = false,
    children,
    className,
    style,
    onKeyDown,
    onAnimationEnd,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const resolvedCloseLabel = closeLabel ?? ui.labels.closeLabel;
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);
  const device = useDevice(breakpoint, anchorRef);
  const useSheet = sheetOnTouch && device === "phone";
  const kbInset = useVisualViewportInset(open && !useSheet);
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open && !useSheet, 120);

  const resolvedAutoFocus = autoFocus ?? (role === "dialog" || role === "menu" ? "first" : "none");

  const updatePosition = useCallback(() => {
    const anchor = anchorRef?.current;
    const pop = popRef.current;
    if (!anchor || !pop) return;
    const ar = anchor.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewH = vv ? vv.height : window.innerHeight;
    const viewW = vv ? vv.width : window.innerWidth;
    const topBound = readTitlebarTopInset() + 8;
    const bottomBound = viewH - 8;
    const gap = 4;

    // 暫時以 scrollHeight 評估自然高度（不超過可用空間）
    const naturalH = pop.scrollHeight;
    const prW = pop.offsetWidth;
    const spaceBelow = Math.max(0, bottomBound - (ar.bottom + gap));
    const spaceAbove = Math.max(0, ar.top - gap - topBound);

    let placeAbove = false;
    let availH = spaceBelow;

    if (naturalH <= spaceBelow) {
      placeAbove = false;
      availH = spaceBelow;
    } else if (naturalH <= spaceAbove) {
      placeAbove = true;
      availH = spaceAbove;
    } else if (spaceAbove > spaceBelow) {
      placeAbove = true;
      availH = spaceAbove;
    } else {
      placeAbove = false;
      availH = spaceBelow;
    }

    const clampedH = Math.min(naturalH, Math.max(80, availH));
    const top = placeAbove ? Math.max(topBound, ar.top - gap - clampedH) : ar.bottom + gap;
    let left = align === "end" ? ar.right - prW : ar.left;
    left = Math.max(8, Math.min(left, viewW - prW - 8));

    setPos({
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      maxHeight: `${Math.max(80, Math.floor(availH))}px`,
      overflowY: "auto",
    });
  }, [anchorRef, align]);

  useSafeLayoutEffect(() => {
    // 關閉動畫期間保留座標，否則 fixed 浮層會跳回原位
    if (!mounted || useSheet || !anchorRef?.current) {
      setPos(undefined);
      return;
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.visualViewport?.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
    };
  }, [mounted, useSheet, anchorRef, updatePosition, kbInset]);

  useEffect(() => {
    if (!open || useSheet) return;

    const unlock = lockScroll ? lockBodyScroll() : undefined;

    if (resolvedAutoFocus !== "none" && popRef.current) {
      const ev = new Event("openautofocus", { cancelable: true });
      onOpenAutoFocus?.(ev);
      if (!ev.defaultPrevented) {
        if (resolvedAutoFocus === "container") {
          popRef.current.focus();
        } else {
          const target =
            role === "menu"
              ? popRef.current.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ??
                popRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
              : popRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
          (target ?? popRef.current).focus();
        }
      }
    }

    const handlePointerDown = (e: globalThis.MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      // 浮層內開出的原生 dialog（如 ConfirmDialog）不在 popover DOM 內，點它不算外點
      const dlg = (target as Element).closest?.("dialog[open]");
      if (dlg && !dlg.contains(popRef.current)) return;
      onClose?.();
    };

    const handleDocKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
        anchorRef?.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleDocKeyDown);
    return () => {
      unlock?.();
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleDocKeyDown);
    };
  }, [open, useSheet, onClose, anchorRef, role, lockScroll, resolvedAutoFocus, onOpenAutoFocus]);

  if (useSheet) {
    return (
      <BottomSheet open={open} title={sheetTitle} swipeToClose={swipeToClose} closeLabel={resolvedCloseLabel} onClose={() => onClose?.()}>
        <PopoverRoleContext.Provider value={role}>
          <div ref={ref} role={role} className={className} {...rest}>
            {children}
          </div>
        </PopoverRoleContext.Provider>
      </BottomSheet>
    );
  }

  if (!mounted) return null;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || role !== "menu") return;
    const items = Array.from(popRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = idx < 0 ? 0 : (idx + 1) % items.length;
    else if (e.key === "ArrowUp") next = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next]?.focus();
    }
  };

  return (
    <PopoverRoleContext.Provider value={role}>
      <div
        ref={mergeRefs(ref, popRef)}
        role={role}
        data-state={state}
        tabIndex={resolvedAutoFocus === "container" ? -1 : rest.tabIndex}
        className={join("ui-popover", anchorRef && "ui-popover--floating", className)}
        style={{ ...pos, ...style }}
        onKeyDown={handleKeyDown}
        onAnimationEnd={(e) => {
          onAnimationEnd?.(e);
          handleAnimationEnd(e);
        }}
        {...rest}
      >
        {children}
      </div>
    </PopoverRoleContext.Provider>
  );
});

/**
 * 客製下拉選單 ListSelect（非原生 <select>）：
 * - 支援 size="s" | "m"（預設 m）、name + required 原生表單驗證、空字串 "" 值選項
 * - 支援方向鍵、Home／End、輸入字母跳選、Esc 關閉並還原焦點
 * - 觸控裝置或窄螢幕預設改以 BottomSheet 呈現（sheetOnTouch）
 */
export interface ListSelectProps<T extends string> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  options: Option<T>[];
  value?: T;
  onChange: (value: T) => void;
  size?: "s" | "m";
  placeholder?: string;
  label?: string;
  name?: string;
  required?: boolean;
  sheetOnTouch?: boolean;
  closeLabel?: string;
  breakpoint?: number;
}

function ListSelectInner<T extends string>(
  {
    options,
    value,
    onChange,
    size = "m",
    placeholder = "請選擇…",
    label,
    name,
    required = false,
    sheetOnTouch = true,
    closeLabel = "關閉",
    breakpoint = 640,
    disabled,
    className,
    ...rest
  }: ListSelectProps<T>,
  ref: ForwardedRef<HTMLButtonElement>,
) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | undefined>(undefined);

  const selectedOpt = value !== undefined ? options.find((o) => o.value === value) : undefined;

  const closeAndFocus = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  const openList = useCallback(() => {
    if (disabled) return;
    const selIdx = options.findIndex((o) => o.value === value && !o.disabled);
    const firstEnabled = options.findIndex((o) => !o.disabled);
    setActiveIdx(selIdx >= 0 ? selIdx : firstEnabled);
    setOpen(true);
  }, [disabled, options, value]);

  const selectByIndex = useCallback(
    (idx: number) => {
      const opt = options[idx];
      if (!opt || opt.disabled) return;
      onChange(opt.value);
      closeAndFocus();
    },
    [options, onChange, closeAndFocus],
  );

  const handleTypeahead = useCallback(
    (char: string) => {
      window.clearTimeout(typeTimerRef.current);
      typeBufferRef.current += char.toLowerCase();
      typeTimerRef.current = window.setTimeout(() => {
        typeBufferRef.current = "";
      }, 600);
      const q = typeBufferRef.current;
      const start = activeIdx >= 0 ? activeIdx : 0;
      for (let i = 0; i < options.length; i++) {
        const idx = (start + i) % options.length;
        const opt = options[idx];
        const text = typeof opt?.label === "string" ? opt.label : (opt?.value ?? "");
        if (opt && !opt.disabled && text.toLowerCase().startsWith(q)) {
          setActiveIdx(idx);
          if (!open) onChange(opt.value);
          return;
        }
      }
    },
    [activeIdx, options, open, onChange],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openList();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        handleTypeahead(e.key);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      closeAndFocus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((prev) => findNextEnabledIndex(options, prev < 0 ? -1 : prev, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((prev) => findNextEnabledIndex(options, prev < 0 ? 0 : prev, -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIdx(options.findIndex((o) => !o.disabled));
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) {
          setActiveIdx(i);
          break;
        }
      }
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (activeIdx >= 0) selectByIndex(activeIdx);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      handleTypeahead(e.key);
    }
  };

  useEffect(() => {
    return () => window.clearTimeout(typeTimerRef.current);
  }, []);

  return (
    <>
      {(name !== undefined || required) && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          className="ui-sr-only"
          name={name}
          required={required}
          disabled={disabled}
          value={value ?? ""}
          onChange={() => {}}
        />
      )}
      <button
        ref={mergeRefs(ref, triggerRef)}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-controls={open ? listId : undefined}
        aria-label={rest["aria-label"] ?? label}
        disabled={disabled}
        className={join("ui-listselect-trigger", size === "s" && "ui-listselect-trigger--s", className)}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
        {...rest}
      >
        <span className={join("ui-listselect-value", !selectedOpt && "ui-listselect-placeholder")}>
          {selectedOpt ? selectedOpt.label : placeholder}
        </span>
        <span className="ui-listselect-caret" aria-hidden="true">
          <ChevronDownSvg />
        </span>
      </button>

      <Popover
        open={open}
        onClose={closeAndFocus}
        anchorRef={triggerRef}
        role="listbox"
        id={listId}
        aria-label={label ?? placeholder}
        sheetOnTouch={sheetOnTouch}
        sheetTitle={label ?? placeholder}
        closeLabel={closeLabel}
        breakpoint={breakpoint}
        onKeyDown={handleKeyDown}
        style={{ minWidth: triggerRef.current ? `${triggerRef.current.offsetWidth}px` : undefined }}
      >
        <div className="ui-listselect-list">
          {options.map((opt, idx) => {
            const selected = opt.value === value;
            const active = idx === activeIdx;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                disabled={opt.disabled}
                aria-selected={selected}
                data-active={active ? "true" : undefined}
                className="ui-listselect-option ui-hit-ext"
                onMouseEnter={() => !opt.disabled && setActiveIdx(idx)}
                onClick={() => selectByIndex(idx)}
              >
                {opt.icon}
                <span className="ui-listselect-option-label">{opt.label}</span>
                {selected && (
                  <span className="ui-listselect-check" aria-hidden="true">
                    <CheckSvg />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

export const ListSelect = forwardRef(ListSelectInner) as <T extends string>(
  props: ListSelectProps<T> & { ref?: ForwardedRef<HTMLButtonElement> },
) => ReactElement;

/* ── Dialog / ConfirmDialog / Drawer / BottomSheet ────────────────────────── */

export interface DialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> {
  open: boolean;
  title: string;
  description?: string;
  footer?: ReactNode;
  size?: "s" | "m" | "l" | "xl";
  closeIcon?: Icon;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  onClose: () => void;
  children?: ReactNode;
}

/** 通用對話框 Dialog（原生 <dialog>）：支援 size="s" | "m" | "l" | "xl"、標題、說明、內容、頁尾插槽、Esc 關閉與焦點管理。 */
export const Dialog = forwardRef<HTMLDialogElement, DialogProps>(function Dialog(
  {
    open,
    title,
    description,
    footer,
    size = "m",
    closeIcon,
    closeLabel,
    closeOnBackdrop = true,
    onClose,
    children,
    className,
    onCancel,
    onClick,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const titleId = useId();
  const descId = useId();
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open, 220);
  const { dialogRef, modalId, handleCancel, handleClick } = useModalDialog(mounted, onClose, closeOnBackdrop);

  if (!mounted) return null;

  return (
    <dialog
      ref={mergeRefs(ref, dialogRef)}
      data-state={state}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={join("ui-dialog", size !== "m" && `ui-dialog--${size}`, className)}
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      onAnimationEnd={(e) => {
        rest.onAnimationEnd?.(e);
        handleAnimationEnd(e);
      }}
      {...rest}
    >
      <div className="ui-dialog-head">
        <h2 id={titleId} className="ui-dialog-title">
          {title}
        </h2>
        <Button variant="ghost" size="s" icon={closeIcon ?? ui.icons.close ?? <CloseSvg />} label={closeLabel ?? ui.labels.closeLabel} onClick={onClose} />
      </div>
      {description && (
        <p id={descId} className="ui-dialog-desc">
          {description}
        </p>
      )}
      {children && <div className="ui-dialog-body">{children}</div>}
      {footer && <div className="ui-dialog-footer">{footer}</div>}
      <ModalToasterHost modalId={modalId} />
    </dialog>
  );
});

export interface ConfirmDialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  closeLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  closeOnBackdrop?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * 確認對話框 ConfirmDialog（原生 <dialog>）：
 * - 破壞性確認（destructive=true）預設不允許點擊遮罩關閉（可透過 closeOnBackdrop 覆寫）
 * - 觸控或窄螢幕自動改為底部面板版面（確認在上、取消在下、全寬）
 */
export const ConfirmDialog = forwardRef<HTMLDialogElement, ConfirmDialogProps>(function ConfirmDialog(
  {
    open,
    title,
    description,
    confirmLabel,
    cancelLabel,
    closeLabel,
    destructive = false,
    loading = false,
    closeOnBackdrop,
    onConfirm,
    onCancel,
    className,
    onClick,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const titleId = useId();
  const descId = useId();
  const allowBackdrop = closeOnBackdrop ?? !destructive;
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open, 240);
  const { dialogRef, modalId, handleCancel, handleClick } = useModalDialog(mounted, onCancel, allowBackdrop);
  const swipe = useSheetSwipeToClose(dialogRef, open, true, onCancel, true);

  if (!mounted) return null;

  return (
    <dialog
      {...rest}
      ref={mergeRefs(ref, dialogRef)}
      role="alertdialog"
      data-state={state}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={join("ui-dialog ui-dialog--confirm", swipe.snapping && "ui-sheet--snapping", className)}
      style={{ transform: swipe.dragY > 0 ? `translateY(${swipe.dragY}px)` : undefined, ...rest.style }}
      onCancel={handleCancel}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      onTouchStart={(e) => {
        rest.onTouchStart?.(e);
        swipe.handleTouchStart(e);
      }}
      onTouchMove={(e) => {
        rest.onTouchMove?.(e);
        swipe.handleTouchMove(e);
      }}
      onTouchEnd={(e) => {
        rest.onTouchEnd?.(e);
        swipe.handleTouchEnd(e);
      }}
      onTouchCancel={(e) => {
        rest.onTouchCancel?.(e);
        swipe.handleTouchCancel();
      }}
      onAnimationEnd={(e) => {
        rest.onAnimationEnd?.(e);
        handleAnimationEnd(e);
      }}
    >
      <h2 id={titleId} className="ui-dialog-title">
        {title}
      </h2>
      <p id={descId} className="ui-dialog-desc">
        {description}
      </p>
      <Actions>
        <Button variant="secondary" disabled={loading} aria-label={closeLabel} onClick={onCancel}>
          {cancelLabel ?? ui.labels.cancelLabel}
        </Button>
        <Button variant={destructive ? "danger-solid" : "primary"} disabled={loading} onClick={onConfirm}>
          {confirmLabel ?? ui.labels.confirmLabel}
        </Button>
      </Actions>
      <ModalToasterHost modalId={modalId} />
    </dialog>
  );
});

const DrawerHeaderSlotContext = createContext<HTMLDivElement | null>(null);

/** 取得目前所在 Drawer 標題列的插槽容器元素，可搭配 createPortal 將抽屜內動作放進標題列。 */
export function useDrawerHeaderSlot(): HTMLDivElement | null {
  return useContext(DrawerHeaderSlotContext);
}

export interface DrawerDiscardConfirm {
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface DrawerProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> {
  open: boolean;
  title: string;
  onClose: () => void;
  /** 有未儲存修改時設為 true，關閉前自動以內建 ConfirmDialog（疊於抽屜之上）確認 */
  dirty?: boolean;
  discardConfirm?: DrawerDiscardConfirm;
  beforeClose?: () => boolean | Promise<boolean>;
  headerAction?: ReactNode;
  /** 底部固定動作列（body 之外，永遠貼齊抽屜底端；含安全區與鍵盤避讓）。表單送出鈕請加 `form="<form id>"`。 */
  footer?: ReactNode;
  /** 取得標題列動作槽 DOM 的 ref（亦可在子樹內使用 useDrawerHeaderSlot()） */
  headerSlotRef?: Ref<HTMLDivElement>;
  side?: "right" | "left";
  swipeToClose?: boolean;
  closeIcon?: Icon;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

/**
 * 側邊抽屜 Drawer（原生 <dialog>）：
 * - 支援 side="right" | "left"、headerAction、useDrawerHeaderSlot()、dirty + discardConfirm、beforeClose、觸控側滑關閉
 * - 頂端自動讓出 var(--ui-titlebar-h, 0px) + safe-area-inset-top，底部避開螢幕鍵盤
 */
export const Drawer = forwardRef<HTMLDialogElement, DrawerProps>(function Drawer(
  {
    open,
    title,
    onClose,
    dirty = false,
    discardConfirm,
    beforeClose,
    headerAction,
    footer,
    headerSlotRef,
    side = "right",
    swipeToClose,
    closeIcon,
    closeLabel,
    closeOnBackdrop = true,
    children,
    className,
    style,
    onCancel,
    onClick,
    onTouchStart,
    onTouchEnd,
    onAnimationEnd,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const titleId = useId();
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [slotEl, setSlotEl] = useState<HTMLDivElement | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const device = useDevice();
  const allowSwipe = swipeToClose ?? (device === "phone" || device === "tablet");
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open, 250);
  const kbInset = useVisualViewportInset(mounted);

  useEffect(() => {
    if (!open) setConfirmDiscardOpen(false);
  }, [open]);

  const requestClose = useCallback(() => {
    if (dirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    if (!beforeClose) {
      onClose();
      return;
    }
    Promise.resolve(beforeClose()).then((ok) => {
      if (ok !== false) onClose();
    });
  }, [dirty, beforeClose, onClose]);

  const handleConfirmDiscard = useCallback(() => {
    setConfirmDiscardOpen(false);
    if (!beforeClose) {
      onClose();
      return;
    }
    Promise.resolve(beforeClose()).then((ok) => {
      if (ok !== false) onClose();
    });
  }, [beforeClose, onClose]);

  const { dialogRef, modalId, handleCancel, handleClick } = useModalDialog(mounted, requestClose, closeOnBackdrop);

  if (!mounted) return null;

  const handleTouchStart = (e: TouchEvent<HTMLDialogElement>) => {
    onTouchStart?.(e);
    if (!allowSwipe) return;
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDialogElement>) => {
    onTouchEnd?.(e);
    if (!allowSwipe || !touchStartRef.current) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    const directedDx = side === "left" ? -dx : dx;
    if (directedDx > 72 && directedDx > Math.abs(dy) * 1.5) {
      requestClose();
    }
  };

  return (
    <>
      <dialog
        ref={mergeRefs(ref, dialogRef)}
        data-state={state}
        aria-labelledby={titleId}
        className={join("ui-drawer", side === "left" && "ui-drawer--left", className)}
        style={{ "--ui-kb-inset": `${kbInset}px`, ...style } as CSSProperties}
        onCancel={(e) => {
          onCancel?.(e);
          if (!e.defaultPrevented) handleCancel(e);
        }}
        onClick={(e) => {
          onClick?.(e);
          if (!e.defaultPrevented) handleClick(e);
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onAnimationEnd={(e) => {
          onAnimationEnd?.(e);
          handleAnimationEnd(e);
        }}
        {...rest}
      >
        <header className="ui-drawer-head">
          <h2 id={titleId} className="ui-drawer-title">
            {title}
          </h2>
          <div className="ui-drawer-head-actions">
            <div ref={mergeRefs(setSlotEl, headerSlotRef)} className="ui-drawer-header-slot" />
            {headerAction}
            <Button variant="ghost" size="s" icon={closeIcon ?? ui.icons.close ?? <CloseSvg />} label={closeLabel ?? ui.labels.closeLabel} onClick={requestClose} />
          </div>
        </header>
        <DrawerHeaderSlotContext.Provider value={slotEl}>
          <div className={join("ui-drawer-body", footer ? "ui-drawer-body--footer" : undefined)}>{children}</div>
        </DrawerHeaderSlotContext.Provider>
        {footer && <div className="ui-drawer-footer">{footer}</div>}
        <ModalToasterHost modalId={modalId} />
      </dialog>
      <ConfirmDialog
        open={confirmDiscardOpen}
        title={discardConfirm?.title ?? "放棄未儲存的修改？"}
        description={discardConfirm?.message ?? "離開後將會遺失目前尚未儲存的變更。"}
        confirmLabel={discardConfirm?.confirmLabel ?? "放棄變更"}
        cancelLabel={discardConfirm?.cancelLabel ?? "繼續編輯"}
        destructive
        onConfirm={handleConfirmDiscard}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
});

export interface BottomSheetProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> {
  open: boolean;
  title: string;
  onClose: () => void;
  /** 支援於把手或內容頂端（scrollTop === 0）向下拖曳關閉（預設 true） */
  swipeToClose?: boolean;
  /** 把手關閉鈕的 aria-label（預設「關閉」） */
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

/** 檢查觸控起點到容器之間是否有尚未捲回頂部的可捲動祖先 */
function hasScrolledAncestor(target: HTMLElement | null, container: HTMLElement): boolean {
  let node: HTMLElement | null = target;
  while (node && node !== container) {
    if (node.scrollHeight > node.clientHeight && node.scrollTop > 0) return true;
    node = node.parentElement;
  }
  return container.scrollTop > 0;
}

/** 共用底部彈出面板下拉關閉手勢（BottomSheet、底部版 ConfirmDialog / CommandPalette 共用） */
function useSheetSwipeToClose(
  dialogRef: RefObject<HTMLDialogElement | null>,
  open: boolean,
  enabled: boolean,
  onClose: () => void,
  onlyWhenBottomDocked = false,
) {
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    fromGrabber: boolean;
    target: HTMLElement | null;
    active: boolean;
  } | null>(null);
  const [dragY, setDragY] = useState(0);
  const [snapping, setSnapping] = useState(false);

  const isBottomDocked = useCallback((el: HTMLDialogElement) => {
    if (!onlyWhenBottomDocked) return true;
    const cs = getComputedStyle(el);
    return cs.bottom === "0px" && cs.borderBottomWidth === "0px";
  }, [onlyWhenBottomDocked]);

  useEffect(() => {
    if (!open) {
      setDragY(0);
      setSnapping(false);
      dragRef.current = null;
    }
  }, [open]);

  // 必須使用 passive: false 的原生 touchmove，才能在框內下拉關閉時阻止手機/平板瀏覽器的預設捲動與下拉重整
  useEffect(() => {
    const el = dialogRef.current;
    if (!open || !enabled || !el) return;
    const onNativeTouchMove = (e: globalThis.TouchEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - drag.startX;
      const dy = t.clientY - drag.startY;
      if (!drag.fromGrabber && hasScrolledAncestor(drag.target, el)) return;
      if (drag.active || (dy > 6 && dy >= Math.abs(dx))) {
        e.preventDefault();
      }
    };
    el.addEventListener("touchmove", onNativeTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onNativeTouchMove);
  }, [open, enabled, dialogRef]);

  const handleTouchStart = useCallback((e: TouchEvent<HTMLDialogElement>) => {
    if (!enabled) return;
    const t = e.touches[0];
    const el = dialogRef.current;
    if (!t || !el || !isBottomDocked(el)) return;
    const target = e.target as HTMLElement | null;
    const fromGrabber = Boolean(target?.closest(".ui-sheet-grabber-btn"));
    if (!fromGrabber && hasScrolledAncestor(target, el)) return;
    setSnapping(false);
    dragRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      fromGrabber,
      target,
      active: false,
    };
  }, [enabled, dialogRef, isBottomDocked]);

  const handleTouchMove = useCallback((e: TouchEvent<HTMLDialogElement>) => {
    const drag = dragRef.current;
    const el = dialogRef.current;
    if (!drag || !el) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - drag.startX;
    const dy = t.clientY - drag.startY;
    if (!drag.fromGrabber && hasScrolledAncestor(drag.target, el)) {
      dragRef.current = null;
      setDragY(0);
      return;
    }
    if (!drag.active) {
      const threshold = drag.fromGrabber ? 0 : 6;
      if (dy <= threshold || (!drag.fromGrabber && dy < Math.abs(dx))) return;
      drag.active = true;
    }
    setDragY(dy > 0 ? dy : 0);
  }, [dialogRef]);

  const handleTouchEnd = useCallback((e: TouchEvent<HTMLDialogElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || !drag.active) return;
    const t = e.changedTouches[0];
    const dy = t ? Math.max(0, t.clientY - drag.startY) : dragY;
    const dt = Math.max(1, Date.now() - drag.startTime);
    const velocity = dy / dt;
    if (dy >= 72 || velocity >= 0.45) {
      // 關閉動畫從手指放開的位置接著滑出，不先彈回原位
      const root = document.documentElement;
      root.style.setProperty("--ui-sheet-drag-y", `${dy}px`);
      setTimeout(() => root.style.removeProperty("--ui-sheet-drag-y"), 400);
      setDragY(0);
      onClose();
    } else {
      setSnapping(true);
      setDragY(0);
    }
  }, [dragY, onClose]);

  const handleTouchCancel = useCallback(() => {
    if (!dragRef.current) return;
    const wasActive = dragRef.current.active;
    dragRef.current = null;
    if (wasActive) setSnapping(true);
    setDragY(0);
  }, []);

  return { dragY, snapping, handleTouchStart, handleTouchMove, handleTouchEnd, handleTouchCancel };
}

/**
 * 底部面板 BottomSheet（原生 <dialog>）：
 * - 把手具備 44px 點擊區（.ui-hit-ext），點擊可直接關閉
 * - 框內任意處（或把手）向下拖曳時面板跟隨手指位移，放開達距離門檻（>= 72px）或速度門檻（>= 0.45 px/ms）即關閉，否則彈回
 * - 內容已捲動（scrollTop > 0）時不攔截下拉手勢
 */
export const BottomSheet = forwardRef<HTMLDialogElement, BottomSheetProps>(function BottomSheet(
  {
    open,
    title,
    onClose,
    swipeToClose = true,
    closeLabel,
    closeOnBackdrop = true,
    children,
    className,
    style,
    onCancel,
    onClick,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onAnimationEnd,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const titleId = useId();
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open, 120);
  const kbInset = useVisualViewportInset(mounted);
  const { dialogRef, modalId, handleCancel, handleClick } = useModalDialog(mounted, onClose, closeOnBackdrop);
  const swipe = useSheetSwipeToClose(dialogRef, open, swipeToClose, onClose);

  if (!mounted) return null;

  return (
    <dialog
      {...rest}
      ref={mergeRefs(ref, dialogRef)}
      data-state={state}
      aria-labelledby={titleId}
      className={join("ui-sheet", swipe.snapping && "ui-sheet--snapping", className)}
      style={
        {
          "--ui-kb-inset": `${kbInset}px`,
          transform: swipe.dragY > 0 ? `translateY(${swipe.dragY}px)` : undefined,
          ...style,
        } as CSSProperties
      }
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      onTouchStart={(e) => {
        onTouchStart?.(e);
        swipe.handleTouchStart(e);
      }}
      onTouchMove={(e) => {
        onTouchMove?.(e);
        swipe.handleTouchMove(e);
      }}
      onTouchEnd={(e) => {
        onTouchEnd?.(e);
        swipe.handleTouchEnd(e);
      }}
      onTouchCancel={(e) => {
        onTouchCancel?.(e);
        swipe.handleTouchCancel();
      }}
      onAnimationEnd={(e) => {
        onAnimationEnd?.(e);
        handleAnimationEnd(e);
      }}
    >
      <button type="button" className="ui-sheet-grabber-btn ui-hit-ext" aria-label={closeLabel ?? ui.labels.closeLabel} onClick={onClose}>
        <span className="ui-sheet-grabber" aria-hidden="true" />
      </button>
      <h2 id={titleId} className="ui-sheet-title">
        {title}
      </h2>
      {children}
      <ModalToasterHost modalId={modalId} />
    </dialog>
  );
});

/* ── CommandPalette ───────────────────────────────────────────────────────── */

/** 指令面板項目 */
export interface CommandItem {
  id: string;
  label: string;
  group?: string;
  subtitle?: string;
  shortcut?: string;
  icon?: Icon;
  keywords?: string[];
  disabled?: boolean;
}

export interface CommandPaletteProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open" | "onSelect"> {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 受控輸入關鍵字（省略時由元件內部管理） */
  query?: string;
  /** 關鍵字變更回呼（可搭配 filter={false} 實作後端搜尋） */
  onQueryChange?: (query: string) => void;
  items: CommandItem[];
  onSelect: (item: CommandItem) => void;
  /** 設為 false 可停用前端過濾（供後端搜尋）；省略時使用預設子字串過濾 */
  filter?: false | ((item: CommandItem, query: string) => boolean);
  placeholder?: string;
  /** 無結果提示文字；傳入空字串 "" 時不顯示空結果區塊（避免載入中閃爍） */
  emptyText?: string;
  closeLabel?: string;
  enableShortcut?: boolean;
  searchIcon?: Icon;
  closeIcon?: Icon;
}

/**
 * 指令面板 CommandPalette（原生 <dialog>）：
 * - 支援 Ctrl/Cmd+K 快速開啟（enableShortcut 預設 true）
 * - 支援 query / onQueryChange 與 filter={false}（供後端搜尋）；emptyText="" 時不渲染空狀態
 * - 手機與觸控裝置自動改為全高底部面板並避開螢幕鍵盤
 */
export const CommandPalette = forwardRef<HTMLDialogElement, CommandPaletteProps>(function CommandPalette(
  {
    open: controlledOpen,
    onOpenChange,
    query: controlledQuery,
    onQueryChange,
    items,
    onSelect,
    filter,
    placeholder = "輸入指令或搜尋…",
    emptyText = "找不到符合的指令",
    closeLabel = "關閉",
    enableShortcut = true,
    searchIcon,
    closeIcon,
    className,
    style,
    onCancel,
    onClick,
    onAnimationEnd,
    ...rest
  },
  ref,
) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlledOpen = controlledOpen !== undefined;
  const open = isControlledOpen ? controlledOpen : uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlledOpen) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlledOpen, onOpenChange],
  );

  const [uncontrolledQuery, setUncontrolledQuery] = useState("");
  const isControlledQuery = controlledQuery !== undefined;
  const query = isControlledQuery ? controlledQuery : uncontrolledQuery;

  const setQuery = useCallback(
    (next: string) => {
      if (!isControlledQuery) setUncontrolledQuery(next);
      onQueryChange?.(next);
    },
    [isControlledQuery, onQueryChange],
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { mounted, state, handleAnimationEnd } = useAnimatedPresence(open, 250);
  const kbInset = useVisualViewportInset(mounted);
  const { dialogRef, modalId, handleCancel, handleClick } = useModalDialog(mounted, () => setOpen(false), true);
  const swipe = useSheetSwipeToClose(dialogRef, open, true, () => setOpen(false), true);

  useEffect(() => {
    if (!enableShortcut || typeof document === "undefined") return;
    const handleGlobalKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
    };
    document.addEventListener("keydown", handleGlobalKey);
    return () => document.removeEventListener("keydown", handleGlobalKey);
  }, [enableShortcut, open, setOpen]);

  useEffect(() => {
    if (open) {
      if (!isControlledQuery) setUncontrolledQuery("");
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, isControlledQuery]);

  const filtered = useMemo(() => {
    if (filter === false) return items;
    const q = query.trim().toLowerCase();
    if (!q) return items;
    if (filter) return items.filter((item) => filter(item, query));
    return items.filter((item) => {
      if (item.label.toLowerCase().includes(q)) return true;
      if (item.subtitle?.toLowerCase().includes(q)) return true;
      if (item.group?.toLowerCase().includes(q)) return true;
      if (item.keywords?.some((k) => k.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [items, query, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, { item: CommandItem; flatIndex: number }[]>();
    filtered.forEach((item, idx) => {
      const g = item.group ?? "";
      const arr = map.get(g) ?? [];
      arr.push({ item, flatIndex: idx });
      map.set(g, arr);
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    const firstEnabled = filtered.findIndex((i) => !i.disabled);
    setActiveIdx(firstEnabled >= 0 ? firstEnabled : -1);
  }, [filtered]);

  if (!mounted) return null;

  const moveActive = (step: 1 | -1) => {
    const len = filtered.length;
    if (len === 0) return;
    const start = activeIdx < 0 ? (step === 1 ? -1 : 0) : activeIdx;
    for (let offset = 1; offset <= len; offset++) {
      const idx = (start + step * offset + len) % len;
      if (!filtered[idx]?.disabled) {
        setActiveIdx(idx);
        return;
      }
    }
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = filtered.findIndex((i) => !i.disabled);
      if (first >= 0) setActiveIdx(first);
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = filtered.length - 1; i >= 0; i--) {
        if (!filtered[i]?.disabled) {
          setActiveIdx(i);
          break;
        }
      }
    } else if (e.key === "Enter") {
      const target = filtered[activeIdx];
      if (target && !target.disabled) {
        e.preventDefault();
        onSelect(target);
        setOpen(false);
      }
    }
  };

  return (
    <dialog
      {...rest}
      ref={mergeRefs(ref, dialogRef)}
      data-state={state}
      aria-label={placeholder}
      className={join("ui-cmd", swipe.snapping && "ui-sheet--snapping", className)}
      style={
        {
          "--ui-kb-inset": `${kbInset}px`,
          transform: swipe.dragY > 0 ? `translateY(${swipe.dragY}px)` : undefined,
          ...style,
        } as CSSProperties
      }
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      onTouchStart={(e) => {
        rest.onTouchStart?.(e);
        swipe.handleTouchStart(e);
      }}
      onTouchMove={(e) => {
        rest.onTouchMove?.(e);
        swipe.handleTouchMove(e);
      }}
      onTouchEnd={(e) => {
        rest.onTouchEnd?.(e);
        swipe.handleTouchEnd(e);
      }}
      onTouchCancel={(e) => {
        rest.onTouchCancel?.(e);
        swipe.handleTouchCancel();
      }}
      onAnimationEnd={(e) => {
        onAnimationEnd?.(e);
        handleAnimationEnd(e);
      }}
    >
      <div className="ui-cmd-head">
        {searchIcon ?? <SearchSvg />}
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          className="ui-cmd-input"
        />
        <Button variant="ghost" size="s" icon={closeIcon ?? <CloseSvg />} label={closeLabel} onClick={() => setOpen(false)} />
      </div>
      <div className="ui-cmd-list" role="listbox" aria-label={placeholder}>
        {filtered.length === 0 ? (
          emptyText ? <div className="ui-cmd-empty">{emptyText}</div> : null
        ) : (
          groups.map(([groupName, entries]) => (
            <div key={groupName || "__default"} className="ui-cmd-group" role="group" aria-label={groupName || undefined}>
              {groupName && <div className="ui-cmd-group-title">{groupName}</div>}
              {entries.map(({ item, flatIndex }) => {
                const active = flatIndex === activeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    disabled={item.disabled}
                    aria-selected={active}
                    data-active={active ? "true" : undefined}
                    className="ui-cmd-item ui-hit-ext"
                    onMouseEnter={() => !item.disabled && setActiveIdx(flatIndex)}
                    onClick={() => {
                      if (item.disabled) return;
                      onSelect(item);
                      setOpen(false);
                    }}
                  >
                    {item.icon}
                    <span className="ui-cmd-item-label">
                      {item.label}
                      {item.subtitle && <span className="ui-cmd-item-sub">{item.subtitle}</span>}
                    </span>
                    {item.shortcut && <kbd className="ui-kbd">{item.shortcut}</kbd>}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      <ModalToasterHost modalId={modalId} />
    </dialog>
  );
});

/* ── 指令式 Toast 佇列（Top Layer） ──────────────────────────────────────── */

export interface ToastOptions {
  message: string;
  tone?: "neutral" | "danger";
  actionLabel?: string;
  onAction?: () => void;
  /** 自動消失毫秒數：預設一般 5000ms、附 action 時 8000ms；設為 0 或 Infinity 則不自動消失 */
  duration?: number;
}

interface ToastEntry extends ToastOptions {
  id: string;
  duration: number;
  closing?: boolean;
}

let toastSeq = 0;
let toastQueue: ToastEntry[] = [];
const toastListeners = new Set<() => void>();
const toastClosingTimers = new Map<string, number>();

function emitToasts() {
  toastListeners.forEach((l) => l());
}

function subscribeToasts(listener: () => void) {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function getToastSnapshot() {
  return toastQueue;
}

function finalizeToastRemoval(id: string) {
  const timer = toastClosingTimers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    toastClosingTimers.delete(id);
  }
  const next = toastQueue.filter((t) => t.id !== id);
  if (next.length === toastQueue.length) return;
  toastQueue = next;
  emitToasts();
}

export function dismissToast(id?: string) {
  if (id === undefined) {
    if (toastQueue.length === 0) return;
    toastQueue.forEach((t) => {
      if (!t.closing) {
        const timer = window.setTimeout(() => finalizeToastRemoval(t.id), 220);
        toastClosingTimers.set(t.id, timer);
      }
    });
    toastQueue = toastQueue.map((t) => (t.closing ? t : { ...t, closing: true }));
    emitToasts();
    return;
  }
  const target = toastQueue.find((t) => t.id === id);
  if (!target || target.closing) return;
  toastQueue = toastQueue.map((t) => (t.id === id ? { ...t, closing: true } : t));
  emitToasts();
  const reduced =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);
  const timer = window.setTimeout(() => finalizeToastRemoval(id), reduced ? 20 : 220);
  toastClosingTimers.set(id, timer);
}

let warnedMissingToaster = false;

/** 指令式呼叫 Toast，回傳 { id, dismiss }。搭配 <Toaster /> 自動管理佇列（最多同時 3 則、懸停暫停計時、進 top layer 不被對話框遮擋）。 */
export function toast(options: ToastOptions): { id: string; dismiss: () => void } {
  if (typeof window !== "undefined" && !toasterConfig.mounted && !warnedMissingToaster) {
    warnedMissingToaster = true;
    console.warn("[RTnexen UI Kit] toast() 已呼叫但畫面上未掛載 <Toaster />，通知將不會顯示。請在應用根層加入 <Toaster />。");
  }
  const id = `ui-toast-${++toastSeq}`;
  const defaultDuration = options.actionLabel && options.onAction ? 8000 : 5000;
  const duration = options.duration ?? defaultDuration;
  toastQueue = [...toastQueue, { ...options, id, duration }];
  emitToasts();
  return {
    id,
    dismiss: () => dismissToast(id),
  };
}

function ManagedToastItem({ item, closeLabel }: { item: ToastEntry; closeLabel: string }) {
  const remainingRef = useRef(item.duration);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef<number | undefined>(undefined);

  const startTimer = useCallback(() => {
    if (!Number.isFinite(remainingRef.current) || remainingRef.current <= 0) return;
    startedAtRef.current = Date.now();
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      dismissToast(item.id);
    }, remainingRef.current);
  }, [item.id]);

  const pauseTimer = useCallback(() => {
    if (timerRef.current === undefined) return;
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
    remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
  }, []);

  useEffect(() => {
    startTimer();
    return () => window.clearTimeout(timerRef.current);
  }, [startTimer]);

  return (
    <Toast
      message={item.message}
      tone={item.tone}
      actionLabel={item.actionLabel}
      onAction={
        item.onAction
          ? () => {
              item.onAction?.();
              dismissToast(item.id);
            }
          : undefined
      }
      onDismiss={() => dismissToast(item.id)}
      data-state={item.closing ? "closing" : "open"}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && item.closing) {
          finalizeToastRemoval(item.id);
        }
      }}
      closeLabel={closeLabel}
      onMouseEnter={pauseTimer}
      onMouseLeave={startTimer}
      onFocus={pauseTimer}
      onBlur={startTimer}
    />
  );
}

export interface ToasterProps extends HTMLAttributes<HTMLDivElement> {
  maxVisible?: number;
  closeLabel?: string;
  children?: ReactNode;
}

/**
 * 在最上層開啟的原生 <dialog> 內部承接 Toaster 佇列：
 * 因為是該 modal <dialog> 的後代節點，不會被 HTML modal inert 機制鎖住，
 * 同時透過 popover="manual" + showPopover() 推至 top layer 最頂端，按鈕完全可點擊。
 */
function ModalToasterHost({ modalId }: { modalId: number }) {
  const topModalId = useSyncExternalStore(subscribeModalStack, getTopOpenModalId, getTopOpenModalId);
  const cfg = useSyncExternalStore(subscribeToasterConfig, getToasterConfig, getToasterConfig);
  const items = useSyncExternalStore(subscribeToasts, getToastSnapshot, getToastSnapshot);
  const elRef = useRef<HTMLDivElement>(null);

  const active = cfg.mounted && topModalId === modalId;
  const visible = active ? items.slice(-cfg.maxVisible) : [];
  const latestId = visible[visible.length - 1]?.id ?? "";

  useEffect(() => {
    const el = elRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      if (visible.length > 0) {
        if (el.matches(":popover-open")) el.hidePopover?.();
        el.showPopover();
      } else if (el.matches(":popover-open")) {
        el.hidePopover?.();
      }
    } catch {
      // 忽略舊版瀏覽器例外
    }
  }, [visible.length, latestId]);

  if (!active || visible.length === 0) return null;

  return (
    <div ref={elRef} popover="manual" aria-live="polite" aria-atomic="false" className="ui-toaster">
      {visible.map((item) => (
        <ManagedToastItem key={item.id} item={item} closeLabel={cfg.closeLabel} />
      ))}
    </div>
  );
}

/**
 * Toast 堆疊容器：
 * - 無對話框開啟時以 popover="manual" + showPopover() 呈現於 top layer；
 * - 當 Dialog／Drawer／BottomSheet／CommandPalette 開啟時，自動移交給最上層 <dialog> 內的 ModalToasterHost，
 *   確保通知不被遮罩覆蓋、不受 modal inert 影響，且「重試」「復原」「關閉」按鈕完全可點擊。
 */
export const Toaster = forwardRef<HTMLDivElement, ToasterProps>(function Toaster(
  { maxVisible = 3, closeLabel, children, className, ...rest },
  ref,
) {
  const ui = useUI();
  const resolvedCloseLabel = closeLabel ?? ui.labels.toastCloseLabel;
  const items = useSyncExternalStore(subscribeToasts, getToastSnapshot, getToastSnapshot);
  const topModalId = useSyncExternalStore(subscribeModalStack, getTopOpenModalId, getTopOpenModalId);
  const elRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    updateToasterConfig({ mounted: true, maxVisible, closeLabel: resolvedCloseLabel });
    return () => updateToasterConfig({ mounted: false });
  }, [maxVisible, resolvedCloseLabel]);

  const delegatedToModal = topModalId !== null;
  const visible = delegatedToModal ? [] : items.slice(-maxVisible);
  const hasContent = visible.length > 0 || Boolean(children);
  const latestId = visible[visible.length - 1]?.id ?? "";

  useEffect(() => {
    const el = elRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      if (hasContent) {
        if (el.matches(":popover-open")) {
          el.hidePopover?.();
        }
        el.showPopover();
      } else if (el.matches(":popover-open")) {
        el.hidePopover?.();
      }
    } catch {
      // 忽略舊版瀏覽器或未掛載狀態的例外，降級由 CSS z-index 呈現
    }
  }, [hasContent, latestId, visible.length]);

  return (
    <div
      ref={mergeRefs(ref, elRef)}
      popover="manual"
      aria-live="polite"
      aria-atomic="false"
      className={join("ui-toaster", className)}
      {...rest}
    >
      {visible.map((item) => (
        <ManagedToastItem key={item.id} item={item} closeLabel={resolvedCloseLabel} />
      ))}
      {children}
    </div>
  );
});

export interface ToastProps extends HTMLAttributes<HTMLDivElement> {
  message: string;
  tone?: "neutral" | "danger";
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  closeLabel?: string;
  closeIcon?: Icon;
}

export const Toast = forwardRef<HTMLDivElement, ToastProps>(function Toast(
  { message, tone = "neutral", actionLabel, onAction, onDismiss, closeLabel, closeIcon, className, ...rest },
  ref,
) {
  const ui = useUI();
  return (
    <div
      ref={ref}
      role={tone === "danger" ? "alert" : "status"}
      className={join("ui-toast", tone === "danger" && "ui-toast--danger", className)}
      {...rest}
    >
      <span>{message}</span>
      {(actionLabel && onAction) || onDismiss ? (
        <div className="ui-toast-actions">
          {actionLabel && onAction && (
            <Button variant="ghost" size="s" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
          {onDismiss && (
            <Button variant="ghost" size="s" icon={closeIcon ?? ui.icons.close ?? <CloseSvg />} label={closeLabel ?? ui.labels.toastCloseLabel} onClick={onDismiss} />
          )}
        </div>
      ) : null}
    </div>
  );
});


/* ── 複合與進階元件 (v0.5.0) ──────────────────────────────────────────────── */

export interface MenuSearchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
  /** 是否自動隱藏同層選單內不符合的 [role="menuitem"]（預設 true） */
  autoFilter?: boolean;
  searchIcon?: Icon;
  onEnterFirst?: () => void;
}

/** 選單搜尋 MenuSearch：置於 Popover 選單頂端，打字即時過濾 MenuItem，Enter 執行第一個可用項目。 */
export const MenuSearch = forwardRef<HTMLInputElement, MenuSearchProps>(function MenuSearch(
  {
    value: controlledValue,
    onChange,
    autoFilter = true,
    placeholder = "搜尋…",
    searchIcon,
    onEnterFirst,
    className,
    onKeyDown,
    ...rest
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uncontrolled, setUncontrolled] = useState("");
  const isControlled = controlledValue !== undefined;
  const query = isControlled ? controlledValue : uncontrolled;

  const setQuery = (next: string) => {
    if (!isControlled) setUncontrolled(next);
    onChange?.(next);
  };

  useEffect(() => {
    if (!autoFilter) return;
    const container = inputRef.current?.closest<HTMLElement>(".ui-popover, .ui-sheet");
    if (!container) return;
    const q = query.trim().toLowerCase();
    const items = container.querySelectorAll<HTMLElement>('[role="menuitem"]');
    items.forEach((el) => {
      const text = (el.textContent ?? "").toLowerCase();
      const match = !q || text.includes(q);
      if (match) el.removeAttribute("data-menu-hidden");
      else el.setAttribute("data-menu-hidden", "true");
    });
  }, [query, autoFilter]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    const container = inputRef.current?.closest<HTMLElement>(".ui-popover, .ui-sheet");
    if (e.key === "Enter") {
      e.preventDefault();
      if (onEnterFirst) {
        onEnterFirst();
        return;
      }
      const first = container?.querySelector<HTMLElement>(
        '[role="menuitem"]:not(:disabled):not([data-menu-hidden="true"])',
      );
      first?.click();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const first = container?.querySelector<HTMLElement>(
        '[role="menuitem"]:not(:disabled):not([data-menu-hidden="true"])',
      );
      first?.focus();
    }
  };

  return (
    <div className={join("ui-menu-search", className)}>
      {searchIcon ?? <SearchSvg />}
      <input
        ref={mergeRefs(ref, inputRef)}
        type="search"
        value={query}
        placeholder={placeholder}
        aria-label={placeholder}
        className="ui-menu-search-input"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        {...rest}
      />
    </div>
  );
});

export interface MenuButtonItem {
  id: string;
  label: string;
  icon?: Icon;
  trailing?: ReactNode;
  danger?: boolean;
  current?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect?: () => void;
}

export interface MenuButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onSelect"> {
  label: ReactNode;
  items: MenuButtonItem[];
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  icon?: Icon;
  align?: "start" | "end";
  searchable?: boolean;
  searchPlaceholder?: string;
  sheetOnTouch?: boolean;
  sheetTitle?: string;
  closeLabel?: string;
}

/** 選單按鈕 MenuButton：觸發鈕與 Popover 選單一體元件，支援 Enter/ArrowDown 開啟、Esc 還原焦點與字首跳選。 */
export const MenuButton = forwardRef<HTMLButtonElement, MenuButtonProps>(function MenuButton(
  {
    label,
    items,
    variant = "secondary",
    size = "m",
    icon,
    align = "start",
    searchable = false,
    searchPlaceholder = "搜尋選單…",
    sheetOnTouch = true,
    sheetTitle,
    closeLabel = "關閉",
    className,
    onKeyDown,
    ...rest
  },
  ref,
) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "ArrowDown" || e.key === "Enter") {
      if (!open) {
        e.preventDefault();
        setOpen(true);
      }
    }
  };

  const handlePopoverKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const menuEls = Array.from(
        e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled):not([data-menu-hidden="true"])'),
      );
      const match = menuEls.find((el) => (el.textContent ?? "").trim().toLowerCase().startsWith(ch));
      if (match) {
        e.preventDefault();
        match.focus();
      }
    }
  };

  return (
    <>
      <Button
        ref={mergeRefs(ref, triggerRef)}
        variant={variant}
        size={size}
        icon={icon}
        aria-haspopup="menu"
        aria-expanded={open}
        className={className}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        {...rest}
      >
        {label}
      </Button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        align={align}
        role="menu"
        sheetOnTouch={sheetOnTouch}
        sheetTitle={sheetTitle ?? (typeof label === "string" ? label : "選單")}
        closeLabel={closeLabel}
        onKeyDown={handlePopoverKeyDown}
      >
        {searchable && <MenuSearch placeholder={searchPlaceholder} />}
        {items.map((item) => (
          <Fragment key={item.id}>
            {item.separatorBefore && <MenuSeparator />}
            <MenuItem
              icon={item.icon}
              trailing={item.trailing}
              danger={item.danger}
              current={item.current}
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                item.onSelect?.();
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              {item.label}
            </MenuItem>
          </Fragment>
        ))}
      </Popover>
    </>
  );
});

export interface PickerMenuProps<T extends string> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 觸發鈕文字；省略時為純圖示觸發鈕（需提供 aria-label） */
  label?: ReactNode;
  icon?: Icon;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  align?: "start" | "end";
  sheetOnTouch?: boolean;
  sheetTitle?: string;
  closeLabel?: string;
  breakpoint?: number;
}

function PickerMenuInner<T extends string>(
  {
    options,
    value,
    onChange,
    label,
    icon,
    variant,
    size = "m",
    align = "start",
    sheetOnTouch = true,
    sheetTitle,
    closeLabel = "關閉",
    breakpoint = 640,
    disabled,
    className,
    onClick,
    onKeyDown,
    ...rest
  }: PickerMenuProps<T>,
  ref: ForwardedRef<HTMLButtonElement>,
) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const resolvedVariant = variant ?? (label !== undefined ? "secondary" : "ghost");
  const accessibleName = rest["aria-label"] ?? (typeof label === "string" ? label : sheetTitle ?? "選擇項目");

  const closeAndFocus = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  const selectOption = useCallback(
    (opt: Option<T>) => {
      if (opt.disabled) return;
      if (opt.value !== value) onChange(opt.value);
      closeAndFocus();
    },
    [value, onChange, closeAndFocus],
  );

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      if (!open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
      }
    }
  };

  const handleOpenAutoFocus = useCallback((e: Event) => {
    const container = (e.currentTarget as HTMLElement | null) ?? document.getElementById(listId);
    if (!container) return;
    const selectedEl = container.querySelector<HTMLElement>('[role="option"][aria-selected="true"]:not(:disabled)');
    const firstEl = container.querySelector<HTMLElement>('[role="option"]:not(:disabled)');
    const target = selectedEl ?? firstEl;
    if (target) {
      e.preventDefault();
      target.focus();
    }
  }, [listId]);

  const handlePopoverKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      closeAndFocus();
      return;
    }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)'));
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = idx < 0 ? 0 : (idx + 1) % items.length;
    else if (e.key === "ArrowUp") next = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next]?.focus();
    }
  };

  return (
    <>
      <Button
        ref={mergeRefs(ref, triggerRef)}
        variant={resolvedVariant}
        size={size}
        icon={icon}
        label={accessibleName}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={className}
        onClick={(e) => {
          e.stopPropagation();
          onClick?.(e);
          if (!e.defaultPrevented && !disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        {...rest}
      >
        {label}
      </Button>
      <Popover
        open={open}
        onClose={closeAndFocus}
        anchorRef={triggerRef}
        align={align}
        role="listbox"
        id={listId}
        aria-label={accessibleName}
        autoFocus="first"
        onOpenAutoFocus={handleOpenAutoFocus}
        sheetOnTouch={sheetOnTouch}
        sheetTitle={sheetTitle ?? accessibleName}
        closeLabel={closeLabel}
        breakpoint={breakpoint}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handlePopoverKeyDown}
      >
        <div className="ui-listselect-list">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                disabled={opt.disabled}
                aria-selected={selected}
                className="ui-listselect-option ui-hit-ext"
                onClick={(e) => {
                  e.stopPropagation();
                  selectOption(opt);
                }}
              >
                {opt.icon}
                <span className="ui-listselect-option-label">{opt.label}</span>
                {selected && (
                  <span className="ui-listselect-check" aria-hidden="true">
                    <CheckSvg />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

/** 單選浮層選單 PickerMenu：支援純圖示或文字觸發、已選標示與焦點落點，點擊不冒泡至列，手機轉 BottomSheet。 */
export const PickerMenu = forwardRef(PickerMenuInner) as <T extends string>(
  props: PickerMenuProps<T> & { ref?: ForwardedRef<HTMLButtonElement> },
) => ReactElement;

export interface ComboboxProps<T extends string> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  options: Option<T>[];
  value?: T;
  onChange: (value: T) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  size?: "s" | "m";
  sheetOnTouch?: boolean;
  closeLabel?: string;
}

/** 可搜尋單選下拉 Combobox：支援關鍵字過濾、鍵盤操作與手機底部面板。 */
function ComboboxInner<T extends string>(
  {
    options,
    value,
    onChange,
    placeholder = "請選擇…",
    searchPlaceholder = "搜尋選項…",
    emptyText = "找不到符合的選項",
    size = "m",
    sheetOnTouch = true,
    closeLabel = "關閉",
    className,
    disabled,
    ...rest
  }: ComboboxProps<T>,
  ref: ForwardedRef<HTMLButtonElement>,
) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => String(o.label).toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  return (
    <>
      <button
        ref={mergeRefs(ref, triggerRef)}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={join("ui-listselect-trigger ui-hit-ext", size === "s" && "ui-listselect-trigger--s", className)}
        onClick={() => !disabled && setOpen((p) => !p)}
        {...rest}
      >
        <span className={!selected ? "ui-listselect-placeholder" : undefined}>{selected ? selected.label : placeholder}</span>
        <ChevronDownSvg />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        role="menu"
        sheetOnTouch={sheetOnTouch}
        sheetTitle={placeholder}
        closeLabel={closeLabel}
      >
        <MenuSearch
          value={query}
          onChange={setQuery}
          autoFilter={false}
          placeholder={searchPlaceholder}
          onEnterFirst={() => {
            const first = filtered.find((o) => !o.disabled);
            if (first) {
              onChange(first.value);
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        />
        {filtered.length === 0 ? (
          <div className="ui-cmd-empty">{emptyText}</div>
        ) : (
          filtered.map((o) => {
            const isSel = o.value === value;
            return (
              <MenuItem
                key={o.value}
                icon={o.icon}
                current={isSel}
                disabled={o.disabled}
                trailing={isSel ? <CheckSvg /> : undefined}
                onClick={() => {
                  if (o.disabled) return;
                  onChange(o.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                {o.label}
              </MenuItem>
            );
          })
        )}
      </Popover>
    </>
  );
}

export const Combobox = forwardRef(ComboboxInner) as <T extends string>(
  props: ComboboxProps<T> & { ref?: ForwardedRef<HTMLButtonElement> },
) => ReactElement;

export interface MultiSelectProps<T extends string> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  options: Option<T>[];
  value: T[];
  onChange: (value: T[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  maxTags?: number;
  /** 超過 maxTags 時顯示於數量前的文字（預設「已選」） */
  selectedLabel?: string;
  size?: "s" | "m";
  sheetOnTouch?: boolean;
  closeLabel?: string;
}

/** 可搜尋多選下拉 MultiSelect：顯示已選標籤或數量，支援鍵盤操作與手機底部面板。 */
function MultiSelectInner<T extends string>(
  {
    options,
    value,
    onChange,
    placeholder = "選擇多項…",
    searchPlaceholder = "搜尋選項…",
    emptyText = "找不到符合的選項",
    maxTags = 2,
    selectedLabel = "已選",
    size = "m",
    sheetOnTouch = true,
    closeLabel = "關閉",
    className,
    disabled,
    ...rest
  }: MultiSelectProps<T>,
  ref: ForwardedRef<HTMLButtonElement>,
) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedOptions = useMemo(() => options.filter((o) => value.includes(o.value)), [options, value]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => String(o.label).toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const toggle = (v: T) => {
    if (value.includes(v)) onChange(value.filter((item) => item !== v));
    else onChange([...value, v]);
  };

  return (
    <>
      <button
        ref={mergeRefs(ref, triggerRef)}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        className={join("ui-listselect-trigger ui-hit-ext", size === "s" && "ui-listselect-trigger--s", className)}
        onClick={() => !disabled && setOpen((p) => !p)}
        {...rest}
      >
        {selectedOptions.length === 0 ? (
          <span className="ui-listselect-placeholder">{placeholder}</span>
        ) : selectedOptions.length <= maxTags ? (
          <span className="ui-multiselect-tags">
            {selectedOptions.map((o) => (
              <Badge key={o.value}>{o.label}</Badge>
            ))}
          </span>
        ) : (
          <span className="ui-multiselect-tags">
            <span>{selectedLabel}</span>
            <span className="ui-multiselect-count">{selectedOptions.length}</span>
          </span>
        )}
        <ChevronDownSvg />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        role="menu"
        sheetOnTouch={sheetOnTouch}
        sheetTitle={placeholder}
        closeLabel={closeLabel}
      >
        <MenuSearch
          value={query}
          onChange={setQuery}
          autoFilter={false}
          placeholder={searchPlaceholder}
          onEnterFirst={() => {
            const first = filtered.find((o) => !o.disabled);
            if (first) toggle(first.value);
          }}
        />
        {filtered.length === 0 ? (
          <div className="ui-cmd-empty">{emptyText}</div>
        ) : (
          filtered.map((o) => {
            const checked = value.includes(o.value);
            return (
              <MenuItem
                key={o.value}
                icon={o.icon}
                role="menuitemcheckbox"
                aria-checked={checked}
                current={checked}
                disabled={o.disabled}
                trailing={checked ? <CheckSvg /> : undefined}
                onClick={() => !o.disabled && toggle(o.value)}
              >
                {o.label}
              </MenuItem>
            );
          })
        )}
      </Popover>
    </>
  );
}

export const MultiSelect = forwardRef(MultiSelectInner) as <T extends string>(
  props: MultiSelectProps<T> & { ref?: ForwardedRef<HTMLButtonElement> },
) => ReactElement;

function formatIsoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseIsoDate(iso?: string): { year: number; month: number; day: number } | null {
  if (!iso) return null;
  const datePart = iso.split("T")[0];
  if (!datePart) return null;
  const parts = datePart.split("-").map((n) => Number(n));
  const [y, m, d] = parts;
  if (!y || !m || !d) return null;
  return { year: y, month: m - 1, day: d };
}

function splitDateTime(val?: string, fallbackTime = "00:00"): { date: string; time: string } {
  if (!val) return { date: "", time: fallbackTime };
  const [d, t] = val.split("T");
  return { date: d ?? "", time: t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : fallbackTime };
}

function combineDateTime(date: string, time: string, includeTime: boolean): string {
  if (!date) return "";
  return includeTime ? `${date}T${time || "00:00"}` : date;
}

function formatDisplayDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const dateStr = `${parsed.year}/${String(parsed.month + 1).padStart(2, "0")}/${String(parsed.day).padStart(2, "0")}`;
  if (!iso.includes("T")) return dateStr;
  const { time } = splitDateTime(iso);
  return `${dateStr} ${time}`;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function formatAccessibleDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const wd = WEEKDAYS[new Date(parsed.year, parsed.month, parsed.day).getDay()];
  const base = `${parsed.year} 年 ${parsed.month + 1} 月 ${parsed.day} 日 星期${wd}`;
  if (!iso.includes("T")) return base;
  const { time } = splitDateTime(iso);
  return `${base} ${time}`;
}

interface CalendarGridProps {
  selected?: string;
  rangeStart?: string;
  rangeEnd?: string;
  min?: string;
  max?: string;
  onSelectDate: (iso: string) => void;
  onClear?: () => void;
  clearLabel?: string;
  timeSection?: ReactNode;
  footerExtra?: ReactNode;
}

function CalendarGrid({ selected, rangeStart, rangeEnd, min, max, onSelectDate, onClear, clearLabel = "清除", timeSection, footerExtra }: CalendarGridProps) {
  const selDate = selected?.slice(0, 10);
  const startDate = rangeStart?.slice(0, 10);
  const endDate = rangeEnd?.slice(0, 10);
  const minDate = min?.slice(0, 10);
  const maxDate = max?.slice(0, 10);
  const initial = parseIsoDate(selDate ?? startDate) ?? (() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  })();
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);

  const cells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: { day: number; iso: string; outside: boolean }[] = [];
    for (let i = 0; i < firstWeekday; i++) {
      list.push({ day: 0, iso: `pad-${i}`, outside: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ day: d, iso: formatIsoDate(viewYear, viewMonth, d), outside: false });
    }
    return list;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <div className="ui-calendar">
      <div className="ui-calendar-head">
        <Button variant="ghost" size="s" label="上個月" onClick={() => shiftMonth(-1)}>
          ‹
        </Button>
        <span className="ui-calendar-title">
          {viewYear} 年 {viewMonth + 1} 月
        </span>
        <Button variant="ghost" size="s" label="下個月" onClick={() => shiftMonth(1)}>
          ›
        </Button>
      </div>
      <div className="ui-calendar-grid" role="grid" aria-label={`${viewYear} 年 ${viewMonth + 1} 月`}>
        {WEEKDAYS.map((w) => (
          <span key={w} className="ui-calendar-weekday" aria-hidden="true">
            {w}
          </span>
        ))}
        {cells.map((c) => {
          if (c.outside) return <span key={c.iso} aria-hidden="true" />;
          const disabled = Boolean((minDate && c.iso < minDate) || (maxDate && c.iso > maxDate));
          const isSel = c.iso === selDate || c.iso === startDate || c.iso === endDate;
          const inRange = Boolean(startDate && endDate && c.iso > startDate && c.iso < endDate);
          return (
            <DayCell
              key={c.iso}
              day={c.day}
              selected={isSel}
              disabled={disabled}
              label={formatAccessibleDate(c.iso)}
              className={inRange ? "ui-day--in-range" : undefined}
              onSelect={() => onSelectDate(c.iso)}
            />
          );
        })}
      </div>
      {timeSection}
      {(onClear || footerExtra) && (
        <div className="ui-calendar-foot">
          {onClear ? (
            <Button variant="ghost" size="s" onClick={onClear}>
              {clearLabel}
            </Button>
          ) : (
            <span />
          )}
          {footerExtra}
        </div>
      )}
    </div>
  );
}

export interface DatePickerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  value?: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  size?: "s" | "m";
  name?: string;
  required?: boolean;
  clearable?: boolean;
  clearLabel?: string;
  includeTime?: boolean;
  defaultTime?: string;
  timeLabel?: string;
  confirmLabel?: string;
  formatDisplay?: (iso: string) => string;
  sheetOnTouch?: boolean;
  closeLabel?: string;
}

/** 日期選擇器 DatePicker：重用 DayCell 月曆網格，支援清除、原生必填驗證、可選時間、繁中日期顯示與手機底部面板。 */
export const DatePicker = forwardRef<HTMLButtonElement, DatePickerProps>(function DatePicker(
  {
    value,
    onChange,
    min,
    max,
    placeholder = "選擇日期",
    size = "m",
    name,
    required = false,
    clearable,
    clearLabel = "清除日期",
    includeTime = false,
    defaultTime = "00:00",
    timeLabel = "時間",
    confirmLabel = "確定",
    formatDisplay = formatDisplayDate,
    sheetOnTouch = true,
    closeLabel = "關閉",
    className,
    disabled,
    ...rest
  },
  ref,
) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const prevOpenRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timeInputId = useId();
  const canClear = clearable ?? !required;
  const showClear = canClear && Boolean(value) && !disabled;

  useEffect(() => {
    if (open && !prevOpenRef.current) setDraft(value ?? "");
    prevOpenRef.current = open;
  }, [open, value]);

  const handleClear = () => {
    setDraft("");
    onChange("");
    setOpen(false);
    triggerRef.current?.focus();
  };

  const draftParts = splitDateTime(draft, defaultTime);

  const handleConfirm = () => {
    if (draft) onChange(draft);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      {(name !== undefined || required) && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          className="ui-sr-only"
          name={name}
          required={required}
          disabled={disabled}
          value={value ?? ""}
          onChange={() => {}}
        />
      )}
      <div className="ui-datepicker-wrap">
        <button
          ref={mergeRefs(ref, triggerRef)}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-required={required || undefined}
          className={join(
            "ui-listselect-trigger ui-hit-ext",
            size === "s" && "ui-listselect-trigger--s",
            showClear && "ui-datepicker-trigger--clearable",
            className,
          )}
          onClick={() => !disabled && setOpen((p) => !p)}
          {...rest}
        >
          {value ? (
            <span className="ui-listselect-value">
              <span aria-hidden="true">{formatDisplay(value)}</span>
              <span className="ui-sr-only">{formatAccessibleDate(value)}</span>
            </span>
          ) : (
            <span className="ui-listselect-value ui-listselect-placeholder">{placeholder}</span>
          )}
          <span className="ui-listselect-caret" aria-hidden="true">
            <ChevronDownSvg />
          </span>
        </button>
        {showClear && (
          <button
            type="button"
            className="ui-search-clear ui-datepicker-clear ui-hit-ext"
            aria-label={clearLabel}
            onClick={(e) => {
              e.stopPropagation();
              handleClear();
            }}
          >
            <CloseSvg />
          </button>
        )}
      </div>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        role="dialog"
        sheetOnTouch={sheetOnTouch}
        sheetTitle={placeholder}
        closeLabel={closeLabel}
      >
        <CalendarGrid
          selected={includeTime ? draft : value}
          min={min}
          max={max}
          onClear={showClear ? handleClear : undefined}
          clearLabel={clearLabel}
          timeSection={
            includeTime ? (
              <div className="ui-datetime-times">
                <div className="ui-datetime-time-field">
                  <label htmlFor={timeInputId} className="ui-datetime-label">
                    {timeLabel}
                  </label>
                  <input
                    id={timeInputId}
                    type="time"
                    className="ui-input ui-time-input"
                    value={draftParts.time}
                    onChange={(e) => {
                      const t = e.target.value || defaultTime;
                      const date =
                        draftParts.date || formatIsoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
                      setDraft(combineDateTime(date, t, true));
                    }}
                  />
                </div>
              </div>
            ) : undefined
          }
          footerExtra={
            includeTime ? (
              <Button variant="primary" size="s" disabled={!draft} onClick={handleConfirm}>
                {confirmLabel}
              </Button>
            ) : undefined
          }
          onSelectDate={(iso) => {
            if (includeTime) {
              setDraft(combineDateTime(iso, draftParts.time, true));
            } else {
              onChange(iso);
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        />
      </Popover>
    </>
  );
});

export interface DateRangeValue {
  start?: string;
  end?: string;
}

export interface DateRangePickerProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  value?: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  size?: "s" | "m";
  name?: string;
  required?: boolean;
  clearable?: boolean;
  clearLabel?: string;
  includeTime?: boolean;
  onIncludeTimeChange?: (includeTime: boolean) => void;
  showTimeToggle?: boolean;
  showEndToggle?: boolean;
  defaultTime?: string;
  startTimeLabel?: string;
  endTimeLabel?: string;
  includeTimeLabel?: string;
  endDateLabel?: string;
  confirmLabel?: string;
  formatDisplay?: (iso: string) => string;
  sheetOnTouch?: boolean;
  closeLabel?: string;
}

/** 日期區間選擇器 DateRangePicker：支援起訖區間、可選結束日與包含時間切換、結束不早於開始自動對齊、清除與原生必填驗證。 */
export const DateRangePicker = forwardRef<HTMLButtonElement, DateRangePickerProps>(function DateRangePicker(
  {
    value,
    onChange,
    min,
    max,
    placeholder = "選擇日期區間",
    size = "m",
    name,
    required = false,
    clearable,
    clearLabel = "清除日期區間",
    includeTime: controlledIncludeTime,
    onIncludeTimeChange,
    showTimeToggle,
    showEndToggle = false,
    defaultTime = "00:00",
    startTimeLabel = "開始時間",
    endTimeLabel = "結束時間",
    includeTimeLabel = "包含時間",
    endDateLabel = "結束日期",
    confirmLabel = "確定",
    formatDisplay = formatDisplayDate,
    sheetOnTouch = true,
    closeLabel = "關閉",
    className,
    disabled,
    ...rest
  },
  ref,
) {
  const [open, setOpen] = useState(false);
  const inferredTime = Boolean(value?.start?.includes("T") || value?.end?.includes("T"));
  const [uncontrolledTime, setUncontrolledTime] = useState(inferredTime);
  const isTimeEnabled = controlledIncludeTime ?? uncontrolledTime;
  const hasTimeToggle = showTimeToggle ?? onIncludeTimeChange !== undefined;
  const isStructuredMode = isTimeEnabled || hasTimeToggle || showEndToggle;

  const [draftStart, setDraftStart] = useState<string | null>(null);
  const [draftEnd, setDraftEnd] = useState<string | null>(null);
  const [draftHasEnd, setDraftHasEnd] = useState<boolean>(!showEndToggle || Boolean(value?.end));
  const prevOpenRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const startTimeId = useId();
  const endTimeId = useId();

  const canClear = clearable ?? !required;
  const hasValue = Boolean(value?.start || value?.end);
  const showClear = canClear && hasValue && !disabled;

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      if (isStructuredMode) {
        setDraftStart(value?.start ?? null);
        setDraftEnd(value?.end ?? null);
        setDraftHasEnd(showEndToggle ? Boolean(value?.end) : true);
      } else {
        setDraftStart(null);
        setDraftEnd(null);
        setDraftHasEnd(true);
      }
    }
    prevOpenRef.current = open;
  }, [open, value?.start, value?.end, isStructuredMode, showEndToggle]);

  const closePopover = () => {
    setDraftStart(null);
    setDraftEnd(null);
    setOpen(false);
  };

  const handleClear = () => {
    setDraftStart(null);
    setDraftEnd(null);
    onChange({});
    setOpen(false);
    triggerRef.current?.focus();
  };

  const display =
    value?.start && value?.end
      ? `${formatDisplay(value.start)} ~ ${formatDisplay(value.end)}`
      : value?.start
        ? showEndToggle && !value?.end
          ? formatDisplay(value.start)
          : `${formatDisplay(value.start)} ~`
        : placeholder;

  const accessibleText =
    value?.start && value?.end
      ? `${formatAccessibleDate(value.start)} 至 ${formatAccessibleDate(value.end)}`
      : value?.start
        ? showEndToggle && !value?.end
          ? formatAccessibleDate(value.start)
          : `${formatAccessibleDate(value.start)} 起`
        : undefined;

  const startParts = splitDateTime(draftStart ?? undefined, defaultTime);
  const endParts = splitDateTime(draftEnd ?? undefined, defaultTime);
  const todayIso = formatIsoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

  const handleToggleTime = (next: boolean) => {
    if (controlledIncludeTime === undefined) setUncontrolledTime(next);
    onIncludeTimeChange?.(next);

    const nextDraftStart = draftStart ? combineDateTime(splitDateTime(draftStart, defaultTime).date, splitDateTime(draftStart, defaultTime).time, next) : null;
    const nextDraftEnd = draftEnd ? combineDateTime(splitDateTime(draftEnd, defaultTime).date, splitDateTime(draftEnd, defaultTime).time, next) : null;
    setDraftStart(nextDraftStart);
    setDraftEnd(nextDraftStart && nextDraftEnd && nextDraftEnd < nextDraftStart ? nextDraftStart : nextDraftEnd);
  };

  const handleToggleEnd = (next: boolean) => {
    setDraftHasEnd(next);
    if (!next) setDraftEnd(null);
  };

  const handleSelectDate = (iso: string) => {
    if (!isStructuredMode) {
      if (!draftStart) {
        setDraftStart(iso);
        return;
      }
      if (iso < draftStart) {
        onChange({ start: iso, end: draftStart });
      } else {
        onChange({ start: draftStart, end: iso });
      }
      setDraftStart(null);
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }

    if (!draftHasEnd) {
      setDraftStart(combineDateTime(iso, startParts.time, isTimeEnabled));
      setDraftEnd(null);
      return;
    }

    if (!draftStart || (draftStart && draftEnd)) {
      setDraftStart(combineDateTime(iso, startParts.time, isTimeEnabled));
      setDraftEnd(null);
      return;
    }

    const candidateEnd = combineDateTime(iso, endParts.time, isTimeEnabled);
    setDraftEnd(candidateEnd < draftStart ? draftStart : candidateEnd);
  };

  const handleConfirm = () => {
    if (!draftStart) {
      closePopover();
      return;
    }
    const finalEnd = draftHasEnd ? (draftEnd && draftEnd < draftStart ? draftStart : draftEnd ?? undefined) : undefined;
    onChange({ start: draftStart, end: finalEnd });
    setDraftStart(null);
    setDraftEnd(null);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const isRequiredFilled = showEndToggle ? Boolean(value?.start) : Boolean(value?.start && value?.end);

  return (
    <>
      {(name !== undefined || required) && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          className="ui-sr-only"
          name={name}
          required={required}
          disabled={disabled}
          value={isRequiredFilled ? `${value?.start ?? ""}${value?.end ? `~${value.end}` : ""}` : ""}
          onChange={() => {}}
        />
      )}
      <div className="ui-datepicker-wrap">
        <button
          ref={mergeRefs(ref, triggerRef)}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-required={required || undefined}
          className={join(
            "ui-listselect-trigger ui-hit-ext",
            size === "s" && "ui-listselect-trigger--s",
            showClear && "ui-datepicker-trigger--clearable",
            className,
          )}
          onClick={() => {
            if (disabled) return;
            if (open) closePopover();
            else setOpen(true);
          }}
          {...rest}
        >
          {accessibleText ? (
            <span className="ui-listselect-value">
              <span aria-hidden="true">{display}</span>
              <span className="ui-sr-only">{accessibleText}</span>
            </span>
          ) : (
            <span className="ui-listselect-value ui-listselect-placeholder">{placeholder}</span>
          )}
          <span className="ui-listselect-caret" aria-hidden="true">
            <ChevronDownSvg />
          </span>
        </button>
        {showClear && (
          <button
            type="button"
            className="ui-search-clear ui-datepicker-clear ui-hit-ext"
            aria-label={clearLabel}
            onClick={(e) => {
              e.stopPropagation();
              handleClear();
            }}
          >
            <CloseSvg />
          </button>
        )}
      </div>
      <Popover
        open={open}
        onClose={closePopover}
        anchorRef={triggerRef}
        role="dialog"
        sheetOnTouch={sheetOnTouch}
        sheetTitle={placeholder}
        closeLabel={closeLabel}
      >
        {(showEndToggle || hasTimeToggle) && (
          <div className="ui-datetime-toggles">
            {showEndToggle && (
              <Switch
                checked={draftHasEnd}
                onChange={(e) => handleToggleEnd(e.target.checked)}
                label={endDateLabel}
              />
            )}
            {hasTimeToggle && (
              <Switch
                checked={isTimeEnabled}
                onChange={(e) => handleToggleTime(e.target.checked)}
                label={includeTimeLabel}
              />
            )}
          </div>
        )}
        <CalendarGrid
          selected={isStructuredMode && !draftHasEnd ? (draftStart ?? undefined) : undefined}
          rangeStart={isStructuredMode ? (draftHasEnd ? (draftStart ?? undefined) : undefined) : (draftStart ?? value?.start)}
          rangeEnd={isStructuredMode ? (draftHasEnd ? (draftEnd ?? undefined) : undefined) : (draftStart ? undefined : value?.end)}
          min={min}
          max={max}
          onClear={showClear ? handleClear : undefined}
          clearLabel={clearLabel}
          timeSection={
            isTimeEnabled ? (
              <div className="ui-datetime-times">
                <div className="ui-datetime-time-field">
                  <label htmlFor={startTimeId} className="ui-datetime-label">
                    {draftHasEnd ? startTimeLabel : "時間"}
                  </label>
                  <input
                    id={startTimeId}
                    type="time"
                    className="ui-input ui-time-input"
                    value={startParts.time}
                    onChange={(e) => {
                      const t = e.target.value || defaultTime;
                      const nextStart = combineDateTime(startParts.date || todayIso, t, true);
                      setDraftStart(nextStart);
                      if (draftHasEnd && draftEnd && draftEnd < nextStart) {
                        setDraftEnd(nextStart);
                      }
                    }}
                  />
                </div>
                {draftHasEnd && (
                  <div className="ui-datetime-time-field">
                    <label htmlFor={endTimeId} className="ui-datetime-label">
                      {endTimeLabel}
                    </label>
                    <input
                      id={endTimeId}
                      type="time"
                      className="ui-input ui-time-input"
                      value={endParts.time}
                      onChange={(e) => {
                        const t = e.target.value || defaultTime;
                        const baseDate = endParts.date || startParts.date || todayIso;
                        const nextEnd = combineDateTime(baseDate, t, true);
                        setDraftEnd(draftStart && nextEnd < draftStart ? draftStart : nextEnd);
                      }}
                    />
                  </div>
                )}
              </div>
            ) : undefined
          }
          footerExtra={
            isStructuredMode ? (
              <Button variant="primary" size="s" disabled={!draftStart} onClick={handleConfirm}>
                {confirmLabel}
              </Button>
            ) : undefined
          }
          onSelectDate={handleSelectDate}
        />
      </Popover>
    </>
  );
});

export interface InlineRenameProps extends Omit<HTMLAttributes<HTMLButtonElement>, "onChange"> {
  value: string;
  onSave: (next: string) => void;
  onCancel?: () => void;
  editing?: boolean;
  defaultEditing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  triggerOn?: "click" | "doubleClick";
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
}

/** 行內改名 InlineRename：支援點擊切換或外部控制立即進入編輯（自動全選）、IME 組字防護、Enter 儲存、Esc 取消、失焦儲存且單次結束通知。 */
export const InlineRename = forwardRef<HTMLButtonElement, InlineRenameProps>(function InlineRename(
  {
    value,
    onSave,
    onCancel,
    editing: controlledEditing,
    defaultEditing = false,
    onEditingChange,
    triggerOn = "click",
    placeholder = "輸入名稱",
    maxLength,
    disabled = false,
    className,
    ...rest
  },
  ref,
) {
  const [uncontrolledEditing, setUncontrolledEditing] = useState(defaultEditing);
  const isEditing = controlledEditing ?? uncontrolledEditing;
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const composingRef = useRef(false);

  const setEditing = (next: boolean) => {
    if (controlledEditing === undefined) setUncontrolledEditing(next);
    onEditingChange?.(next);
  };

  useEffect(() => {
    if (!isEditing) setDraft(value);
  }, [value, isEditing]);

  useEffect(() => {
    if (isEditing) {
      doneRef.current = false;
      composingRef.current = false;
      setDraft(value);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isEditing]);

  const commit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    const trimmed = draft.trim();
    setEditing(false);
    if (trimmed && trimmed !== value) {
      onSave(trimmed);
    } else {
      setDraft(value);
      onCancel?.();
    }
  };

  const cancel = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setDraft(value);
    setEditing(false);
    onCancel?.();
  };

  if (isEditing) {
    return (
      <input
        ref={mergeRefs(ref as unknown as Ref<HTMLInputElement>, inputRef)}
        type="text"
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-label={rest["aria-label"] ?? placeholder}
        className={join("ui-input ui-inline-rename-input", className)}
        onChange={(e) => setDraft(e.target.value)}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          const isIme = e.nativeEvent.isComposing || e.keyCode === 229 || composingRef.current;
          if (isIme) return;
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          }
        }}
      />
    );
  }

  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      className={join("ui-inline-rename ui-hit-ext", className)}
      onClick={triggerOn === "click" && !disabled ? () => setEditing(true) : undefined}
      onDoubleClick={triggerOn === "doubleClick" && !disabled ? () => setEditing(true) : undefined}
      {...rest}
    >
      {value || placeholder}
    </button>
  );
});

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  sortable?: boolean;
  align?: "left" | "center" | "right";
  width?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, "onSelect"> {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T, index: number) => string;
  sortKey?: string;
  sortDir?: "asc" | "desc";
  onSortChange?: (key: string, dir: "asc" | "desc") => void;
  selectable?: boolean;
  selectedKeys?: string[];
  onSelectedKeysChange?: (keys: string[]) => void;
  stickyHeader?: boolean;
  loading?: boolean;
  loadingSlot?: ReactNode;
  emptySlot?: ReactNode;
  onRowClick?: (row: T) => void;
  selectAllLabel?: string;
  /** 單列勾選的無障礙名稱，傳入列序號（預設「選取列 N」） */
  selectRowLabel?: (index: number) => string;
}

/** 資料表 DataTable：支援欄位排序（th[aria-sort]）、列選取、sticky 表頭、載入與空狀態插槽。 */
function DataTableInner<T>(
  {
    columns,
    rows,
    getRowKey,
    sortKey,
    sortDir = "asc",
    onSortChange,
    selectable = false,
    selectedKeys = [],
    onSelectedKeysChange,
    stickyHeader = false,
    loading = false,
    loadingSlot,
    emptySlot,
    onRowClick,
    selectAllLabel = "全選列",
    selectRowLabel = (n) => `選取列 ${n}`,
    className,
    ...rest
  }: DataTableProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const rowKeys = useMemo(() => rows.map((r, i) => getRowKey(r, i)), [rows, getRowKey]);
  const allSelected = rowKeys.length > 0 && rowKeys.every((k) => selectedKeys.includes(k));
  const someSelected = rowKeys.some((k) => selectedKeys.includes(k)) && !allSelected;

  const toggleAll = () => {
    if (!onSelectedKeysChange) return;
    if (allSelected) onSelectedKeysChange([]);
    else onSelectedKeysChange(rowKeys);
  };

  const toggleRow = (key: string) => {
    if (!onSelectedKeysChange) return;
    if (selectedKeys.includes(key)) onSelectedKeysChange(selectedKeys.filter((k) => k !== key));
    else onSelectedKeysChange([...selectedKeys, key]);
  };

  const handleSort = (colKey: string) => {
    if (!onSortChange) return;
    const nextDir: "asc" | "desc" = sortKey === colKey && sortDir === "asc" ? "desc" : "asc";
    onSortChange(colKey, nextDir);
  };

  if (loading && loadingSlot) {
    return (
      <div ref={ref} className={join("ui-table-wrap", className)} {...rest}>
        {loadingSlot}
      </div>
    );
  }

  if (!loading && rows.length === 0 && emptySlot) {
    return (
      <div ref={ref} className={join("ui-table-wrap", className)} {...rest}>
        {emptySlot}
      </div>
    );
  }

  return (
    <div ref={ref} className={join("ui-table-wrap", stickyHeader && "ui-table--sticky", className)} {...rest}>
      <table className="ui-table">
        <thead>
          <tr>
            {selectable && (
              <th style={{ width: "2.5rem" }}>
                <input
                  type="checkbox"
                  aria-label={selectAllLabel}
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  className="ui-checkbox ui-hit-ext"
                  onChange={toggleAll}
                />
              </th>
            )}
            {columns.map((col) => {
              const isSorted = sortKey === col.key;
              const ariaSort = col.sortable ? (isSorted ? (sortDir === "asc" ? "ascending" : "descending") : "none") : undefined;
              return (
                <th key={col.key} aria-sort={ariaSort} style={{ textAlign: col.align, width: col.width }}>
                  {col.sortable ? (
                    <button type="button" className="ui-table-sort ui-hit-ext" onClick={() => handleSort(col.key)}>
                      <span>{col.header}</span>
                      <span aria-hidden="true">{isSorted ? (sortDir === "asc" ? "↑" : "↓") : "↕"}</span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => {
            const key = getRowKey(row, idx);
            const selected = selectable && selectedKeys.includes(key);
            return (
              <tr
                key={key}
                className={selected ? "ui-table-row--selected" : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {selectable && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={selectRowLabel(idx + 1)}
                      checked={selected}
                      className="ui-checkbox ui-hit-ext"
                      onChange={() => toggleRow(key)}
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td key={col.key} style={{ textAlign: col.align }}>
                    {col.render(row, idx)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const DataTable = forwardRef(DataTableInner) as <T>(
  props: DataTableProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;
