// 任務看板（TSK-7）：通用任務依狀態分欄；GitHub Issue 可依狀態（open／closed）或優先級分欄。
// 滑鼠拖曳卡片換欄；觸控裝置沒有 HTML5 拖曳，卡片上的狀態與優先級圖示是和清單同一個快速選單（PickerMenu）。唯讀成員不能拖。
import { type ReactNode, useRef, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { button } from "../../components/app/styles";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { PickerMenu, type PickerOption } from "../../components/app/PickerMenu";
import { EmptyState } from "../../components/app/StateView";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { DueBadge } from "../OverviewPage";
import { RepoSelect } from "./RepoSelect";
import type { Repo, WorkItem } from "./types";

export type BoardGroup = "status" | "priority";

interface Column {
  key: string;
  label: string;
  icon: ReactNode;
}

export function boardColumns(native: boolean, group: BoardGroup): Column[] {
  if (group === "priority") {
    return (["urgent", "high", "medium", "low", null] as const).map((p) => ({ key: p ?? "none", label: t(`task.priority.${p ?? "none"}`), icon: <PriorityIcon priority={p} /> }));
  }
  return (native ? (["todo", "in_progress", "done"] as const) : (["open", "in_review", "closed"] as const)).map((s) => ({ key: s, label: t(`task.status.${s}`), icon: <StatusIcon status={s} /> }));
}

/** 卡片目前所在欄的鍵。 */
export function columnOf(item: WorkItem, group: BoardGroup): string {
  return group === "priority" ? (item.priority ?? "none") : item.status;
}

/** 拖到某一欄時要送出的修改。 */
export function moveChanges(group: BoardGroup, key: string): Record<string, unknown> {
  return group === "priority" ? { priority: key === "none" ? null : key } : { status: key };
}

/** 欄底的快速新增（TSK-7）：點「新增」變成單行輸入，Enter 送出、Esc 取消；多個 repo 的 GitHub Issue 要先選 repo。 */
function ColumnAdd({ label, native, repos, onAdd }: { label: string; native: boolean; repos: Repo[]; onAdd: (title: string, repoId?: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [repoId, setRepoId] = useState(repos.length === 1 ? repos[0]!.id : "");
  const [busy, setBusy] = useState(false);
  async function submit() {
    const text = title.trim();
    if (!text || busy || (!native && !repoId)) return;
    setBusy(true);
    try {
      await onAdd(text, native ? undefined : repoId);
      setTitle("");
    } catch {
      /* 錯誤由呼叫端以提示顯示；保留輸入讓使用者重試 */
    } finally {
      setBusy(false);
    }
  }
  if (!open)
    return (
      <button type="button" className={`${button.sm.ghost} w-full justify-start text-muted-foreground`} aria-label={t("task.board.addTo", { column: label })} onClick={() => setOpen(true)}>
        <G.add size={16} aria-hidden />
        {t("task.new")}
      </button>
    );
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
            setTitle("");
          }
        }}
        placeholder={t("task.board.addPlaceholder")}
        aria-label={t("task.board.addTo", { column: label })}
        maxLength={256}
        readOnly={busy}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
      />
      {!native && repos.length > 1 && (
        <RepoSelect repos={repos} value={repoId} onChange={setRepoId} />
      )}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || !title.trim() || (!native && !repoId)} className={button.sm.primary}>
          {t("task.create")}
        </button>
        <button
          type="button"
          className={button.sm.ghost}
          onClick={() => {
            setOpen(false);
            setTitle("");
          }}
        >
          {t("task.board.cancelAdd")}
        </button>
      </div>
    </form>
  );
}

