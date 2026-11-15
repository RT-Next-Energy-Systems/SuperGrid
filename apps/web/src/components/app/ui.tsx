// SuperGrid 共用的小元件（design.md 第 7、9 節）。顏色只用語意 token。
import { G } from "./glyphs";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { errorMessage, t, tx } from "../../i18n";
import type { ApiError } from "../../lib/api";
import { closeOnBackdrop } from "../../lib/dismiss";
import { useDialogPresence } from "../../lib/presence";
import { linkClick } from "../../lib/router";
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
  const tones = {
    idle: "bg-idle-soft text-idle",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
    danger: "bg-danger-soft text-danger",
  };
  return <span className={`inline-flex h-5 items-center rounded-md px-2 text-xs whitespace-nowrap ${tones[tone]}`}>{children}</span>;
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

/** 進度條：高 6px，旁邊一定有數字（design.md 第 7 節）。 */
export function Progress({ done, total, overdue = false, label }: { done: number; total: number; overdue?: boolean; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"
      >
        <div className={`h-full rounded-full ${overdue ? "bg-danger" : "bg-primary"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {done}/{total}
      </span>
    </div>
  );
}

export function Skeleton({ rows = 5, height = "h-9" }: { rows?: number; height?: string }) {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`${height} rounded-md bg-muted`} />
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

/** 載入失敗的整頁狀態：原因與下一步各一句。 */
export function LoadError({ error, httpStatus }: { error: ApiError; httpStatus?: number }) {
  return (
    <div role="alert" className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
      {httpStatus === 404 ? t("error.not_found") : errorMessage(error)}
    </div>
  );
}

/** 抽屜：用於檢視與編輯詳情（design.md 第 7 節）。原生 dialog 提供焦點鎖定與 Esc。 */
export function Drawer({ open, title, onClose, dirty = false, children }: { open: boolean; title: string; onClose: () => void; /** 有未儲存的修改時，關閉前先確認。 */ dirty?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);
  const requestClose = () => (dirty ? setAsking(true) : onClose());
  useDialogPresence(ref, open);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClick={(e) => closeOnBackdrop(e, requestClose)}
      aria-label={title}
      className="data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=closed]:fill-mode-forwards duration-(--sg-dur) m-0 ml-auto h-dvh max-h-dvh w-full max-w-[560px] border-l border-border bg-card p-0 pt-[calc(env(safe-area-inset-top)+var(--titlebar-h))] text-foreground shadow-lg backdrop:bg-black/30"
    >
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <h2 className="truncate text-base font-medium">{title}</h2>
        <button type="button" className={button.ghost} aria-label={t("task.close")} onClick={requestClose}>
          <G.close size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </div>
      <div className="h-[calc(100dvh-48px-env(safe-area-inset-top)-var(--titlebar-h))] overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]">{open ? children : null}</div>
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
    </dialog>
  );
}

export function Field({ label, children, hint, htmlFor, required = false }: { label: string; children: ReactNode; hint?: string; htmlFor?: string; required?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
        {required && <span aria-hidden className="ml-0.5 text-danger">*</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function SectionCard({ id, title, children, actions }: { id?: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-14 flex-col gap-3 rounded-md border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-medium">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function StatusText({ status }: { status: string }) {
  return <>{tx(`task.status.${status}`, status)}</>;
}
