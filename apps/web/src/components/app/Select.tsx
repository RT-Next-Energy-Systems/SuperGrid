// 表單內的單選（design.md 7.2、ADR 0035、Issue #39）：全站唯一的下拉選單元件。
// 不用瀏覽器原生的 <select> 清單（Windows、iOS、Android 各有不同外觀，與 SuperGrid 的設計語言割裂）：
// 電腦與平板用開源的 shadcn/ui Select（Radix UI Select，MIT；components/ui/select.tsx），手機改成貼底的底部面板（標準 Popover + 清單）。
// 呼叫端 API 不變：children 仍寫 <option>，onChange 收到帶 target.value 的事件，所以頁面不用改。
// 鍵盤：Enter／空白／上下鍵開啟；上下鍵移動、Home／End、輸入文字跳到符合的項目、Enter 選取、Esc 關閉；
// 螢幕閱讀器：觸發鈕是 role="combobox"，清單是 role="listbox"。required 用隱藏的輸入框交給瀏覽器的表單驗證。
// 兩種尺寸：預設 36px，緊湊（size="sm"）32px；觸控裝置 ≥44px（index.css）。
import { Children, type ChangeEvent, type ReactElement, type ReactNode, type SelectHTMLAttributes, isValidElement, useId, useRef, useState } from "react";
import { Select as RSelect, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useDevice } from "../../lib/device";
import { G } from "./glyphs";
import { Popover } from "./Popover";

interface Opt {
  value: string;
  label: string;
  disabled: boolean;
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** 把 <option>（可包在 Fragment、陣列、<optgroup> 裡）攤平成選項清單。 */
function collect(children: ReactNode, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    if (el.type === "option") {
      const label = textOf(el.props.children);
      out.push({ value: String(el.props.value ?? label), label, disabled: Boolean(el.props.disabled) });
    } else if (el.props.children) collect(el.props.children, out);
  });
  return out;
}

export function Select({
  size = "md",
  bare = false,
  className = "",
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  required,
  id,
  name,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & {
  size?: "md" | "sm";
  /** 外觀由外層 CSS 決定（只有編輯器程式碼區塊的工具列用，那裡是 ProseMirror 節點視圖內的控制項，維持原生）。 */
  bare?: boolean;
}) {
  const [inner, setInner] = useState(String(defaultValue ?? ""));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const { isPhone } = useDevice();

  if (bare)
    return (
      <select {...rest} id={id} name={name} value={value} defaultValue={defaultValue} onChange={onChange} disabled={disabled} required={required} className={className}>
        {children}
      </select>
    );

  const options = collect(children);
  const current = value !== undefined ? String(value) : inner;
  const selected = options.find((o) => o.value === current);
  const ariaLabel = rest["aria-label"];

  function choose(v: string) {
    setOpen(false);
    trigger.current?.focus();
    if (v === current) return;
    if (value === undefined) setInner(v);
    // 讓 onChange 的寫法與原生 <select> 相同：e.target.value、e.currentTarget.value。
    const target = { value: v, name: name ?? "", id: id ?? "" };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  function openList() {
    if (disabled) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === current)));
    setOpen(true);
  }

  function step(from: number, dir: 1 | -1) {
    let i = from;
    for (let n = 0; n < options.length; n++) {
      i += dir;
      if (i < 0 || i >= options.length) return from;
      if (!options[i]!.disabled) return i;
    }
    return from;
  }

  if (!isPhone) {
    // Radix 的項目值不能是空字串：空值選項用占位值對應。
    const EMPTY = "__empty__";
    return (
      <div className={cn("relative w-fit min-w-0", className)} data-slot="select-wrapper">
        <RSelect value={current === "" ? EMPTY : current} disabled={disabled} name={name} onValueChange={(v) => choose(v === EMPTY ? "" : v)}>
          <SelectTrigger id={id} size={size === "sm" ? "sm" : "default"} aria-label={ariaLabel} aria-invalid={rest["aria-invalid"]}>
            <span className={cn("min-w-0 flex-1 truncate", !selected?.label && "text-muted-foreground")}>
              <SelectValue placeholder="—">{selected?.label || "—"}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value === "" ? EMPTY : o.value} disabled={o.disabled}>
                {o.label || "—"}
              </SelectItem>
            ))}
          </SelectContent>
        </RSelect>
        {required && <input tabIndex={-1} aria-hidden required value={current} onChange={() => {}} className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />}
      </div>
    );
  }

  return (
    <div className={cn("relative w-fit min-w-0", disabled && "opacity-50", className)} data-slot="select-wrapper">
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-invalid={rest["aria-invalid"]}
        disabled={disabled}
        data-size={size === "sm" ? "sm" : "default"}
        data-slot="select-trigger"
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (open) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openList();
          }
        }}
        className={cn(
          "ctl flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-transparent py-2 pr-9 pl-3 text-left text-sm shadow-xs outline-none transition-[color,box-shadow] data-[size=sm]:h-8 data-[size=sm]:py-1 dark:bg-foreground/5 dark:hover:bg-foreground/10",
          "hover:bg-accent/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed aria-invalid:border-destructive",
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected?.label && "text-muted-foreground")}>{selected?.label || "—"}</span>
      </button>
      <G.chevronDown className={cn("pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground opacity-60 transition-transform", open && "rotate-180")} aria-hidden="true" />
      {required && <input tabIndex={-1} aria-hidden required value={current} onChange={() => {}} name={name} className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />}
      <Popover
        anchor={trigger.current}
        open={open}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        width={Math.max(trigger.current?.offsetWidth ?? 0, 160)}
        label={ariaLabel ?? selected?.label ?? ""}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          list.current?.focus();
        }}
      >
        <ul
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          tabIndex={-1}
          ref={list}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => step(a, 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => step(a, -1));
            } else if (e.key === "Home") {
              e.preventDefault();
              setActive(step(-1, 1));
            } else if (e.key === "End") {
              e.preventDefault();
              setActive(step(options.length, -1));
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              const o = options[active];
              if (o && !o.disabled) choose(o.value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            } else if (e.key === "Tab") setOpen(false);
            else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
              // 輸入文字跳到開頭符合的項目（與原生 <select> 相同）。
              const now = Date.now();
              typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
              const hit = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(typed.current.text));
              if (hit >= 0) setActive(hit);
            }
          }}
          className="max-h-[min(320px,60dvh)] overflow-y-auto outline-none"
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === current}
              aria-disabled={o.disabled || undefined}
              ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
              onMouseEnter={() => !o.disabled && setActive(i)}
              onClick={() => !o.disabled && choose(o.value)}
              className={cn(
                "ctl ctl-row flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm pointer-coarse:h-(--control-h)",
                i === active && "bg-accent text-accent-foreground",
                o.disabled && "cursor-default opacity-50",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{o.label || "—"}</span>
              {o.value === current && <G.check size={16} aria-hidden className="text-muted-foreground" />}
            </li>
          ))}
        </ul>
      </Popover>
    </div>
  );
}
