// 總覽各區塊共用的小元件與工具（ADR 0049）。ActivityList、DueBadge、itemHref 由 pages/OverviewPage.tsx 重新匯出，
// 專案頁與任務列表引用它們的路徑不變。
import { useCallback, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { PickerMenu } from "../../components/app/PickerMenu";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { Badge, Link, StatusDot } from "../../components/app/ui";
import { type ApiError, api } from "../../lib/api";
import { errorMessage, t, tx } from "../../i18n";
import { useDevice } from "../../lib/device";
import { daysUntil, formatDate, formatRelative } from "../../lib/format";
import { navigate, useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { optimisticPatch } from "../project/optimistic";
import type { Health, WorkItem } from "../project/types";
import { type Activity, type OverviewItem, SECTIONS, type Section } from "./types";

export function itemHref(item: { projectId: string; tab: string; id: string }) {
  return `/projects/${item.projectId}?tab=${item.tab}&item=${item.id}`;
}

export function DueBadge({ date }: { date: string | null }) {
  const days = daysUntil(date);
  if (days === null) return null;
  if (days < 0) return <Badge tone="danger">{t("project.overdue", { days: -days })}</Badge>;
  if (days === 0) return <Badge tone="warn">{t("project.dueToday")}</Badge>;
  return <span className="text-xs text-muted-foreground tabular-nums">{formatDate(date)}</span>;
}

function activityText(a: Activity) {
  const params = {
    title: a.title ?? "",
    // 指派給自己時不重複姓名（「A 將「X」指派給 A」→「指派給自己」）；shortcut: 以名稱比對，同名不同人會誤判，API 回傳 id 後改比 id。
    user: a.subjectUser && a.subjectUser === a.actor?.name ? t("activity.self") : (a.subjectUser ?? a.login ?? ""),
    status: `「${tx(`task.status.${a.to}`, a.to ?? "")}」`,
    login: a.login ?? "",
  };
  // 有「事件類型.動作」的專用字串就用它（例如里程碑的新增、完成、移除），否則用事件類型的通用字串。
  const generic = tx(`activity.${a.type}`, a.type, params);
  return a.to ? tx(`activity.${a.type}.${a.to}`, generic, params) : generic;
}

export function ActivityList({ items }: { items: Activity[] }) {
  return (
    <ul className="flex flex-col">
      {items.map((a) => {
        const body = (
          <>
            <span className="pt-0.5">
              <Avatar name={a.actor?.name ?? "?"} src={a.actor?.avatarUrl ?? null} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm">
                <span className="font-medium">{a.actor?.name ?? t("activity.someone")}</span> {activityText(a)}
              </span>
              <span className="text-xs text-muted-foreground">
                {a.projectName}
                <span> {formatRelative(a.createdAt)}</span>
                {a.via?.startsWith("ai:") && <span> · {t("activity.viaAi", { name: a.via.slice(3) })}</span>}
              </span>
            </div>
            {a.external && <G.external size={14} aria-hidden className="mt-1 shrink-0 text-muted-foreground" />}
          </>
        );
        const cls = "flex min-h-12 items-start gap-3 px-4 py-2.5 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
        return (
          <li key={a.id} className="border-b border-border last:border-b-0">
            {a.external ? (
              <a href={a.href} target="_blank" rel="noreferrer" className={cls}>
                {body}
              </a>
            ) : (
              <Link href={a.href} className={cls}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Stat({
  label,
  value,
  icon,
  tone = "default",
  active = false,
  onClick,
}: {
  label: string;
  value: number;
  icon?: React.ReactNode;
  tone?: "default" | "danger" | "warn";
  active?: boolean;
  onClick: () => void;
}) {
  const alert = value > 0 && (tone === "danger" || tone === "warn");
  const color = tone === "danger" && value > 0 ? "text-danger" : tone === "warn" && value > 0 ? "text-warn" : "text-foreground";
  const surface = active
    ? "border-selected bg-accent/60 ring-1 ring-selected/25"
    : tone === "danger" && value > 0
      ? "border-danger/35 bg-danger-soft/40 hover:border-danger/60"
      : tone === "warn" && value > 0
        ? "border-warn/35 bg-warn-soft/40 hover:border-warn/60"
        : "border-border bg-card hover:border-foreground/30";
  const iconCls = alert ? color : active ? "text-foreground" : "text-muted-foreground";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col gap-1.5 rounded-md border px-3.5 py-2.5 text-left transition-colors duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @2xl:px-4 @2xl:py-3 ${surface}`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
        {icon && <span className={`shrink-0 ${iconCls}`}>{icon}</span>}
      </span>
      <span className={`text-2xl font-semibold leading-none tabular-nums ${color}`}>{value}</span>
    </button>
  );
}

export function Panel({
  id,
  title,
  icon,
  count,
  tone = "default",
  action,
  children,
}: {
  id: string;
  title: string;
  icon?: React.ReactNode;
  count?: number;
  tone?: "default" | "warn";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const warn = tone === "warn";
  return (
    <section aria-labelledby={id} className={`flex min-w-0 flex-col overflow-clip rounded-card border bg-card [&_li:last-child]:rounded-b-md ${warn ? "border-warn/40" : ""}`}>
      <div className={`flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 ${warn ? "border-warn/30 bg-warn-soft/40" : ""}`}>
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span className={`shrink-0 ${warn ? "text-warn" : "text-muted-foreground"}`}>{icon}</span>}
          <h2 id={id} className="truncate text-sm font-medium">
            {title}
          </h2>
          {count !== undefined && (
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${warn ? "bg-warn-soft text-warn" : "bg-muted text-muted-foreground"}`}>{count}</span>
          )}
        </div>
        {action && <div className="flex max-w-full shrink-0 items-center">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** 面板右上的「全部」連結（只寫「全部」，上層標題已經說明是什麼，design.md 2.2）。 */
export function ViewAll({ href }: { href: string }) {
  return (
    <Link href={href} className="-m-2 inline-flex items-center justify-center p-2 text-xs text-muted-foreground hover:text-foreground touch-link">
      {t("overview.viewAll")}
    </Link>
  );
}

export const HEALTH_TONE = { on_track: "ok", at_risk: "warn", off_track: "danger" } as const;

/** 專案健康度：狀態燈加文字（顏色之外一定有文字）。 */
export function HealthDot({ health }: { health: Health }) {
  return <StatusDot tone={HEALTH_TONE[health]}>{t(`project.health.${health}`)}</StatusDot>;
}

const NATIVE_STATUSES = ["todo", "in_progress", "done"] as const;
const GITHUB_STATUSES = ["open", "in_review", "closed"] as const;
const PRIORITIES = [null, "low", "medium", "high", "urgent"] as const;

/**
 * 任務列：兩行（標題；專案與來源標籤），手機也顯示專案與來源（design.md 第 10 節：同列次要資訊最多三項）。
 * 手機模式保留左側狀態快改、將優先級轉為次要列圖示（避免兩顆 44px 觸控按鈕相鄰誤觸，並釋放標題寬度），到期日空值不佔寬（M10）。
 * 優先級與狀態可以直接改（樂觀更新，失敗回滾）；完成時給「復原」提示。
 */
export function TaskRow({ item: serverItem, today, onChanged, onOpen, showAssignees = false }: { item: OverviewItem; today: string; onChanged: () => Promise<void> | void; onOpen: (item: OverviewItem) => void; showAssignees?: boolean }) {
  const { isPhone } = useDevice();
  // 樂觀更新：先在畫面上生效，失敗回滾；重新載入完成後以伺服器資料為準。
  const [local, setLocal] = useState<Partial<WorkItem>>({});
  const item: OverviewItem = { ...serverItem, ...local };
  const overdue = item.dueDate !== null && item.dueDate < today && !item.isCompleted;
  const dueToday = item.dueDate !== null && item.dueDate === today && !item.isCompleted;
  const statuses = item.source === "native" ? NATIVE_STATUSES : GITHUB_STATUSES;

  const patch = useCallback(
    async (changes: Record<string, unknown>, undo?: Record<string, unknown>) => {
      const mine = optimisticPatch(changes);
      setLocal((prev) => ({ ...prev, ...mine }));
      const res = await api("PATCH", `/projects/${serverItem.projectId}/work-items/${serverItem.id}`, changes);
      if (!res.ok) {
        setLocal({});
        return void showToast({ tone: "error", message: errorMessage(res.error as ApiError) });
      }
      await onChanged();
      setLocal({});
      if (undo) {
        showToast({
          message: t("task.doneToast", { title: serverItem.title }),
          action: {
            label: t("toast.undo"),
            run: async () => {
              const back = await api("PATCH", `/projects/${serverItem.projectId}/work-items/${serverItem.id}`, undo);
              if (!back.ok) showToast({ tone: "error", message: errorMessage(back.error as ApiError) });
              await onChanged();
            },
          },
        });
      }
    },
    [serverItem.id, serverItem.projectId, serverItem.title, onChanged],
  );

  const sourceLabel = item.repo ? `${item.repo.displayName}${item.number ? `#${item.number}` : ""}` : t("overview.sourceNative");

  return (
    <li className="flex min-h-12 items-center gap-1.5 border-b border-border px-3 py-1.5 last:border-b-0 hover:bg-muted">
      {!isPhone && (
        <PickerMenu
          label={t("task.priority")}
          value={item.priority ?? "none"}
          options={PRIORITIES.map((p) => ({ value: (p ?? "none") as string, label: t(`task.priority.${p ?? "none"}`), icon: <PriorityIcon priority={p} /> }))}
          onSelect={(v) => void patch({ priority: v === "none" ? null : v })}
        >
          <PriorityIcon priority={item.priority} />
        </PickerMenu>
      )}
      <PickerMenu
        label={t("task.status")}
        value={item.status}
        options={statuses.map((st) => ({ value: st as WorkItem["status"], label: t(`task.status.${st}`), icon: <StatusIcon status={st} /> }))}
        onSelect={(v) => void patch({ status: v }, v === "done" || v === "closed" ? { status: serverItem.status } : undefined)}
      >
        <StatusIcon status={item.status} />
      </PickerMenu>
      <button type="button" onClick={() => onOpen(serverItem)} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 pl-0.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={`text-sm ${isPhone ? "line-clamp-2 font-medium" : "truncate"} ${item.isCompleted ? "font-normal text-muted-foreground line-through" : ""}`}>{item.title}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {isPhone && item.priority && (
              <span className="inline-flex shrink-0 items-center" title={t(`task.priority.${item.priority}`)}>
                <PriorityIcon priority={item.priority} />
              </span>
            )}
            <span className="truncate">{item.projectName}</span>
            {(!isPhone || item.repo) && <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-2xs">{sourceLabel}</span>}
          </span>
        </span>
        {showAssignees && item.assignees.length > 0 && (
          <span className="flex shrink-0 -space-x-1.5" title={item.assignees.map((a) => a.name).join("、")}>
            {item.assignees.slice(0, isPhone ? 2 : 3).map((a) => (
              <Avatar key={a.userId ?? a.githubLogin ?? a.name} name={a.name ?? "?"} src={a.avatarUrl} />
            ))}
          </span>
        )}
        {item.dueDate ? (
          <span className="shrink-0 text-right">
            {overdue || dueToday ? (
              <DueBadge date={item.dueDate} />
            ) : (
              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(item.dueDate)}</span>
            )}
          </span>
        ) : !isPhone ? (
          <span className="hidden w-14 shrink-0 @lg:block" />
        ) : null}
      </button>
    </li>
  );
}

// ---------- 顯示偏好與網址參數 ----------

const PREFS_KEY = "sg:overview-prefs";

/** 各區塊的顯示偏好（預設全開）；只記在這個瀏覽器，讀寫失敗（無痕、被封鎖）時照常顯示。 */
export function useOverviewPrefs() {
  const [hidden, setHidden] = useState<Set<Section>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "[]") as unknown;
      return new Set((Array.isArray(raw) ? raw : []).filter((s): s is Section => (SECTIONS as readonly string[]).includes(s)));
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback((section: Section) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify([...next]));
      } catch {
        /* 儲存失敗只影響下次開啟 */
      }
      return next;
    });
  }, []);
  return { shown: (s: Section) => !hidden.has(s), toggle };
}

/** 網址上的一個參數（篩選放網址，重新整理與分享連結都保留）；預設值不寫進網址。 */
export function useUrlParam<T extends string>(name: string, fallback: T, allowed?: readonly T[]): [T, (v: T) => void] {
  const search = useSearch();
  const raw = search.get(name);
  const value = (raw !== null && (!allowed || (allowed as readonly string[]).includes(raw)) ? raw : fallback) as T;
  const set = useCallback(
    (v: T) => {
      const next = new URLSearchParams(window.location.search);
      if (v === fallback) next.delete(name);
      else next.set(name, v);
      // 換篩選就回到第一頁。
      for (const p of ["taskPage", "projPage", "triagePage"]) next.delete(p);
      navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
    },
    [name, fallback],
  );
  return [value, set];
}
