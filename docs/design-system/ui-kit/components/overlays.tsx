"use client";
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type DialogHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref, type RefObject, type TouchEvent } from "react";
import { FOCUSABLE_SELECTOR, getToasterConfig, getTopOpenModalId, join, lockBodyScroll, mergeRefs, readTitlebarTopInset, subscribeModalStack, subscribeToasterConfig, toasterConfig, updateToasterConfig, useAnimatedPresence, useDevice, useModalDialog, useSafeLayoutEffect, useVisualViewportInset } from "./platform";
import { CloseSvg, DEFAULT_UI_LABELS, type Icon, SearchSvg, useUI } from "./context";
import { Actions, Button } from "./primitives";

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
    window.visualViewport?.addEventListener("scroll", updatePosition);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updatePosition);
      ro.observe(anchorRef.current);
      if (popRef.current) ro.observe(popRef.current);
    }
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("scroll", updatePosition);
      ro?.disconnect();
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
    placeholder = "搜尋指令",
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
      // 最初版樣式無關閉鈕；只有不會自動消失的通知才給關閉鈕，避免無法關閉
      onDismiss={Number.isFinite(item.duration) && item.duration > 0 ? undefined : () => dismissToast(item.id)}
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
    placeholder = "搜尋",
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
