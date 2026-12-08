"use client";
import { forwardRef, Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type ForwardedRef, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { join, mergeRefs } from "./platform";
import { CheckSvg, ChevronDownSvg, CloseSvg, type Icon, type Option, useUI } from "./context";
import { Badge, Button, type ButtonProps, DayCell } from "./primitives";
import { Switch } from "./inputs";
import { findNextEnabledIndex } from "./navigation";
import { MenuItem, MenuSearch, MenuSeparator, Popover } from "./overlays";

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

function getLocalizedWeekdays(locale: string): string[] {
  if (/^zh\b/i.test(locale)) return WEEKDAYS;
  try {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
    // 2024-01-07 is a Sunday
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 7 + i)));
  } catch {
    return WEEKDAYS;
  }
}

function formatLocalizedMonthTitle(year: number, month: number, locale: string): string {
  if (/^zh\b/i.test(locale)) return `${year} 年 ${month + 1} 月`;
  try {
    return new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(new Date(year, month, 1));
  } catch {
    return `${year}/${String(month + 1).padStart(2, "0")}`;
  }
}

function formatAccessibleDate(iso: string, locale = "zh-Hant"): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const dateObj = new Date(parsed.year, parsed.month, parsed.day);
  let base: string;
  if (/^zh\b/i.test(locale)) {
    const wd = WEEKDAYS[dateObj.getDay()];
    base = `${parsed.year} 年 ${parsed.month + 1} 月 ${parsed.day} 日 星期${wd}`;
  } else {
    try {
      base = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(dateObj);
    } catch {
      base = iso.slice(0, 10);
    }
  }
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
  const { locale } = useUI();
  const weekdays = useMemo(() => getLocalizedWeekdays(locale), [locale]);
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
          {formatLocalizedMonthTitle(viewYear, viewMonth, locale)}
        </span>
        <Button variant="ghost" size="s" label="下個月" onClick={() => shiftMonth(1)}>
          ›
        </Button>
      </div>
      <div className="ui-calendar-grid" role="group" aria-label={formatLocalizedMonthTitle(viewYear, viewMonth, locale)}>
        {weekdays.map((w, idx) => (
          <span key={idx} className="ui-calendar-weekday" aria-hidden="true">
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
              label={formatAccessibleDate(c.iso, locale)}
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
