// 任務看板（TSK-7）：通用任務依狀態分欄；GitHub Issue 可依狀態（open／closed）或優先級分欄。
// 滑鼠拖曳卡片換欄；觸控裝置沒有 HTML5 拖曳，卡片上的狀態與優先級圖示是和清單同一個快速選單（PickerMenu）。唯讀成員不能拖。
import { type ReactNode, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { PriorityIcon, StatusIcon } from "../../components/app/icons";
import { PickerMenu, type PickerOption } from "../../components/app/PickerMenu";
import { EmptyState } from "../../components/app/StateView";
import { t } from "../../i18n";
import { DueBadge } from "../OverviewPage";
import type { WorkItem } from "./types";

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
  return (native ? (["todo", "in_progress", "done"] as const) : (["open", "closed"] as const)).map((s) => ({ key: s, label: t(`task.status.${s}`), icon: <StatusIcon status={s} /> }));
}

/** 卡片目前所在欄的鍵。 */
export function columnOf(item: WorkItem, group: BoardGroup): string {
  return group === "priority" ? (item.priority ?? "none") : item.status;
}

/** 拖到某一欄時要送出的修改。 */
export function moveChanges(group: BoardGroup, key: string): Record<string, unknown> {
  return group === "priority" ? { priority: key === "none" ? null : key } : { status: key };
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
}: {
  items: WorkItem[];
  native: boolean;
  group: BoardGroup;
  editable: boolean;
  statusOptions: PickerOption<WorkItem["status"]>[];
  priorityOptions: PickerOption<string>[];
  onOpen: (item: WorkItem) => void;
  onPatch: (item: WorkItem, changes: Record<string, unknown>) => void;
}) {
  const columns = boardColumns(native, group);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  return (
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]" data-testid="task-board">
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
            className={`flex min-h-32 flex-col gap-2 rounded-md border bg-muted/40 p-2 ${overKey === col.key ? "ring-2 ring-ring" : ""}`}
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
                className={`flex cursor-pointer flex-col gap-2 rounded-md border bg-card p-3 text-sm hover:border-foreground/30 ${dragId === item.id ? "opacity-50" : ""}`}
              >
                <div className="flex items-start gap-1">
                  {group === "priority" ? (
                    <PickerMenu label={t("task.status")} value={item.status} disabled={!editable} options={statusOptions} onSelect={(v) => onPatch(item, { status: v })}>
                      <StatusIcon status={item.status} />
                    </PickerMenu>
                  ) : (
                    <PickerMenu label={t("task.priority")} value={item.priority ?? "none"} disabled={!editable} options={priorityOptions} onSelect={(v) => onPatch(item, { priority: v === "none" ? null : v })}>
                      <PriorityIcon priority={item.priority} />
                    </PickerMenu>
                  )}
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
          </section>
        );
      })}
    </div>
  );
}
