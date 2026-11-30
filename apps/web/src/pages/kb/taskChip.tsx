// 任務／Issue 晶片（TSK-8、KB-53）：頁面裡的即時狀態晶片，點了開啟任務抽屜；沒有權限的人只看到「無權限」。
// 晶片只存工作項 id；標題與狀態每 20 秒向 API 重新取得。頁面儲存時後端依晶片重算「引用」（kb_work_item_links）。
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { G } from "../../components/app/glyphs";
import { StatusIcon } from "../../components/app/icons";
import { Popover } from "../../components/app/Popover";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";

type Resolved = { id: string; status: "missing" } | { id: string; status: "forbidden" } | { id: string; status: "ok"; title: string; state: "todo" | "in_progress" | "done" | "open" | "in_review" | "closed"; isCompleted: boolean; projectId: string; tab: string };

// 同一頁的所有晶片共用一個 20 秒輪詢，合併成一個請求（API 一次最多 100 個 id）；新掛上的晶片在同一個 microtask 內合併後立即查詢。
type Listener = (task: Resolved) => void;
const POLL_MS = 20_000;
const BATCH = 100;
const listeners = new Map<string, Set<Listener>>();
let poller: ReturnType<typeof setInterval> | null = null;
let immediate: Set<string> | null = null;

function resolveTasks(ids: string[]) {
  for (let i = 0; i < ids.length; i += BATCH) {
    void api<{ items: Resolved[] }>("GET", `/kb/work-items/resolve?ids=${ids.slice(i, i + BATCH).join(",")}`).then((r) => {
      if (!r.ok) return;
      for (const item of r.data.items) for (const l of listeners.get(item.id) ?? []) l(item);
    });
  }
}

export function subscribeTask(id: string, listener: Listener) {
  let set = listeners.get(id);
  if (!set) listeners.set(id, (set = new Set()));
  set.add(listener);
  if (!immediate) {
    immediate = new Set();
    queueMicrotask(() => {
      const ids = [...immediate!];
      immediate = null;
      resolveTasks(ids);
    });
  }
  immediate.add(id);
  poller ??= setInterval(() => resolveTasks([...listeners.keys()]), POLL_MS);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(id);
    if (listeners.size === 0 && poller) {
      clearInterval(poller);
      poller = null;
    }
  };
}

function useTask(id: string) {
  const [task, setTask] = useState<Resolved | null>(null);
  useEffect(() => subscribeTask(id, setTask), [id]);
  return task;
}

function TaskChipView({ node }: ReactNodeViewProps) {
  const id = String(node.attrs.workItemId ?? "");
  const task = useTask(id);
  const chip = "mx-0.5 inline-flex max-w-full items-center gap-1 rounded-card border border-border bg-card px-1.5 py-0.5 align-baseline text-sm";
  if (!task) return <NodeViewWrapper as="span" className={`${chip} text-muted-foreground`}>…</NodeViewWrapper>;
  if (task.status === "forbidden")
    return (
      <NodeViewWrapper as="span" className={`${chip} text-muted-foreground`}>
        <G.lock size={12} aria-hidden />
        {t("kb.noPermission")}
      </NodeViewWrapper>
    );
  if (task.status === "missing")
    return (
      <NodeViewWrapper as="span" className={`${chip} text-muted-foreground`}>
        {t("kb.task.deleted")}
      </NodeViewWrapper>
    );
  return (
    <NodeViewWrapper as="span" className="inline">
      <button
        type="button"
        contentEditable={false}
        onClick={() => navigate(`/projects/${task.projectId}?tab=${task.tab}&item=${task.id}`)}
        className={`${chip} cursor-pointer hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
      >
        <StatusIcon status={task.state} />
        <span className={`min-w-0 truncate ${task.isCompleted ? "text-muted-foreground line-through" : ""}`}>{task.title}</span>
      </button>
    </NodeViewWrapper>
  );
}

export const TaskChip = Node.create({
  name: "taskChip",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { workItemId: { default: "", parseHTML: (el) => el.getAttribute("data-work-item-id") ?? "", renderHTML: (a) => ({ "data-work-item-id": a.workItemId }) } };
  },
  parseHTML() {
    return [{ tag: "span[data-task-chip]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-task-chip": "" }, HTMLAttributes), "任務"];
  },
  renderText() {
    return "任務";
  },
  addNodeView() {
    return ReactNodeViewRenderer(TaskChipView, { as: "span" });
  },
});

interface Found {
  id: string;
  title: string;
  isCompleted: boolean;
  projectName: string;
}

/** 搜尋所有看得到的任務（含他人與已完成，OVR-5）並選一個插入晶片。 */
export function TaskPicker({ anchor, onClose, onPick }: { anchor: HTMLElement | null; onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Found[]>([]);
  useEffect(() => {
    if (!q.trim()) return setItems([]);
    let stale = false;
    const timer = setTimeout(() => void api<{ tasks: Found[] }>("GET", `/search?q=${encodeURIComponent(q.trim())}`).then((r) => !stale && r.ok && setItems(r.data.tasks)), 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);
  return (
    <Popover anchor={anchor} open onClose={onClose} width={320} label={t("kb.task.pick")}>
      <div className="flex flex-col gap-1 p-1">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("kb.task.search")} aria-label={t("kb.task.search")} className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <ul className="flex max-h-60 flex-col overflow-y-auto" aria-label={t("kb.task.pick")}>
          {items.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => onPick(i.id)} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                <G.task size={16} aria-hidden className="shrink-0 text-muted-foreground" />
                <span className={`min-w-0 flex-1 truncate ${i.isCompleted ? "text-muted-foreground line-through" : ""}`}>{i.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{i.projectName}</span>
              </button>
            </li>
          ))}
          {q.trim() && items.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">{t("palette.noResults")}</li>}
        </ul>
      </div>
    </Popover>
  );
}
