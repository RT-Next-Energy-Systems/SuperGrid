// SuperGrid 共用的小元件。Badge、Progress、Skeleton、Field 的外觀來自 RTnexen UI Kit（docs/design-system/ui-kit，ADR 0055）。
import { type ReactNode, createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage, t, tx } from "../../i18n";
import type { ApiError } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { linkClick } from "../../lib/router";
import { Actions, Badge as KitBadge, Drawer as KitDrawer, Field as KitField, ProgressBar as KitProgressBar, StatusDot as KitStatusDot } from "@kit/UI";
import { ConfirmDialog } from "./ConfirmDialog";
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
  // RTnexen UI Kit 的 Badge；idle 對應 kit 的 neutral。
  return <KitBadge tone={tone === "idle" ? "neutral" : tone}>{children}</KitBadge>;
}

/** 狀態燈：RTnexen UI Kit 的 StatusDot（8px 圓點加文字，顏色之外一定有文字）。 */
export function StatusDot({ tone, children }: { tone: "idle" | "progress" | "ok" | "warn" | "danger"; children: string }) {
  return <KitStatusDot tone={tone} label={children} />;
}

export const PROJECT_STATUS_TONE = { planning: "idle", active: "progress", paused: "warn", done: "ok" } as const;

/** 進度條：RTnexen UI Kit 的 ProgressBar，旁邊一定有數字；逾期時用 kit 的 tone="danger"。 */
export function Progress({ done, total, overdue = false, label }: { done: number; total: number; overdue?: boolean; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-xs text-muted-foreground">{label}</span>
      <KitProgressBar value={pct} label={label} className="flex-1" tone={overdue ? "danger" : undefined} />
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
        <div key={i} className={`ui-skeleton ${height}`} />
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

/** 抽屜底部固定動作列的槽（UI Kit 0.11.3 的 Drawer footer）：slot 是 footer 內的容器，claim 讓抽屜知道要不要畫出 footer。 */
const DrawerFooterContext = createContext<{ slot: HTMLElement | null; claim: (on: boolean) => void } | null>(null);

/**
 * 抽屜的主要動作（建立、儲存、送出）：放進 kit 的 Drawer footer，永遠貼齊抽屜底端，不受 form／wrapper 層級影響（kit 0.11.3）。
 * 在抽屜裡的 <form> 內使用時，送出鈕要加 form="<form id>"（footer 在 form 之外）。不在抽屜裡時退回一般的貼底動作列。
 */
export function DrawerFooter({ children }: { children: ReactNode }) {
  const ctx = useContext(DrawerFooterContext);
  const claim = ctx?.claim;
  useLayoutEffect(() => {
    claim?.(true);
    return () => claim?.(false);
  }, [claim]);
  if (!ctx) return <Actions pinned="bottom">{children}</Actions>;
  return ctx.slot ? createPortal(<Actions>{children}</Actions>, ctx.slot) : null;
}

/**
 * 抽屜：用於檢視與編輯詳情（ADR 0055）：RTnexen UI Kit 的 Drawer（原生 dialog + showModal()），
 * 焦點鎖定、Esc、焦點還原、頂端讓出視窗按鈕（--ui-titlebar-h）、避開螢幕鍵盤、觸控右滑關閉都由 kit 處理。
 * 這裡只保留 SuperGrid 的需求：有未儲存的修改時關閉前先確認（beforeClose），以及讓內容把動作放進標題列（useDrawerHeaderSlot）。
 */
export function Drawer({ open, title, onClose, dirty = false, headerAction, children }: { open: boolean; title: string; onClose: () => void; /** 有未儲存的修改時，關閉前先確認。 */ dirty?: boolean; /** 標題列右側、關閉鈕左邊的動作（例如「前往專案」）。 */ headerAction?: ReactNode; children: ReactNode }) {
  const { isPhone, isTablet } = useDevice();
  const [asking, setAsking] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLSpanElement | null>(null);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  const [hasFooter, setHasFooter] = useState(false);
  const footerCtx = useMemo(() => ({ slot: footerSlot, claim: setHasFooter }), [footerSlot]);
  return (
    <>
      <KitDrawer
        open={open}
        title={title}
        onClose={onClose}
        // 有未儲存的修改時先不關，改問使用者；確認放棄才由下面的 ConfirmDialog 呼叫 onClose。
        beforeClose={dirty ? () => (setAsking(true), false) : undefined}
        closeLabel={t("task.close")}
        swipeToClose={isPhone || isTablet}
        // 巢狀抽屜（例如任務抽屜裡的範本管理）在 React 樹上是外層的子孫，觸控事件會沿 React 樹冒泡：
        // 不擋的話在內層滑動也會觸發外層的右滑關閉，外層一關就把內層卸載，看起來像「突然跳出」（#96）。
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        footer={hasFooter ? <div ref={setFooterSlot} /> : undefined}
        headerAction={
          <>
            {headerAction}
            <span ref={setHeaderSlot} className="contents" />
          </>
        }
      >
        <DrawerHeaderSlotContext.Provider value={headerSlot}>
          <DrawerFooterContext.Provider value={footerCtx}>{children}</DrawerFooterContext.Provider>
        </DrawerHeaderSlotContext.Provider>
      </KitDrawer>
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
    <KitField id={htmlFor} label={label} required={required} helper={hint}>
      {children}
    </KitField>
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
