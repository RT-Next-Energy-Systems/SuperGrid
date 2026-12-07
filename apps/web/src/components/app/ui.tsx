// SuperGrid 共用的小元件。Badge、Progress、Skeleton、Field 的外觀來自 RTnexen UI Kit（docs/design-system/ui-kit，ADR 0055）。
import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { errorMessage, t, tx } from "../../i18n";
import type { ApiError } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { linkClick } from "../../lib/router";
import { Badge as KitBadge, Drawer as KitDrawer, Field as KitField, ProgressBar as KitProgressBar } from "@kit/UI";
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

/** 進度條：RTnexen UI Kit 的 ProgressBar，旁邊一定有數字；逾期時進度條改危險色（index.css 的 [data-overdue]）。 */
export function Progress({ done, total, overdue = false, label }: { done: number; total: number; overdue?: boolean; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-xs text-muted-foreground">{label}</span>
      <KitProgressBar value={pct} label={label} className="flex-1" data-overdue={overdue ? "true" : undefined} />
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

/**
 * 抽屜：用於檢視與編輯詳情（ADR 0055）：RTnexen UI Kit 的 Drawer（原生 dialog + showModal()），
 * 焦點鎖定、Esc、焦點還原、頂端讓出視窗按鈕（--ui-titlebar-h）、避開螢幕鍵盤、觸控右滑關閉都由 kit 處理。
 * 這裡只保留 SuperGrid 的需求：有未儲存的修改時關閉前先確認（beforeClose），以及讓內容把動作放進標題列（useDrawerHeaderSlot）。
 */
export function Drawer({ open, title, onClose, dirty = false, headerAction, children }: { open: boolean; title: string; onClose: () => void; /** 有未儲存的修改時，關閉前先確認。 */ dirty?: boolean; /** 標題列右側、關閉鈕左邊的動作（例如「前往專案」）。 */ headerAction?: ReactNode; children: ReactNode }) {
  const { isPhone, isTablet } = useDevice();
  const [asking, setAsking] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLSpanElement | null>(null);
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
        headerAction={
          <>
            {headerAction}
            <span ref={setHeaderSlot} className="contents" />
          </>
        }
      >
        <DrawerHeaderSlotContext.Provider value={headerSlot}>{children}</DrawerHeaderSlotContext.Provider>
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
