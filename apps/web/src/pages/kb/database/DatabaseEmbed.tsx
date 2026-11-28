// 把資料庫的檢視嵌入頁面（KB-26）：Tiptap 區塊節點，只存資料庫 id 與檢視 id，內容在顯示時依目前使用者的權限載入。
// 沒有權限或資料庫已刪除時只顯示錯誤，不洩漏任何內容（KB-9）。
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { G } from "../../../components/app/glyphs";
import { Suspense, lazy, useState } from "react";
import { MenuItem, Popover } from "../../../components/app/Popover";
import { Skeleton } from "../../../components/app/ui";
import { t } from "../../../i18n";
import { useApi } from "../../../lib/use-api";

const DatabaseView = lazy(() => import("./DatabaseView").then((m) => ({ default: m.DatabaseView })));

interface Options { user: { id: string; name: string } }

function Embed({ node, updateAttributes, deleteNode, editor, extension }: ReactNodeViewProps) {
  const { user } = extension.options as Options;
  const databaseId = node.attrs.databaseId as string | null;
  return (
    <NodeViewWrapper className="my-3 rounded-lg border bg-card p-3" contentEditable={false} data-database-view="">
      {databaseId ? (
        <Suspense fallback={<Skeleton rows={3} height="h-8" />}>
          <DatabaseView embedded databaseId={databaseId} initialViewId={node.attrs.viewId as string | null} onViewChange={(viewId) => { if (editor.isEditable) updateAttributes({ viewId }); }} me={user} hrefFor={(id) => `/kb/${id}`} />
        </Suspense>
      ) : null}
      {editor.isEditable && (
        <button type="button" aria-label={t("db.embed.remove")} title={t("db.embed.remove")} onClick={() => deleteNode()} className="mt-2 inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent">
          <G.close size={14} aria-hidden /> {t("db.embed.remove")}
        </button>
      )}
    </NodeViewWrapper>
  );
}

export const DatabaseEmbed = Node.create<Options>({
  name: "databaseView",
  group: "block",
  atom: true,
  draggable: true,
  addOptions() {
    return { user: { id: "", name: "" } };
  },
  addAttributes() {
    return {
      databaseId: { default: null, parseHTML: (el) => el.getAttribute("data-database-id"), renderHTML: (attrs) => ({ "data-database-id": attrs.databaseId }) },
      viewId: { default: null, parseHTML: (el) => el.getAttribute("data-view-id"), renderHTML: (attrs) => (attrs.viewId ? { "data-view-id": attrs.viewId } : {}) },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-database-view]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-database-view": "" }, HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(Embed);
  },
});

/** 工具列按鈕按下後的資料庫選單。 */
export function DatabasePicker({ anchor, onPick, onClose }: { anchor: HTMLElement | null; onPick: (databaseId: string) => void; onClose: () => void }) {
  const { state } = useApi<{ databases: { id: string; title: string }[] }>("/kb/databases");
  const [q, setQ] = useState("");
  const list = state.status === "ready" ? state.data.databases.filter((d) => d.title.toLowerCase().includes(q.trim().toLowerCase())) : [];
  return (
    <Popover anchor={anchor} open onClose={onClose} width={260} label={t("db.embed.insert")}>
      <div className="flex flex-col gap-1 p-1">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("db.embed.search")} aria-label={t("db.embed.search")} className="h-8 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring" />
        {state.status === "loading" && <p className="px-2 py-1 text-xs text-muted-foreground">…</p>}
        {state.status === "ready" && list.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("db.embed.none")}</p>}
        {list.map((d) => (
          <MenuItem key={d.id} icon={<G.database size={16} />} onClick={() => { onPick(d.id); onClose(); }}>
            {d.title || t("kb.untitled")}
          </MenuItem>
        ))}
      </div>
    </Popover>
  );
}
