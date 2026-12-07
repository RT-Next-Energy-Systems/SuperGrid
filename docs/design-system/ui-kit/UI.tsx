// RTnexen UI Kit：零外部相依的 React 介面元件庫（ui-kit/README.md）。
// 與 Solar Icons 互補：圖示可由呼叫端傳入 @solar-icons/react 的元件（icon={<CalendarIcon />}），內建基本 SVG 備援。
// 只依賴 React（>= 18）與同資料夾的 ui.css（不分層載入）；不綁定特定路由、狀態管理或 CSS 框架。
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useCallback,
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
  type TouchEvent,
} from "react";
import "./ui.css";

/** 圖示插槽：可傳 Solar 圖示元件（例如 <MagnifierIcon />）或任意 SVG；尺寸由 CSS 依元件決定，不必傳 size。 */
type Icon = ReactNode;

export interface Option<T extends string> {
  value: T;
  label: string;
  icon?: Icon;
  disabled?: boolean;
  tone?: "default" | "danger";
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

/** 偵測觸控裝置、data-ui-touch="true" 或窄螢幕 */
function useIsTouchOrNarrow(breakpoint = 640, elRef?: RefObject<HTMLElement | null>) {
  const [matched, setMatched] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => {
      const coarse = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
      const narrow = window.innerWidth < breakpoint;
      const forcedTouch = Boolean(
        elRef?.current?.closest?.('[data-ui-touch="true"]') ??
          document.querySelector('[data-ui-touch="true"]'),
      );
      setMatched(coarse || narrow || forcedTouch);
    };
    check();
    window.addEventListener("resize", check);
    const mq = window.matchMedia?.("(pointer: coarse)");
    mq?.addEventListener?.("change", check);
    return () => {
      window.removeEventListener("resize", check);
      mq?.removeEventListener?.("change", check);
    };
  }, [breakpoint, elRef]);

  return matched;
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

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!el.open && typeof el.showModal === "function") {
        el.showModal();
      }
      const unlock = lockBodyScroll();
      return () => {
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
      el.close();
    }
  }, [open]);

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

  return { dialogRef, handleCancel, handleClick };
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

  useLayoutEffect(() => {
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

/** 按鈕：variant 決定外觀，size 決定尺寸階層（S 28、M 36、L 40；觸控 S 32、M 40、L 48）。只有圖示時要給 label 當無障礙名稱。 */
export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "secondary" | "ghost" | "danger" | "danger-solid";
    size?: "s" | "m" | "l";
    icon?: Icon;
    label?: string;
  }
>(function Button({ variant = "secondary", size = "m", icon, label, children, className, type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={rest["aria-label"] ?? (children ? undefined : label)}
      className={join(
        "ui-btn ui-hit-ext",
        `ui-btn--${variant}`,
        size !== "m" && `ui-btn--${size}`,
        !children && "ui-btn--icon",
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

/** 開關鈕（例：「指派給我」）：次要小按鈕，開啟時實心選取。 */
export const ToggleButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
    pressed: boolean;
    onChange: (v: boolean) => void;
    icon?: Icon;
    children: ReactNode;
  }
>(function ToggleButton({ pressed, onChange, icon, children, className, onClick, type = "button", ...rest }, ref) {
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

/** 桌面版懸停與鍵盤焦點提示；觸控裝置自動隱藏。純圖示按鈕應搭配 Tooltip 使用。 */
export const Tooltip = forwardRef<
  HTMLSpanElement,
  HTMLAttributes<HTMLSpanElement> & {
    content: string;
    shortcut?: string;
    /** 強制顯示狀態（例如預覽或受控場景） */
    open?: boolean;
    children: ReactNode;
  }
>(function Tooltip({ content, shortcut, open, children, className, onMouseEnter, onMouseLeave, onFocus, onBlur, onKeyDown, ...rest }, ref) {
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
    let top = wr.top - tr.height - gap;
    if (top < 8) {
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

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} {...props} className={join("ui-input", className)} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} {...props} className={join("ui-textarea", className)} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ children, className, ...rest }, ref) {
  return (
    <select ref={ref} {...rest} className={join("ui-select", className)}>
      {children}
    </select>
  );
});

/** 頂列或頁內搜尋欄：含左側搜尋圖示、清除鈕與選填快捷鍵提示。 */
export const SearchInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
    value: string;
    onChange: (value: string) => void;
    onClear?: () => void;
    icon?: Icon;
    clearIcon?: Icon;
    clearLabel?: string;
    compact?: boolean;
  }
>(function SearchInput(
  {
    value,
    onChange,
    onClear,
    icon,
    clearIcon,
    clearLabel = "清除搜尋",
    compact = false,
    placeholder = "搜尋…",
    className,
    ...rest
  },
  ref,
) {
  return (
    <div className={join("ui-search", compact && "ui-search--compact", className)}>
      {icon && (
        <span className="ui-search-icon" aria-hidden="true">
          {icon}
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
          aria-label={clearLabel}
          onClick={() => (onClear ? onClear() : onChange(""))}
        >
          {clearIcon ?? <CloseSvg />}
        </button>
      )}
    </div>
  );
});

/** 表單欄位容器：統一處理標籤、必填星號、輔助說明與錯誤訊息。 */
export const Field = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    id?: string;
    label: string;
    required?: boolean;
    helper?: string;
    error?: string;
    children: ReactNode;
  }
>(function Field({ id, label, required, helper, error, children, className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-field", className)} {...rest}>
      <label htmlFor={id} className="ui-label">
        {label}
        {required && (
          <span className="ui-required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p className="ui-error-text" role="alert">
          {error}
        </p>
      ) : helper ? (
        <p className="ui-helper">{helper}</p>
      ) : null}
    </div>
  );
});

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }>(
  function Checkbox({ label, className, ...rest }, ref) {
    const input = <input ref={ref} type="checkbox" {...rest} className={join("ui-checkbox ui-hit-ext", className)} />;
    return label ? (
      <label className="ui-check-row">
        {input}
        <span>{label}</span>
      </label>
    ) : (
      input
    );
  },
);

export const Switch = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }>(
  function Switch({ label, className, ...rest }, ref) {
    const input = <input ref={ref} type="checkbox" role="switch" {...rest} className={join("ui-switch ui-hit-ext", className)} />;
    return label ? (
      <label className="ui-check-row">
        {input}
        <span>{label}</span>
      </label>
    ) : (
      input
    );
  },
);

export const Card = forwardRef<HTMLElement, HTMLAttributes<HTMLElement> & { children: ReactNode }>(function Card(
  { children, className, ...rest },
  ref,
) {
  return (
    <section ref={ref} className={join("ui-card", className)} {...rest}>
      {children}
    </section>
  );
});

/** 分頁（橫向）：選中是實心圓角，支援滑動指示器、roving tabindex 與左右／Home／End 鍵盤導覽。 */
export interface TabsProps<T extends string> extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  items: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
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

function TabsInner<T extends string>(
  { items, value, onChange, label, idPrefix, getPanelId, className, style, onKeyDown, ...rest }: TabsProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const autoPrefix = useId();
  const prefix = idPrefix ?? autoPrefix;
  const listRef = useRef<HTMLDivElement>(null);
  const indStyle = useSlidingIndicator(listRef, '[role="tab"][aria-selected="true"]', value, items.length);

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
      onChange(next.value);
      const btns = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      btns?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={mergeRefs(ref, listRef)}
      role="tablist"
      aria-label={label}
      className={join("ui-tabs", indStyle && "ui-tabs--animated", className)}
      style={{ ...indStyle, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {indStyle && <span className="ui-indicator" aria-hidden="true" />}
      {items.map((i) => {
        const selected = i.value === value;
        const panelId = getPanelId ? getPanelId(i.value) : `${prefix}-panel-${i.value}`;
        return (
          <button
            key={i.value}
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

/** 分組導覽（縱向）：選中與左側導覽相同（往右緣漸層 + 右緣實線）。群組標題不可點。 */
export const SideNav = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & {
    groups: { title: string; items: { href: string; label: string; icon?: Icon }[] }[];
    current: string;
    label: string;
  }
>(function SideNav({ groups, current, label, className, ...rest }, ref) {
  return (
    <nav ref={ref} aria-label={label} className={join("ui-sidenav", className)} {...rest}>
      {groups.map((g) => (
        <div key={g.title} className="ui-sidenav">
          <div className="ui-sidenav-title">{g.title}</div>
          {g.items.map((i) => (
            <a
              key={i.href}
              href={i.href}
              aria-current={i.href === current ? "page" : undefined}
              className={join("ui-navitem", i.href === current && "ui-nav-active")}
            >
              {i.icon}
              {i.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
});

/** 手機與平板的底部分頁膠囊（橫向）：圖示 24px，選中是實心膠囊。設 docked 可貼底並自動處理安全區。 */
export const BottomNav = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & {
    items: (Option<string> & { href: string; icon: Icon })[];
    current: string;
    label: string;
    docked?: boolean;
  }
>(function BottomNav({ items, current, label, docked = false, className, ...rest }, ref) {
  return (
    <nav ref={ref} aria-label={label} className={join(docked && "ui-bottomnav-dock", className)} {...rest}>
      <div className="ui-bottomnav">
        {items.map((i) => (
          <a
            key={i.value}
            href={i.href}
            aria-label={i.label}
            aria-current={i.value === current ? "page" : undefined}
            className={join("ui-bottomnav-item", i.value === current && "ui-selected")}
          >
            {i.icon}
          </a>
        ))}
      </div>
    </nav>
  );
});

/** 工具箱方格：圖示 22px＋文字。 */
export const ToolTile = forwardRef<
  HTMLAnchorElement,
  AnchorHTMLAttributes<HTMLAnchorElement> & {
    icon: Icon;
    label: string;
    href: string;
    active: boolean;
  }
>(function ToolTile({ icon, label, href, active, className, ...rest }, ref) {
  return (
    <a
      ref={ref}
      href={href}
      aria-current={active ? "page" : undefined}
      className={join("ui-tile", active && "ui-selected", className)}
      {...rest}
    >
      {icon}
      <span>{label}</span>
    </a>
  );
});

/** 日曆的日期格。 */
export const DayCell = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    day: number;
    selected: boolean;
    label: string;
    onSelect: () => void;
  }
>(function DayCell({ day, selected, label, onSelect, className, onClick, type = "button", ...rest }, ref) {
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

/** 標籤；selected 時表示目前視角（例：總覽的「團隊」）。 */
export const Badge = forwardRef<
  HTMLSpanElement,
  HTMLAttributes<HTMLSpanElement> & {
    icon?: Icon;
    selected?: boolean;
    tone?: "neutral" | "ok" | "warn" | "danger";
    children: ReactNode;
  }
>(function Badge({ icon, selected, tone = "neutral", children, className, ...rest }, ref) {
  return (
    <span ref={ref} className={join("ui-badge", tone !== "neutral" && `ui-badge--${tone}`, selected && "ui-selected", className)} {...rest}>
      {icon}
      {children}
    </span>
  );
});

/** 頭像：使用 Array.from 避免切斷 emoji／代理對；無圖片時標記 role="img" 讀出完整名稱，有圖片時由 img alt 負責。 */
export const Avatar = forwardRef<
  HTMLSpanElement,
  HTMLAttributes<HTMLSpanElement> & {
    src?: string;
    name: string;
    size?: "s" | "m" | "l";
  }
>(function Avatar({ src, name, size = "m", className, ...rest }, ref) {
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

/**
 * 頂列（patterns.md 第 2 節）：
 * 左側依序為「標題／麵包屑 → 搜尋 → 篩選／檢視切換」，右側 children 為「次要動作 → 最右唯一 Primary 動作」。
 * 同時提供 breadcrumbs 與 onBack 時，窄螢幕會自動將麵包屑摺疊為「返回上一層」按鈕。
 */
export const PageBar = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & {
    title: string;
    breadcrumbs?: { label: string; href?: string }[];
    breadcrumbLabel?: string;
    onBack?: () => void;
    backLabel?: string;
    backIcon?: Icon;
    search?: ReactNode;
    filters?: ReactNode;
    children?: ReactNode;
  }
>(function PageBar(
  {
    title,
    breadcrumbs,
    breadcrumbLabel = "麵包屑",
    onBack,
    backLabel = "返回上一層",
    backIcon,
    search,
    filters,
    children,
    className,
    ...rest
  },
  ref,
) {
  const hasBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
  return (
    <header
      ref={ref}
      className={join("ui-pagebar", hasBreadcrumbs && onBack && "ui-pagebar--has-back", className)}
      {...rest}
    >
      <div className="ui-pagebar-left">
        {onBack && (
          <Button
            variant="ghost"
            size="s"
            icon={backIcon ?? <BackSvg />}
            label={backLabel}
            className="ui-pagebar-back"
            onClick={onBack}
          />
        )}
        {hasBreadcrumbs && breadcrumbs && (
          <nav aria-label={breadcrumbLabel} className="ui-breadcrumbs">
            {breadcrumbs.map((b, idx) => (
              <span key={`${b.href ?? ""}-${b.label}-${idx}`} className="ui-breadcrumb-item">
                {idx > 0 && <span aria-hidden="true">/</span>}
                {b.href ? (
                  <a href={b.href} className="ui-hit-ext">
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
      {children && <div className="ui-pagebar-actions">{children}</div>}
    </header>
  );
});

/** 雙欄版面（左側樹狀/分類 + 右側主視圖）。 */
export const SplitPane = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { side: ReactNode; children: ReactNode }
>(function SplitPane({ side, children, className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-split", className)} {...rest}>
      <aside className="ui-split-side">{side}</aside>
      <div className="ui-split-main">{children}</div>
    </div>
  );
});

/** 按鈕列：依「危險 → 次要 → 主要」排（CSS 會把 .ui-btn--danger 推到最左），主要動作放最右（patterns.md 第 3 節）。 */
export const Actions = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & { children: ReactNode }>(function Actions(
  { children, className, ...rest },
  ref,
) {
  return (
    <div ref={ref} className={join("ui-actions", className)} {...rest}>
      {children}
    </div>
  );
});

/**
 * 摺疊群組：箭頭在左，點整列展開／收合；內容有縮排導線。
 * 受控：open 與 onToggle 由呼叫端管（收合狀態要記住時存 localStorage 或網址）。
 * variant="card" 時整組包成卡片。
 */
export const Collapsible = forwardRef<
  HTMLElement,
  HTMLAttributes<HTMLElement> & {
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
>(function Collapsible(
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

/** 空狀態：區分「尚無資料 (empty)」與「搜尋／篩選無結果 (no-results)」，動作最多一個。 */
export const EmptyState = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    children: ReactNode;
    action?: ReactNode;
    variant?: "empty" | "no-results";
  }
>(function EmptyState({ children, action, variant = "empty", className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-empty", className)} data-variant={variant} {...rest}>
      <p>{children}</p>
      {action}
    </div>
  );
});

export const Skeleton = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { width?: string; height?: string }
>(function Skeleton({ width = "100%", height = "1rem", className, style, ...rest }, ref) {
  return <div ref={ref} className={join("ui-skeleton", className)} aria-hidden="true" style={{ width, height, ...style }} {...rest} />;
});

export const Banner = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    tone?: "info" | "ok" | "warn" | "danger";
    icon?: Icon;
    action?: ReactNode;
    children: ReactNode;
  }
>(function Banner({ tone = "info", icon, action, children, className, ...rest }, ref) {
  return (
    <div ref={ref} role="status" className={join("ui-banner", `ui-banner--${tone}`, className)} {...rest}>
      {icon}
      <div className="ui-banner-body">{children}</div>
      {action}
    </div>
  );
});

export const LoadError = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { message: string; onRetry?: () => void; retryLabel?: string }
>(function LoadError({ message, onRetry, retryLabel = "重試", ...rest }, ref) {
  return (
    <EmptyState
      ref={ref}
      action={
        onRetry && (
          <Button variant="secondary" size="s" onClick={onRetry}>
            {retryLabel}
          </Button>
        )
      }
      {...rest}
    >
      {message}
    </EmptyState>
  );
});

export const Forbidden = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement> & { message?: string }>(
  function Forbidden({ message = "你沒有權限檢視此內容。", ...rest }, ref) {
    return (
      <EmptyState ref={ref} {...rest}>
        {message}
      </EmptyState>
    );
  },
);

export const ProgressBar = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { value: number; max?: number; label: string }
>(function ProgressBar({ value, max = 100, label, className, ...rest }, ref) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      ref={ref}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={join("ui-progress", className)}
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

/** 分頁器：支援按鈕版與連結版（getHref），並可顯示筆數範圍（total / pageSize）或單頁隱藏（hideWhenSingle）。 */
export const Pager = forwardRef<
  HTMLDivElement,
  Omit<HTMLAttributes<HTMLDivElement>, "onChange"> & {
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
>(function Pager(
  { page, totalPages, onChange, getHref, onNavigate, total, pageSize, hideWhenSingle = false, labels, className, ...rest },
  ref,
) {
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

  const renderLink = (targetPage: number, disabled: boolean, text: string) => (
    <a
      href={disabled ? undefined : getHref?.(targetPage)}
      aria-disabled={disabled ? "true" : undefined}
      tabIndex={disabled ? -1 : undefined}
      className="ui-btn ui-btn--secondary ui-btn--s ui-hit-ext"
      onClick={(e) => {
        if (disabled) {
          e.preventDefault();
          return;
        }
        onNavigate?.(targetPage, e);
        if (!e.defaultPrevented) {
          onChange(targetPage);
        }
      }}
    >
      {text}
    </a>
  );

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

export const BulkActionBar = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    count: number;
    onClear: () => void;
    labels?: BulkActionBarLabels;
    children: ReactNode;
  }
>(function BulkActionBar({ count, onClear, labels, children, className, ...rest }, ref) {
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

export const Dropzone = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & { active?: boolean; icon?: Icon; children: ReactNode }
>(function Dropzone({ active = false, icon, children, className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-dropzone", className)} data-active={active} {...rest}>
      {icon}
      <div>{children}</div>
    </div>
  );
});

export const MenuItem = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { icon?: Icon; danger?: boolean; children: ReactNode }
>(function MenuItem({ icon, danger, children, className, type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      role="menuitem"
      className={join("ui-menuitem ui-hit-ext", danger && "ui-menuitem--danger", className)}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export const MenuSeparator = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function MenuSeparator(
  { className, ...rest },
  ref,
) {
  return <div ref={ref} role="separator" className={join("ui-menusep", className)} {...rest} />;
});

/**
 * 浮層 Popover：
 * - 傳入 anchorRef 時自動依錨點計算位置，並依 visualViewport 避開螢幕鍵盤與邊緣翻轉
 * - 支援點外面關閉、Esc 關閉、關閉後還原焦點至錨點
 * - 支援 sheetOnTouch：於觸控裝置或窄螢幕（< breakpoint）改以 BottomSheet 呈現並鎖定背景捲動
 * - role="menu"（預設）時支援 MenuItem 方向鍵（ArrowUp / ArrowDown / Home / End）；非選單內容請傳 role="dialog" 或 role="region"
 */
export const Popover = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    open: boolean;
    onClose?: () => void;
    anchorRef?: RefObject<HTMLElement | null>;
    align?: "start" | "end";
    role?: "menu" | "dialog" | "region" | "listbox";
    sheetOnTouch?: boolean;
    sheetTitle?: string;
    breakpoint?: number;
    lockScroll?: boolean;
    children: ReactNode;
  }
>(function Popover(
  {
    open,
    onClose,
    anchorRef,
    align = "start",
    role = "menu",
    sheetOnTouch = false,
    sheetTitle = "選項",
    breakpoint = 640,
    lockScroll = false,
    children,
    className,
    style,
    onKeyDown,
    ...rest
  },
  ref,
) {
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);
  const isTouch = useIsTouchOrNarrow(breakpoint, anchorRef);
  const useSheet = sheetOnTouch && isTouch;
  const kbInset = useVisualViewportInset(open && !useSheet);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef?.current;
    const pop = popRef.current;
    if (!anchor || !pop) return;
    const ar = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewH = vv ? vv.height : window.innerHeight;
    const viewW = vv ? vv.width : window.innerWidth;
    const gap = 4;
    let top = ar.bottom + gap;
    if (top + pr.height > viewH - 8 && ar.top - gap - pr.height >= 8) {
      top = ar.top - gap - pr.height;
    }
    let left = align === "end" ? ar.right - pr.width : ar.left;
    left = Math.max(8, Math.min(left, viewW - pr.width - 8));
    setPos({ top: `${top}px`, left: `${left}px`, maxHeight: `${Math.max(120, viewH - 16)}px`, overflowY: "auto" });
  }, [anchorRef, align]);

  useLayoutEffect(() => {
    if (!open || useSheet || !anchorRef?.current) {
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
  }, [open, useSheet, anchorRef, updatePosition, kbInset]);

  useEffect(() => {
    if (!open || useSheet) return;

    const unlock = lockScroll ? lockBodyScroll() : undefined;

    if (role === "menu") {
      const first = popRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)');
      first?.focus();
    }

    const handlePointerDown = (e: globalThis.MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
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
  }, [open, useSheet, onClose, anchorRef, role, lockScroll]);

  if (!open) return null;

  if (useSheet) {
    return (
      <BottomSheet open={open} title={sheetTitle} onClose={() => onClose?.()}>
        <div ref={ref} role={role} className={className} {...rest}>
          {children}
        </div>
      </BottomSheet>
    );
  }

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
    <div
      ref={mergeRefs(ref, popRef)}
      role={role}
      className={join("ui-popover", anchorRef && "ui-popover--floating", className)}
      style={{ ...pos, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {children}
    </div>
  );
});

/**
 * 客製下拉選單 ListSelect（非原生 <select>）：
 * - 按鈕觸發加清單浮層，選中項顯示勾號
 * - 支援方向鍵、Home／End、輸入字母跳選、Esc 關閉並還原焦點
 * - 觸控裝置或窄螢幕預設改以 BottomSheet 呈現（sheetOnTouch）
 */
export interface ListSelectProps<T extends string> extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
  options: Option<T>[];
  value?: T;
  onChange: (value: T) => void;
  placeholder?: string;
  label?: string;
  sheetOnTouch?: boolean;
  breakpoint?: number;
}

function ListSelectInner<T extends string>(
  {
    options,
    value,
    onChange,
    placeholder = "請選擇…",
    label,
    sheetOnTouch = true,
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

  const selectedOpt = options.find((o) => o.value === value);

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
        if (opt && !opt.disabled && opt.label.toLowerCase().startsWith(q)) {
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
      <button
        ref={mergeRefs(ref, triggerRef)}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={rest["aria-label"] ?? label}
        disabled={disabled}
        className={join("ui-listselect-trigger", className)}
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
                <span>{opt.label}</span>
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

/** 通用對話框 Dialog（原生 <dialog>）：支援標題、說明、內容、頁尾插槽、Esc 關閉與焦點管理。 */
export const Dialog = forwardRef<
  HTMLDialogElement,
  Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> & {
    open: boolean;
    title: string;
    description?: string;
    footer?: ReactNode;
    closeIcon?: Icon;
    closeLabel?: string;
    closeOnBackdrop?: boolean;
    onClose: () => void;
    children?: ReactNode;
  }
>(function Dialog(
  {
    open,
    title,
    description,
    footer,
    closeIcon,
    closeLabel = "關閉",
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
  const titleId = useId();
  const descId = useId();
  const { dialogRef, handleCancel, handleClick } = useModalDialog(open, onClose, closeOnBackdrop);

  if (!open) return null;

  return (
    <dialog
      ref={mergeRefs(ref, dialogRef)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className={join("ui-dialog", className)}
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      {...rest}
    >
      <div className="ui-dialog-head">
        <h2 id={titleId} className="ui-dialog-title">
          {title}
        </h2>
        <Button variant="ghost" size="s" icon={closeIcon ?? <CloseSvg />} label={closeLabel} onClick={onClose} />
      </div>
      {description && (
        <p id={descId} className="ui-dialog-desc">
          {description}
        </p>
      )}
      {children && <div className="ui-dialog-body">{children}</div>}
      {footer && <div className="ui-dialog-footer">{footer}</div>}
    </dialog>
  );
});

/**
 * 確認對話框 ConfirmDialog（原生 <dialog>）：
 * - 破壞性確認（destructive=true）預設不允許點擊遮罩關閉（可透過 closeOnBackdrop 覆寫）
 * - 觸控或窄螢幕自動改為底部面板版面（確認在上、取消在下、全寬）
 */
export const ConfirmDialog = forwardRef<
  HTMLDialogElement,
  Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> & {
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
>(function ConfirmDialog(
  {
    open,
    title,
    description,
    confirmLabel = "確認",
    cancelLabel = "取消",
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
  const titleId = useId();
  const descId = useId();
  const allowBackdrop = closeOnBackdrop ?? !destructive;
  const { dialogRef, handleCancel, handleClick } = useModalDialog(open, onCancel, allowBackdrop);

  if (!open) return null;

  return (
    <dialog
      ref={mergeRefs(ref, dialogRef)}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={join("ui-dialog ui-dialog--confirm", className)}
      onCancel={handleCancel}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      {...rest}
    >
      <h2 id={titleId} className="ui-dialog-title">
        {title}
      </h2>
      <p id={descId} className="ui-dialog-desc">
        {description}
      </p>
      <Actions>
        <Button variant="secondary" disabled={loading} aria-label={closeLabel} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant={destructive ? "danger-solid" : "primary"} disabled={loading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </Actions>
    </dialog>
  );
});

/**
 * 側邊抽屜 Drawer（原生 <dialog>）：
 * - 支援 side="right" | "left"、headerAction、beforeClose 攔截、觸控滑動關閉
 * - 頂端自動讓出 var(--ui-titlebar-h, 0px) + safe-area-inset-top，底部避開螢幕鍵盤
 */
export const Drawer = forwardRef<
  HTMLDialogElement,
  Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> & {
    open: boolean;
    title: string;
    onClose: () => void;
    beforeClose?: () => boolean | Promise<boolean>;
    headerAction?: ReactNode;
    side?: "right" | "left";
    swipeToClose?: boolean;
    closeIcon?: Icon;
    closeLabel?: string;
    closeOnBackdrop?: boolean;
    children: ReactNode;
  }
>(function Drawer(
  {
    open,
    title,
    onClose,
    beforeClose,
    headerAction,
    side = "right",
    swipeToClose = true,
    closeIcon,
    closeLabel = "關閉",
    closeOnBackdrop = true,
    children,
    className,
    style,
    onCancel,
    onClick,
    onTouchStart,
    onTouchEnd,
    ...rest
  },
  ref,
) {
  const titleId = useId();
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const kbInset = useVisualViewportInset(open);

  const requestClose = useCallback(() => {
    if (!beforeClose) {
      onClose();
      return;
    }
    Promise.resolve(beforeClose()).then((ok) => {
      if (ok !== false) onClose();
    });
  }, [beforeClose, onClose]);

  const { dialogRef, handleCancel, handleClick } = useModalDialog(open, requestClose, closeOnBackdrop);

  if (!open) return null;

  const handleTouchStart = (e: TouchEvent<HTMLDialogElement>) => {
    onTouchStart?.(e);
    if (!swipeToClose) return;
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDialogElement>) => {
    onTouchEnd?.(e);
    if (!swipeToClose || !touchStartRef.current) return;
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
    <dialog
      ref={mergeRefs(ref, dialogRef)}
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
      {...rest}
    >
      <header className="ui-drawer-head">
        <h2 id={titleId} className="ui-drawer-title">
          {title}
        </h2>
        <div className="ui-drawer-head-actions">
          {headerAction}
          <Button variant="ghost" size="s" icon={closeIcon ?? <CloseSvg />} label={closeLabel} onClick={requestClose} />
        </div>
      </header>
      <div className="ui-drawer-body">{children}</div>
    </dialog>
  );
});

/** 底部面板 BottomSheet（原生 <dialog>）：手機與平板的選單／篩選／操作面板，支援安全區、鍵盤避讓與焦點管理。 */
export const BottomSheet = forwardRef<
  HTMLDialogElement,
  Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> & {
    open: boolean;
    title: string;
    onClose: () => void;
    closeOnBackdrop?: boolean;
    children: ReactNode;
  }
>(function BottomSheet({ open, title, onClose, closeOnBackdrop = true, children, className, style, onCancel, onClick, ...rest }, ref) {
  const titleId = useId();
  const kbInset = useVisualViewportInset(open);
  const { dialogRef, handleCancel, handleClick } = useModalDialog(open, onClose, closeOnBackdrop);

  if (!open) return null;

  return (
    <dialog
      ref={mergeRefs(ref, dialogRef)}
      aria-labelledby={titleId}
      className={join("ui-sheet", className)}
      style={{ "--ui-kb-inset": `${kbInset}px`, ...style } as CSSProperties}
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      {...rest}
    >
      <div className="ui-sheet-grabber" aria-hidden="true" />
      <h2 id={titleId} className="ui-sheet-title">
        {title}
      </h2>
      {children}
    </dialog>
  );
});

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

/**
 * 指令面板 CommandPalette（原生 <dialog>）：
 * - 支援 Ctrl/Cmd+K 快速開啟（enableShortcut 預設 true）
 * - 輸入框過濾（可自訂 filter）、分組清單、方向鍵／Home／End／Enter 導覽
 * - 手機與觸控裝置自動改為全高底部面板並避開螢幕鍵盤
 */
export const CommandPalette = forwardRef<
  HTMLDialogElement,
  Omit<DialogHTMLAttributes<HTMLDialogElement>, "open" | "onSelect"> & {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    items: CommandItem[];
    onSelect: (item: CommandItem) => void;
    filter?: (item: CommandItem, query: string) => boolean;
    placeholder?: string;
    emptyText?: string;
    closeLabel?: string;
    enableShortcut?: boolean;
    searchIcon?: Icon;
    closeIcon?: Icon;
  }
>(function CommandPalette(
  {
    open: controlledOpen,
    onOpenChange,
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
    ...rest
  },
  ref,
) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const kbInset = useVisualViewportInset(open);
  const { dialogRef, handleCancel, handleClick } = useModalDialog(open, () => setOpen(false), true);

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
      setQuery("");
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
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

  if (!open) return null;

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
      ref={mergeRefs(ref, dialogRef)}
      aria-label={placeholder}
      className={join("ui-cmd", className)}
      style={{ "--ui-kb-inset": `${kbInset}px`, ...style } as CSSProperties}
      onCancel={(e) => {
        onCancel?.(e);
        if (!e.defaultPrevented) handleCancel(e);
      }}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) handleClick(e);
      }}
      {...rest}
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
          <div className="ui-cmd-empty">{emptyText}</div>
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
    </dialog>
  );
});

/* ── 指令式 Toast 佇列 ────────────────────────────────────────────────────── */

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
}

let toastSeq = 0;
let toastQueue: ToastEntry[] = [];
const toastListeners = new Set<() => void>();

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

export function dismissToast(id?: string) {
  if (id === undefined) {
    if (toastQueue.length === 0) return;
    toastQueue = [];
  } else {
    const next = toastQueue.filter((t) => t.id !== id);
    if (next.length === toastQueue.length) return;
    toastQueue = next;
  }
  emitToasts();
}

/** 指令式呼叫 Toast，回傳 { id, dismiss }。搭配 <Toaster /> 自動管理佇列（最多同時 3 則、懸停暫停計時）。 */
export function toast(options: ToastOptions): { id: string; dismiss: () => void } {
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
      closeLabel={closeLabel}
      onMouseEnter={pauseTimer}
      onMouseLeave={startTimer}
      onFocus={pauseTimer}
      onBlur={startTimer}
    />
  );
}

/** Toast 堆疊容器：管理 toast() 佇列（最多 maxVisible 則，預設 3），亦相容手動傳入 children。 */
export const Toaster = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    maxVisible?: number;
    closeLabel?: string;
    children?: ReactNode;
  }
>(function Toaster({ maxVisible = 3, closeLabel = "關閉通知", children, className, ...rest }, ref) {
  const items = useSyncExternalStore(subscribeToasts, getToastSnapshot, getToastSnapshot);
  const visible = items.slice(-maxVisible);

  return (
    <div ref={ref} aria-live="polite" aria-atomic="false" className={join("ui-toaster", className)} {...rest}>
      {visible.map((item) => (
        <ManagedToastItem key={item.id} item={item} closeLabel={closeLabel} />
      ))}
      {children}
    </div>
  );
});

export const Toast = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement> & {
    message: string;
    tone?: "neutral" | "danger";
    actionLabel?: string;
    onAction?: () => void;
    onDismiss?: () => void;
    closeLabel?: string;
    closeIcon?: Icon;
  }
>(function Toast(
  { message, tone = "neutral", actionLabel, onAction, onDismiss, closeLabel = "關閉通知", closeIcon, className, ...rest },
  ref,
) {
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
            <Button variant="ghost" size="s" icon={closeIcon ?? <CloseSvg />} label={closeLabel} onClick={onDismiss} />
          )}
        </div>
      ) : null}
    </div>
  );
});
