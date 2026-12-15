"use client";
import { Children, cloneElement, forwardRef, isValidElement, useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactElement, type ReactNode } from "react";
import { join, mergeRefs, readTitlebarTopInset } from "./platform";
import { BackSvg, ChevronRightSvg, CloseSvg, type Icon, useUI } from "./context";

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

export interface SplitPaneProps extends HTMLAttributes<HTMLDivElement> {
  side: ReactNode;
  children: ReactNode;
  /** 何時改為上下單欄：phone（預設，< 768px）或 tablet（< 1024px 與手機／平板模式；只有電腦版左右兩欄） */
  stack?: "phone" | "tablet";
  /** 左欄寬度：default（`--ui-split-side-w` 16rem，分類／清單）或 wide（`--ui-split-side-w-wide` 24rem，左欄放編輯表單時）；上下排列時無作用 */
  sideWidth?: "default" | "wide";
}

/** 雙欄版面（左側樹狀/分類 + 右側主視圖）。 */
export const SplitPane = forwardRef<HTMLDivElement, SplitPaneProps>(function SplitPane({ side, children, stack = "phone", sideWidth = "default", className, ...rest }, ref) {
  return (
    <div ref={ref} className={join("ui-split", stack === "tablet" && "ui-split--stack-tablet", sideWidth === "wide" && "ui-split--wide", className)} {...rest}>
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
      {open && <div className={join("ui-collapse-body", variant === "group" && "ui-groupbody")}>{children}</div>}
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

/* ── geo / Landmark ───────────────────────────────────────────────────────── */

export interface GeoValues {
  /** 絕對定位：起點（`.ui-geo`，需在 `position: relative` 的容器內） */
  x?: number | string;
  y?: number | string;
  w?: number | string;
  h?: number | string;
  /** 欄模板（`.ui-geo-cols`），例 `"2rem 1fr 6rem"` */
  cols?: string;
  /** 縮排（`.ui-geo-indent`），數字視為 px */
  indent?: number | string;
  /** 系列色（`.ui-geo-series`），例 `"var(--ui-progress)"` */
  series?: string;
}

const geoPx = (v: number | string) => (typeof v === "number" ? `${v}px` : v);

/** 資料算出的位置／寬度／欄模板／縮排／系列色：只產生 `--ui-geo-*` 變數，樣式由 `.ui-geo*` 類別套用；使用方寫 `className="ui-geo" style={geo({...})}`，不寫 inline 版面屬性。 */
export function geo(v: GeoValues): CSSProperties {
  const o: Record<string, string> = {};
  if (v.x != null) o["--ui-geo-x"] = geoPx(v.x);
  if (v.y != null) o["--ui-geo-y"] = geoPx(v.y);
  if (v.w != null) o["--ui-geo-w"] = geoPx(v.w);
  if (v.h != null) o["--ui-geo-h"] = geoPx(v.h);
  if (v.cols != null) o["--ui-geo-cols"] = v.cols;
  if (v.indent != null) o["--ui-geo-indent"] = geoPx(v.indent);
  if (v.series != null) o["--ui-geo-series"] = v.series;
  return o as CSSProperties;
}

export interface LandmarkProps extends HTMLAttributes<HTMLElement> {
  /** 地標種類：`nav`（麵包屑、頁內分頁條）、`aside`（頁內側欄）、`header`（區塊標題列） */
  as: "nav" | "aside" | "header";
  /** 無障礙名稱（必填：同頁多個地標需可區分） */
  label: string;
}

/** 內容區語意地標（非頁面外殼；外殼仍用 AppShell）。`header` 為區塊標題列，不加 banner 地標語意。 */
export const Landmark = forwardRef<HTMLElement, LandmarkProps>(function Landmark({ as: Tag, label, children, ...rest }, ref) {
  return (
    <Tag ref={ref as never} aria-label={label} {...rest}>
      {children}
    </Tag>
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
