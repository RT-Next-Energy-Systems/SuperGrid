"use client";
import { cloneElement, forwardRef, Fragment, isValidElement, useEffect, useId, useRef, useState, type CSSProperties, type HTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { join, mergeRefs } from "./platform";
import { CloseSvg, type Icon, useUI } from "./context";
import { Button } from "./primitives";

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
