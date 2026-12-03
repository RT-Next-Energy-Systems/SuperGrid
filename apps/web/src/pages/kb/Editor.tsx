// 知識庫編輯器（KB-1、KB-3、KB-4、KB-11、KB-13、design.md 8.5）：Tiptap + Yjs + Hocuspocus。
// 編輯區單行寬度上限 760px；離線時修改保存在 IndexedDB，重新連線後自動同步。
import type { Editor } from "@tiptap/core";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Collaboration } from "@tiptap/extension-collaboration";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Details, DetailsContent } from "@tiptap/extension-details";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { navigate } from "../../lib/router";
import { notifyTreeChanged } from "../../lib/tree-events";
import { BlockHandle } from "./BlockHandle";
import { Callout, NotionBlockquote, NotionCodeBlock, NotionKeys, TableOfContents } from "./blocks";
import { MathBlock, MathInline } from "./technical";
import { BgColor, BlockId, Column, Columns, TextColor, ToggleSummary, revealLinkedBlock } from "./layout";
import { BubbleToolbar } from "./BubbleToolbar";
import { DatabaseEmbed, DatabasePicker } from "./database/DatabaseEmbed";
import { ProjectTasksEmbed, ProjectTasksPicker } from "./ProjectTasksEmbed";
import type { ViewType } from "./database/types";
import { SlashCommand, type SlashContext } from "./SlashCommand";
import { uploadFile, uploadImage } from "./images";
import { Bookmark, Embed, FileBlock } from "./media";
import { MAX_SYNCED_PER_PAGE, SyncedBlock, SyncedPicker, createSyncedBlock } from "./syncedBlock";
import { TaskChip, TaskPicker } from "./taskChip";
import { PageMention } from "./PageMention";
import { collabUrl } from "../../lib/collab";

const COLORS = ["var(--lane-2)", "var(--lane-3)", "var(--lane-4)", "var(--lane-5)", "var(--lane-6)"];

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

type Status = "connecting" | "connected" | "disconnected";

/** 在線成員與連線狀態：由頁面頂列顯示（編輯區上方不再有工具列）。 */
export interface EditorPresence {
  online: { name: string; color: string }[];
  connected: boolean;
}

