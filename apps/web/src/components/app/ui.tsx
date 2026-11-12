// SuperGrid 共用的小元件（design.md 第 7、9 節）。顏色只用語意 token。
import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { errorMessage, t, tx } from "../../i18n";
import type { ApiError } from "../../lib/api";
import { linkClick } from "../../lib/router";
import { button } from "./styles";

export function Link({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a href={href} className={className} onClick={linkClick(href)} {...rest}>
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
  return <span className={`inline-flex h-5 items-center rounded-control px-1.5 text-caption whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

/** 進度條：高 6px，旁邊一定有數字（design.md 第 7 節）。 */
export function Progress({ done, total, overdue = false, label }: { done: number; total: number; overdue?: boolean; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-small text-secondary">{label}</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"
      >
        <div className={`h-full rounded-full ${overdue ? "bg-danger" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-12 shrink-0 text-right text-small text-secondary tabular-nums">
        {done}/{total}
      </span>
    </div>
  );
}

export function Skeleton({ rows = 5, height = "h-9" }: { rows?: number; height?: string }) {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`${height} rounded-control bg-subtle`} />
      ))}
    </div>
  );
}

export function ErrorText({ error }: { error: ApiError | null | undefined }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-small text-danger">
      {errorMessage(error)}
    </p>
  );
}

/** 載入失敗的整頁狀態：原因與下一步各一句。 */
export function LoadError({ error, httpStatus }: { error: ApiError; httpStatus?: number }) {
  return (
    <div role="alert" className="rounded-card border border-border bg-surface p-4 text-base text-secondary">
      {httpStatus === 404 ? t("error.not_found") : errorMessage(error)}
    </div>
  );
}

/** 抽屜：用於檢視與編輯詳情（design.md 第 7 節）。原生 dialog 提供焦點鎖定與 Esc。 */
export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-[560px] border-l border-border bg-surface p-0 text-primary shadow-[0_8px_24px_rgba(20,33,61,.12)] backdrop:bg-black/30"
    >
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <h2 className="truncate text-lead font-medium">{title}</h2>
        <button type="button" className={button.ghost} aria-label={t("task.close")} onClick={onClose}>
          <X size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </div>
      <div className="h-[calc(100dvh-48px)] overflow-y-auto p-4">{open ? children : null}</div>
    </dialog>
  );
}

export function Field({ label, children, hint, htmlFor }: { label: string; children: ReactNode; hint?: string; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-small text-secondary">
        {label}
      </label>
      {children}
      {hint && <p className="text-caption text-muted">{hint}</p>}
    </div>
  );
}

export function SectionCard({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-h2 font-medium">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function StatusText({ status }: { status: string }) {
  return <>{tx(`task.status.${status}`, status)}</>;
}