export function TaskBoard({
  items,
  native,
  group,
  editable,
  statusOptions,
  priorityOptions,
  onOpen,
  onPatch,
  onQuickAdd,
  repos = [],
}: {
  items: WorkItem[];
  native: boolean;
  group: BoardGroup;
  editable: boolean;
  statusOptions: PickerOption<WorkItem["status"]>[];
  priorityOptions: PickerOption<string>[];
  onOpen: (item: WorkItem) => void;
  onPatch: (item: WorkItem, changes: Record<string, unknown>) => void;
  /** 欄底快速新增；groupKey 是欄的鍵（狀態或優先級）。沒有傳就不顯示新增鈕。 */
  onQuickAdd?: (groupKey: string, title: string, repoId?: string) => Promise<void>;
  /** GitHub Issue 可選的 repo（多個時才顯示選擇器）。 */
  repos?: Repo[];
}) {
  const { isPhone } = useDevice();
  const columns = boardColumns(native, group);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  // 手機一次只看得到一欄：捲動時記下目前貼齊的是第幾欄，底下顯示位置點，避免不知道旁邊還有別欄。
  const strip = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const onStripScroll = () => {
    const el = strip.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    const step = first.offsetWidth + 12;
    setPage(Math.min(columns.length - 1, Math.max(0, Math.round(el.scrollLeft / step))));
  };

  // 手勢只是捷徑（display-modes.md）：位置點也是按鈕，點了直接捲到那一欄。
  const goTo = (i: number) => {
    const el = strip.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (el && first) el.scrollTo({ left: i * (first.offsetWidth + 12), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <>
    <div
      ref={strip}
      onScroll={isPhone ? onStripScroll : undefined}
      className={
        isPhone
          ? "flex snap-x snap-mandatory scroll-px-1 gap-3 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch]"
          : "grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]"
      }
      data-testid="task-board"
    >
      {columns.map((col) => {
        const cards = items.filter((i) => columnOf(i, group) === col.key);
        return (
          <section
            key={col.key}
            aria-label={col.label}
            onDragOver={(e) => {
              if (!editable || !dragId) return;
              e.preventDefault();
              setOverKey(col.key);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverKey((k) => (k === col.key ? null : k));
            }}
            onDrop={(e) => {
              e.preventDefault();
              const item = items.find((i) => i.id === dragId);
              setDragId(null);
              setOverKey(null);
              if (item && editable && columnOf(item, group) !== col.key) onPatch(item, moveChanges(group, col.key));
            }}
            className={`flex min-h-32 flex-col gap-2 rounded-md border bg-muted/40 p-2 ${isPhone ? "w-[84%] max-w-80 shrink-0 snap-start" : ""} ${overKey === col.key ? "ring-2 ring-ring" : ""}`}
          >
            <header className="flex items-center gap-2 px-1 text-sm font-medium">
              <span className="inline-flex size-4 items-center justify-center">{col.icon}</span>
              <span>{col.label}</span>
              <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{cards.length}</span>
            </header>
            {cards.length === 0 && <EmptyState compact>{t("task.board.empty")}</EmptyState>}
            {cards.map((item) => (
              <article
                key={item.id}
                draggable={editable}
                onDragStart={(e) => {
                  setDragId(item.id);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", item.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverKey(null);
                }}
                onClick={() => onOpen(item)}
                className={`flex cursor-pointer flex-col gap-2 rounded-card border bg-card p-3 text-sm hover:border-foreground/30 ${dragId === item.id ? "opacity-50" : ""}`}
              >
                <div className="flex items-start gap-1">
                  {/* 觸控沒有拖曳：分欄依據的欄位（狀態或優先級）與另一個欄位都有快速選單，不開抽屜就能換欄。 */}
                  <PickerMenu label={t("task.status")} value={item.status} disabled={!editable} options={statusOptions} onSelect={(v) => onPatch(item, { status: v })}>
                    <StatusIcon status={item.status} />
                  </PickerMenu>
                  <PickerMenu label={t("task.priority")} value={item.priority ?? "none"} disabled={!editable} options={priorityOptions} onSelect={(v) => onPatch(item, { priority: v === "none" ? null : v })}>
                    <PriorityIcon priority={item.priority} />
                  </PickerMenu>
                  <span className={`min-w-0 flex-1 break-words py-1 font-medium ${item.isCompleted ? "text-muted-foreground line-through" : ""}`}>{item.title}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  {item.repo && (
                    <span className="truncate font-mono">
                      {item.repo.displayName}
                      {item.number ? `#${item.number}` : ""}
                    </span>
                  )}
                  <DueBadge date={item.dueDate} />
                  <span className="ml-auto flex -space-x-1">
                    {item.assignees.slice(0, 3).map((a) => (
                      <Avatar key={a.userId ?? a.githubLogin} name={a.name ?? "?"} src={a.avatarUrl} />
                    ))}
                  </span>
                </div>
              </article>
            ))}
            {editable && onQuickAdd && (native || repos.length > 0) && !(group === "status" && !native && col.key === "closed") && (
              <ColumnAdd label={col.label} native={native} repos={repos} onAdd={(title, repoId) => onQuickAdd(col.key, title, repoId)} />
            )}
          </section>
        );
      })}
    </div>
    {isPhone && columns.length > 1 && (
      <nav aria-label={t("task.board.columns")} className="sticky bottom-0 z-10 flex items-center justify-center bg-container" data-testid="board-pages">
        {columns.map((col, i) => (
          <button key={col.key} type="button" aria-label={col.label} aria-current={i === page ? "true" : undefined} onClick={() => goTo(i)} className="inline-flex items-center justify-center">
            <span className={`size-2 rounded-full ${i === page ? "bg-foreground" : "bg-border"}`} />
          </button>
        ))}
      </nav>
    )}
    </>
  );
}
