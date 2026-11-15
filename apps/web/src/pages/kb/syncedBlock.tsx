// 同步區塊（KB-52、ADR 0033）：內容在獨立的 Yjs 房間（sync:<id>），任一處修改所有副本即時更新。
// 權限一律看來源頁：看不到來源頁的人只看到「無權限」；來源頁被刪除時顯示「來源已刪除」並可移除副本。
// 副本是巢狀的小編輯器，連到 sync:<id> 房間；節點本身只存 syncId。
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Node, mergeAttributes } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { useEffect, useMemo, useState } from "react";
import * as Y from "yjs";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { button } from "../../components/app/styles";
import { EmptyState } from "../../components/app/StateView";
import { Link } from "../../components/app/ui";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { useApi, useInterval } from "../../lib/use-api";

/** 單頁最多的同步區塊副本數（每個副本多一條房間連線，ADR 0033）。 */
export const MAX_SYNCED_PER_PAGE = 10;

type Meta = { status: "missing" } | { status: "forbidden" } | { status: "source_deleted" } | { status: "ok"; sourcePageId: string; sourceTitle: string; canEdit: boolean };

function collabUrl() {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/collab`;
}

function SyncedEditor({ syncId, canEdit }: { syncId: string; canEdit: boolean }) {
  const doc = useMemo(() => new Y.Doc(), [syncId]);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  useEffect(() => {
    const p = new HocuspocusProvider({ url: collabUrl(), name: `sync:${syncId}`, document: doc, token: "session" });
    setProvider(p);
    return () => {
      p.destroy();
      setProvider(null);
    };
  }, [syncId, doc]);
  const editor = useEditor(
    {
      editable: canEdit,
      extensions: [StarterKit.configure({ undoRedo: false }), TaskList, TaskItem.configure({ nested: true }), Collaboration.configure({ document: doc })],
      editorProps: { attributes: { class: "prose-kb min-h-8 focus:outline-none", "aria-label": t("kb.synced") } },
    },
    [provider],
  );
  useEffect(() => void editor?.setEditable(canEdit), [editor, canEdit]);
  return <EditorContent editor={editor} />;
}

function SyncedView({ node, editor, deleteNode }: ReactNodeViewProps) {
  const syncId = String(node.attrs.syncId ?? "");
  const { state, reload } = useApi<Meta>(`/kb/synced-blocks/${syncId}`);
  // 權限與來源頁的狀態會變：定期確認，失去權限時副本立刻只剩「無權限」。
  useInterval(() => void reload(), 15_000);
  const meta = state.status === "ready" ? state.data : null;
  const frame = "my-2 rounded-md border border-dashed border-border px-3 py-2";
  const remove = editor.isEditable && (
    <button type="button" className={button.sm.ghost} onClick={() => deleteNode()}>
      {t("kb.synced.remove")}
    </button>
  );
  let body: React.ReactNode;
  if (!meta) body = <p className="text-xs text-muted-foreground">…</p>;
  else if (meta.status === "forbidden")
    body = (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <G.lock size={14} aria-hidden />
        {t("kb.noPermission")}
      </p>
    );
  else if (meta.status === "source_deleted" || meta.status === "missing")
    body = (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="flex-1">{t(meta.status === "missing" ? "kb.synced.missing" : "kb.synced.sourceDeleted")}</span>
        {remove}
      </div>
    );
  else
    body = (
      <>
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <G.sync size={12} aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {t("kb.synced.from")}{" "}
            <Link href={`/kb/${meta.sourcePageId}`} className="underline">
              {meta.sourceTitle || t("kb.untitled")}
            </Link>
          </span>
          {remove}
        </div>
        <SyncedEditor syncId={syncId} canEdit={meta.canEdit && editor.isEditable} />
      </>
    );
  return (
    <NodeViewWrapper className={frame} data-drag-handle>
      <div contentEditable={false} suppressContentEditableWarning>
        {body}
      </div>
    </NodeViewWrapper>
  );
}

export const SyncedBlock = Node.create({
  name: "syncedBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { syncId: { default: "", parseHTML: (el) => el.getAttribute("data-sync-id") ?? "", renderHTML: (a) => ({ "data-sync-id": a.syncId }) } };
  },
  parseHTML() {
    return [{ tag: "div[data-synced-block]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-synced-block": "" }, HTMLAttributes)];
  },
  renderText() {
    return "";
  },
  addNodeView() {
    // 巢狀編輯器自己處理鍵盤與滑鼠事件，外層編輯器不要攔截。
    return ReactNodeViewRenderer(SyncedView, { stopEvent: () => true, ignoreMutation: () => true });
  },
});

/** 插入既有同步區塊：只列來源頁看得到的。 */
export function SyncedPicker({ anchor, onClose, onPick }: { anchor: HTMLElement | null; onClose: () => void; onPick: (id: string) => void }) {
  const { state } = useApi<{ blocks: { id: string; sourceTitle: string; createdAt: string }[] }>("/kb/synced-blocks");
  const blocks = state.status === "ready" ? state.data.blocks : [];
  return (
    <Popover anchor={anchor} open onClose={onClose} width={320} label={t("kb.synced.pick")}>
      <div className="flex flex-col gap-1 p-1">
        <h2 className="px-1 text-sm font-medium">{t("kb.synced.pick")}</h2>
        {state.status === "ready" && blocks.length === 0 && <EmptyState compact>{t("kb.synced.none")}</EmptyState>}
        <ul className="flex max-h-60 flex-col overflow-y-auto">
          {blocks.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => onPick(b.id)} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                <G.sync size={14} aria-hidden className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{b.sourceTitle || t("kb.untitled")}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(b.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Popover>
  );
}

export async function createSyncedBlock(pageId: string): Promise<string | null> {
  const res = await api<{ id: string }>("POST", `/kb/pages/${pageId}/synced-blocks`);
  return res.ok ? res.data.id : null;
}
