// SuperGrid 共用的小元件（design.md 第 7、9 節）。顏色只用語意 token。
import { G } from "./glyphs";
import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { errorMessage, t, tx } from "../../i18n";
import type { ApiError } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { linkClick } from "../../lib/router";
import { keyboardInset, onVisibleAreaChange } from "../../lib/viewport";
import { Badge as ShadBadge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Progress as ShadProgress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton as ShadSkeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "./ConfirmDialog";
import { useDrawerSwipe } from "./SheetGrabber";
import { button } from "./styles";

export function Link({ href, className, children, onClick, ...rest }: { href: string; className?: string; children: ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const go = linkClick(href);
  return (
    <a
      href={href}
      className={className}
      {...rest}
      // 呼叫端的 onClick 先執行，之後仍走前端路由；不能讓它蓋掉路由，否則會整頁重新載入、狀態全部重置。
      onClick={(e) => {
        onClick?.(e);
        go(e);
      }}
    >
      {children}
    </a>
  );
}

export function Badge({ tone = "idle", children }: { tone?: "idle" | "ok" | "warn" | "danger"; children: ReactNode }) {
  // shadcn/ui 的 Badge；顏色是本專案的狀態語意（design.md 8.1），只用 token。
  const tones = { idle: "bg-idle-soft text-idle", ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger" };
  return (
    <ShadBadge variant="secondary" className={`h-5 rounded-md ${tones[tone]}`}>
      {children}
    </ShadBadge>
  );
}

/** 狀態燈（design.md 8.1）：8px 圓點加文字，間距 6px；顏色之外一定有文字。 */
export function StatusDot({ tone, children }: { tone: "idle" | "progress" | "ok" | "warn" | "danger"; children: ReactNode }) {
  const dot = { idle: "bg-idle", progress: "bg-progress", ok: "bg-ok", warn: "bg-warn", danger: "bg-danger" };
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className={`size-2 rounded-full ${dot[tone]}`} />
      {children}
    </span>
  );
}

export const PROJECT_STATUS_TONE = { planning: "idle", active: "progress", paused: "warn", done: "ok" } as const;

/** 進度條：shadcn/ui 的 Progress（Radix），高 6px，旁邊一定有數字（design.md 第 7 節）。 */
export function Progress({ done, total, overdue = false, label }: { done: number; total: number; overdue?: boolean; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-xs text-muted-foreground">{label}</span>
      <ShadProgress value={pct} aria-label={label} className={`h-1.5 flex-1 bg-border ${overdue ? "[&>div]:bg-danger" : ""}`} />
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {done}/{total}
      </span>
    </div>
  );
}

/** 載入超過這個時間才顯示骨架：短暫的請求不閃一下畫面（ux-guidelines、ADR 0044）。位置先佔著，顯示時不位移。 */
export const SKELETON_DELAY_MS = 400;

export function Skeleton({ rows = 5, height = "h-9" }: { rows?: number; height?: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <div aria-hidden className={`flex flex-col gap-2 ${shown ? "" : "invisible"}`}>
      {Array.from({ length: rows }, (_, i) => (
        <ShadSkeleton key={i} className={`${height} bg-muted`} />
      ))}
    </div>
  );
}

export function ErrorText({ error }: { error: ApiError | null | undefined }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-xs text-danger">
      {errorMessage(error)}
    </p>
  );
}

/** 載入失敗的狀態：原因一句，加「重試」。有 onRetry 就只重載這份資料；沒有就重新載入頁面。找不到（404）重試沒有用，不顯示。 */
export function LoadError({ error, httpStatus, onRetry }: { error: ApiError; httpStatus?: number; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">
      <span className="min-w-0 flex-1">{httpStatus === 404 ? t("error.not_found") : errorMessage(error)}</span>
      {httpStatus !== 404 && (
        <button type="button" className={button.sm.secondary} onClick={onRetry ?? (() => window.location.reload())}>
          {t("state.retry")}
        </button>
      )}
    </div>
  );
}

const DrawerHeaderSlotContext = createContext<HTMLElement | null>(null);

export function useDrawerHeaderSlot() {
  return useContext(DrawerHeaderSlotContext);
}

/** 抽屜：用於檢視與編輯詳情（design.md 第 7 節、display-modes.md D5、ADR 0045）：shadcn/ui 的 Sheet（Radix Dialog），焦點鎖定與 Esc 由 Radix 處理；開合走 data-motion="drawer"。 */
export function Drawer({ open, title, onClose, dirty = false, headerAction, children }: { open: boolean; title: string; onClose: () => void; /** 有未儲存的修改時，關閉前先確認。 */ dirty?: boolean; /** 標題列右側、關閉鈕左邊的動作（例如「前往專案」）。 */ headerAction?: ReactNode; children: ReactNode }) {
  const { isPhone, isTablet } = useDevice();
  const [asking, setAsking] = useState(false);
  const [inset, setInset] = useState(0);
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const sync = () => setInset(keyboardInset());
    sync();
    return onVisibleAreaChange(sync);
  }, [open]);
  const requestClose = () => (dirty ? setAsking(true) : onClose());
  const swipe = useDrawerSwipe(requestClose);
  const widthCls = isPhone ? "max-w-none border-l-0 pl-[env(safe-area-inset-left)]" : isTablet ? "max-w-130 border-l sm:max-w-130" : "max-w-140 border-l sm:max-w-140";
  return (
    <>
      <Sheet open={open} onOpenChange={(next) => !next && requestClose()}>
        <SheetContent
          side="right"
          showCloseButton={false}
          aria-describedby={undefined}
          {...(isPhone || isTablet ? swipe : {})}
          style={isPhone || isTablet ? { touchAction: "pan-y" } : undefined}
          className={`h-dvh w-full gap-0 border-border bg-card p-0 pt-[calc(env(safe-area-inset-top)+var(--titlebar-h))] pr-[env(safe-area-inset-right)] text-foreground ${widthCls}`}
        >
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
            <SheetTitle className="min-w-0 flex-1 truncate text-base font-medium">{title}</SheetTitle>
            {headerAction}
            <div ref={setHeaderSlot} className="contents" />
            <button type="button" className={button.ghost} aria-label={t("task.close")} onClick={requestClose}>
              <G.close size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
          <div
            style={inset > 0 ? { paddingBottom: inset + 16 } : undefined}
            className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]"
          >
            <DrawerHeaderSlotContext.Provider value={headerSlot}>
              {open ? children : null}
            </DrawerHeaderSlotContext.Provider>
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={asking}
        message={t("drawer.discardConfirm")}
        confirmLabel={t("drawer.discard")}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onClose();
        }}
      />
    </>
  );
}

export function Field({ label, children, hint, htmlFor, required = false }: { label: string; children: ReactNode; hint?: string; htmlFor?: string; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={htmlFor} className="w-fit text-xs font-normal text-muted-foreground">
        {label}
        {required && <span aria-hidden className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SectionCard({ id, title, children, actions }: { id?: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section id={id} className="flex min-w-0 scroll-mt-[calc(var(--pagebar-h,44px)+48px)] flex-col gap-3 rounded-card border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-medium">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function StatusText({ status }: { status: string }) {
  return <>{tx(`task.status.${status}`, status)}</>;
}