export function KbEditor({ pageId, roomId = pageId, user, canEdit, spaceId, canCreatePage = false, hrefFor = (id: string) => `/kb/${id}`, onEmptyChange, onPresence, editorRef }: { /** 讓頁面選單取得編輯器內容（匯出 Markdown，KB-42）。 */ editorRef?: { current: Editor | null }; pageId: string; /** 協作房間用的頁面 id；雙向同步的連結頁面（KB-54）連到來源頁的房間，其餘就是 pageId。 */ roomId?: string; user: { id: string; name: string }; canEdit: boolean; spaceId?: string; /** 目前頁面可以有子頁面（資料庫的列不行）。 */ canCreatePage?: boolean; /** 新頁面的網址（專案知識庫與團隊知識庫不同）。 */ hrefFor?: (id: string) => string; /** 內容同步完成後，回報頁面是否是空的（空白頁可轉成資料庫，KB-37）。 */ onEmptyChange?: (empty: boolean) => void; /** 在線成員與連線狀態有變時回報。 */ onPresence?: (p: EditorPresence) => void }) {
  const doc = useMemo(() => new Y.Doc(), [roomId]);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(canEdit ? null : "no_permission");
  useEffect(() => {
    setReadOnlyReason((prev) => (canEdit ? (prev === "no_permission" ? null : prev) : (prev ?? "no_permission")));
  }, [canEdit]);
  const liveEditorRef = useRef<Editor | null>(null);
  const [uploadError, setUploadError] = useState(false);
  const [synced, setSynced] = useState(false);
  const [online, setOnline] = useState<{ name: string; color: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachInput = useRef<HTMLInputElement>(null);
  const [dbPickerAnchor, setDbPickerAnchor] = useState<HTMLElement | null>(null);
  const [projectTasksPickerAnchor, setProjectTasksPickerAnchor] = useState<HTMLElement | null>(null);
  const [taskPickerAnchor, setTaskPickerAnchor] = useState<HTMLElement | null>(null);
  const [syncedPickerAnchor, setSyncedPickerAnchor] = useState<HTMLElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);

  // 「/」選單與快速鍵用的動作；放在 ref 裡，編輯器不必因為它們改變而重建。
  const slashCtx = useRef<SlashContext>({ canCreatePage, pickImage() {}, pickFile() {}, openDatabasePicker() {}, openProjectTasksPicker() {}, openTaskPicker() {}, createSyncedBlock() {}, openSyncedPicker() {}, async createSubpage() { return null; }, async createInlineDatabase() { return null; } });
  slashCtx.current = {
    canCreatePage: canCreatePage && Boolean(spaceId),
    pickImage: () => fileInput.current?.click(),
    pickFile: () => attachInput.current?.click(),
    openDatabasePicker: () => setDbPickerAnchor(wrapRef.current),
    openProjectTasksPicker: () => setProjectTasksPickerAnchor(wrapRef.current),
    openTaskPicker: () => setTaskPickerAnchor(wrapRef.current),
    openSyncedPicker: () => setSyncedPickerAnchor(wrapRef.current),
    createSyncedBlock: () => void insertSynced(null),
    async createSubpage() {
      if (!spaceId) return null;
      const res = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/pages`, { title: "", parentId: pageId });
      if (!res.ok) return null;
      notifyTreeChanged();
      return res.data.id;
    },
    async createInlineDatabase(type: ViewType) {
      if (!spaceId) return null;
      const made = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/databases`, { title: "", parentId: pageId });
      if (!made.ok) return null;
      const meta = await api<{ properties: { id: string; type: string }[]; views: { id: string }[] }>("GET", `/kb/databases/${made.data.id}`);
      if (!meta.ok) return null;
      let config: Record<string, unknown> = {};
      if (type === "board") {
        const tags = meta.data.properties.find((p) => p.type === "multi_select");
        if (tags) config = { group: { propertyId: tags.id, sort: "manual", hideEmpty: false, hiddenGroups: [] } };
      } else if (type === "calendar" || type === "timeline") {
        const date = await api<{ id: string }>("POST", `/kb/databases/${made.data.id}/properties`, { name: "日期", type: "date" });
        if (date.ok) config = { dateProperty: date.data.id };
      }
      const viewId = meta.data.views[0]?.id ?? null;
      if (viewId && type !== "table") await api("PATCH", `/kb/databases/${made.data.id}/views/${viewId}`, { type, name: type, config });
      notifyTreeChanged();
      return { databaseId: made.data.id, viewId };
    },
  };

  useEffect(() => {
    // KB-13：離線編輯先存在本機。
    const local = new IndexeddbPersistence(`sg-kb-${roomId}`, doc);
    const p = new HocuspocusProvider({
      url: collabUrl(),
      name: `kb:${roomId}`,
      document: doc,
      // 身分由 cookie 驗證；token 只用來觸發伺服器的驗證流程。
      token: "session",
      onStatus: ({ status: s }) => setStatus(s as Status),
      onSynced: () => setSynced(true),
      onStateless: ({ payload }) => {
        try {
          const msg = JSON.parse(payload) as { type: string; readOnly: boolean; reason: string };
          if (msg.type === "access") setReadOnlyReason(msg.readOnly ? msg.reason : null);
        } catch {
          /* 其他訊息 */
        }
      },
    });
    const updateOnline = () => {
      const states = [...(p.awareness?.getStates().values() ?? [])] as { user?: { name: string; color: string } }[];
      setOnline(states.map((s) => s.user).filter((u): u is { name: string; color: string } => Boolean(u)));
    };
    p.awareness?.on("change", updateOnline);
    setProvider(p);
    return () => {
      p.awareness?.off("change", updateOnline);
      p.destroy();
      void local.destroy();
      doc.destroy();
      setProvider(null);
      setSynced(false);
    };
  }, [roomId, doc]);

  const editable = canEdit && readOnlyReason === null;

  const editor = useEditor(
    {
      editable,
      extensions: [
        StarterKit.configure({ undoRedo: false, blockquote: false, codeBlock: false, link: { openOnClick: true, autolink: true } }),
        NotionCodeBlock,
        MathInline,
        MathBlock,
        FileBlock,
        TaskChip,
        SyncedBlock,
        Bookmark,
        Embed,
        Highlight,
        TextColor,
        BlockId,
        BgColor,
        Columns,
        Column,
        NotionBlockquote,
        TaskList,
        TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => t("kb.todoLabel", { text: node.textContent || t("kb.untitled") }) } }),
        Details.configure({ persist: true }),
        ToggleSummary,
        DetailsContent,
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        Callout,
        TableOfContents,
        NotionKeys.configure({
          onNewPage: () => void slashCtx.current.createSubpage().then((id) => id && navigate(hrefFor(id))),
          onLink: () => setLinkOpen(true),
        }),
        SlashCommand.configure({ getContext: () => slashCtx.current }),
        Collaboration.configure({ document: doc }),
        ...(provider ? [CollaborationCaret.configure({ provider, user: { name: user.name, color: colorFor(user.id) } })] : []),
        Image.configure({ inline: false }),
        Placeholder.configure({ placeholder: t("kb.bodyPlaceholder") }),
        PageMention,
        DatabaseEmbed.configure({ user: { id: user.id, name: user.name } }),
        ProjectTasksEmbed,
      ],
      editorProps: {
        attributes: { class: "prose-kb min-h-[50vh] focus:outline-none", "aria-label": t("kb.title") },
        handlePaste: (_view, event) => {
          const files = [...(event.clipboardData?.files ?? [])];
          const file = files.find((f) => f.type.startsWith("image/"));
          if (file) return void insertImage(file), true;
          if (files[0]) return void insertAttachment(files[0]), true;
          return false;
        },
        handleDrop: (_view, event) => {
          const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
          const file = files.find((f) => f.type.startsWith("image/"));
          if (!file && !files[0]) return false;
          event.preventDefault();
          if (file) void insertImage(file);
          else void insertAttachment(files[0]!);
          return true;
        },
      },
    },
    [provider, pageId],
  );

  liveEditorRef.current = editor;

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // 區塊連結（#block-xxx）：內容同步完成後捲到那個區塊；同一頁內換 hash 也跟著捲。
  useEffect(() => {
    if (!editor || !synced) return;
    const reveal = () => void revealLinkedBlock(editor);
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [editor, synced]);

  useEffect(() => {
    if (!editor || !onEmptyChange || !synced) return;
    const report = () => onEmptyChange(editor.isEmpty);
    report();
    editor.on("update", report);
    return () => void editor.off("update", report);
  }, [editor, onEmptyChange, synced]);

  useEffect(() => {
    if (!editorRef) return;
    editorRef.current = editor;
    return () => {
      editorRef.current = null;
    };
  }, [editor, editorRef]);

  /** 插入同步區塊：id 為 null 時在這一頁建立新的（這一頁是來源頁）；一頁最多 10 個副本（ADR 0033）。 */
  async function insertSynced(existingId: string | null) {
    const ed = liveEditorRef.current;
    if (!ed) return;
    let count = 0;
    ed.state.doc.descendants((n) => void (n.type.name === "syncedBlock" && count++));
    if (count >= MAX_SYNCED_PER_PAGE) return showToast({ tone: "error", message: t("kb.synced.limit", { n: MAX_SYNCED_PER_PAGE }) });
    const id = existingId ?? (await createSyncedBlock(roomId));
    if (!id) return showToast({ tone: "error", message: t("kb.synced.createFailed") });
    liveEditorRef.current?.chain().focus().insertContent({ type: "syncedBlock", attrs: { syncId: id } }).run();
  }

  async function insertAttachment(file: File) {
    setUploadError(false);
    try {
      const up = await uploadFile(roomId, file);
      liveEditorRef.current?.chain().focus().insertContent({ type: "fileBlock", attrs: { id: up.id, name: up.name, size: up.size } }).run();
    } catch {
      setUploadError(true);
    }
  }

  async function insertImage(file: File) {
    setUploadError(false);
    try {
      const { url } = await uploadImage(roomId, file);
      liveEditorRef.current?.chain().focus().setImage({ src: url, alt: file.name }).run();
    } catch {
      setUploadError(true);
    }
  }

  useEffect(() => {
    onPresence?.({ online, connected: status === "connected" });
  }, [online, status, onPresence]);

  return (
    <div ref={wrapRef} className="relative flex flex-col gap-2">
      {/* 格式化改由選字後的浮動工具列、區塊把手與「/」選單提供；圖片與資料庫在「/」選單，也能拖放、貼上。 */}
      {editable && editor && (
        <>
          <BubbleToolbar editor={editor} linkOpen={linkOpen} setLinkOpen={setLinkOpen} />
          <BlockHandle editor={editor} />
          {dbPickerAnchor && (
            <DatabasePicker anchor={dbPickerAnchor} onClose={() => setDbPickerAnchor(null)} onPick={(databaseId) => editor.chain().focus().insertContent({ type: "databaseView", attrs: { databaseId } }).run()} />
          )}
          {projectTasksPickerAnchor && (
            <ProjectTasksPicker
              anchor={projectTasksPickerAnchor}
              onClose={() => setProjectTasksPickerAnchor(null)}
              onPick={(projectId) => editor.chain().focus().insertContent({ type: "projectTasksView", attrs: { projectId } }).run()}
            />
          )}
          {syncedPickerAnchor && <SyncedPicker anchor={syncedPickerAnchor} onClose={() => setSyncedPickerAnchor(null)} onPick={(id) => (setSyncedPickerAnchor(null), void insertSynced(id))} />}
          {taskPickerAnchor && (
            <TaskPicker anchor={taskPickerAnchor} onClose={() => setTaskPickerAnchor(null)} onPick={(id) => (setTaskPickerAnchor(null), editor.chain().focus().insertContent([{ type: "taskChip", attrs: { workItemId: id } }, { type: "text", text: " " }]).run())} />
          )}
          <input
            ref={attachInput}
            type="file"
            hidden
            aria-label={t("kb.file.pick")}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void insertAttachment(file);
              e.target.value = "";
            }}
          />
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void insertImage(file);
              e.target.value = "";
            }}
          />
        </>
      )}
      {readOnlyReason && <p className="text-xs text-muted-foreground">{t(readOnlyReason === "editor_limit" ? "kb.readOnly.editor_limit" : readOnlyReason === "locked" ? "kb.readOnly.locked" : "kb.readOnly.no_permission")}</p>}
      {uploadError && (
        <p role="alert" className="text-xs text-danger">
          {t("kb.uploadFailed")}
        </p>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
