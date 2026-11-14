// 知識庫編輯器（KB-1、KB-3、KB-4、KB-11、KB-13、design.md 8.5）：Tiptap + Yjs + Hocuspocus。
// 編輯區單行寬度上限 760px；離線時修改保存在 IndexedDB，重新連線後自動同步。
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Collaboration } from "@tiptap/extension-collaboration";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Image } from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { G } from "../../components/app/glyphs";
import { useEffect, useMemo, useRef, useState } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";
import { notifyTreeChanged } from "../../lib/tree-events";
import { Callout, NotionBlockquote, NotionKeys, TableOfContents } from "./blocks";
import { DatabaseEmbed, DatabasePicker } from "./database/DatabaseEmbed";
import type { ViewType } from "./database/types";
import { SlashCommand, type SlashContext } from "./SlashCommand";
import { uploadImage } from "./images";
import { PageMention } from "./PageMention";

const COLORS = ["var(--lane-2)", "var(--lane-3)", "var(--lane-4)", "var(--lane-5)", "var(--lane-6)"];

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

function collabUrl() {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/collab`;
}

type Status = "connecting" | "connected" | "disconnected";

export function KbEditor({ pageId, user, canEdit, spaceId, canCreatePage = false, hrefFor = (id: string) => `/kb/${id}`, onEmptyChange }: { pageId: string; user: { id: string; name: string }; canEdit: boolean; spaceId?: string; /** 目前頁面可以有子頁面（資料庫的列不行）。 */ canCreatePage?: boolean; /** 新頁面的網址（專案知識庫與團隊知識庫不同）。 */ hrefFor?: (id: string) => string; /** 內容同步完成後，回報頁面是否是空的（空白頁可轉成資料庫，KB-37）。 */ onEmptyChange?: (empty: boolean) => void }) {
  const doc = useMemo(() => new Y.Doc(), [pageId]);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(canEdit ? null : "no_permission");
  const [uploadError, setUploadError] = useState(false);
  const [synced, setSynced] = useState(false);
  const [online, setOnline] = useState<{ name: string; color: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dbPickerAnchor, setDbPickerAnchor] = useState<HTMLElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 「/」選單與快速鍵用的動作；放在 ref 裡，編輯器不必因為它們改變而重建。
  const slashCtx = useRef<SlashContext>({ canCreatePage, pickImage() {}, openDatabasePicker() {}, async createSubpage() { return null; }, async createInlineDatabase() { return null; } });
  slashCtx.current = {
    canCreatePage: canCreatePage && Boolean(spaceId),
    pickImage: () => fileInput.current?.click(),
    openDatabasePicker: () => setDbPickerAnchor(wrapRef.current),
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
    const local = new IndexeddbPersistence(`sg-kb-${pageId}`, doc);
    const p = new HocuspocusProvider({
      url: collabUrl(),
      name: `kb:${pageId}`,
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
      setProvider(null);
      setSynced(false);
    };
  }, [pageId, doc]);

  const editable = canEdit && readOnlyReason === null;

  const editor = useEditor(
    {
      editable,
      extensions: [
        StarterKit.configure({ undoRedo: false, blockquote: false, link: { openOnClick: true, autolink: true } }),
        NotionBlockquote,
        TaskList,
        TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => t("kb.todoLabel", { text: node.textContent || t("kb.untitled") }) } }),
        Details.configure({ persist: true }),
        DetailsSummary,
        DetailsContent,
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        Callout,
        TableOfContents,
        NotionKeys.configure({
          onNewPage: () => void slashCtx.current.createSubpage().then((id) => id && navigate(hrefFor(id))),
        }),
        SlashCommand.configure({ getContext: () => slashCtx.current }),
        Collaboration.configure({ document: doc }),
        ...(provider ? [CollaborationCaret.configure({ provider, user: { name: user.name, color: colorFor(user.id) } })] : []),
        Image.configure({ inline: false }),
        Placeholder.configure({ placeholder: t("kb.bodyPlaceholder") }),
        PageMention,
        DatabaseEmbed.configure({ user: { id: user.id, name: user.name } }),
      ],
      editorProps: {
        attributes: { class: "prose-kb min-h-[50vh] focus:outline-none", "aria-label": t("kb.title") },
        handlePaste: (_view, event) => {
          const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
          if (!file) return false;
          void insertImage(file);
          return true;
        },
        handleDrop: (_view, event) => {
          const file = [...((event as DragEvent).dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/"));
          if (!file) return false;
          event.preventDefault();
          void insertImage(file);
          return true;
        },
      },
    },
    [provider, pageId],
  );

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor || !onEmptyChange || !synced) return;
    const report = () => onEmptyChange(editor.isEmpty);
    report();
    editor.on("update", report);
    return () => void editor.off("update", report);
  }, [editor, onEmptyChange, synced]);

  async function insertImage(file: File) {
    setUploadError(false);
    try {
      const { url } = await uploadImage(pageId, file);
      editor?.chain().focus().setImage({ src: url, alt: file.name }).run();
    } catch {
      setUploadError(true);
    }
  }

  const tool = "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:bg-muted aria-pressed:text-foreground";

  return (
    <div ref={wrapRef} className="flex flex-col gap-2">
      <div className="sticky top-[var(--pagebar-h,44px)] z-[9] flex flex-wrap items-center gap-1 border-b border-border bg-container py-1">
        {editable && editor && (
          <>
            <button type="button" className={tool} aria-label={t("kb.heading")} aria-pressed={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
              <G.h2 size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.bold")} aria-pressed={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
              <G.bold size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.italic")} aria-pressed={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
              <G.italic size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.bulletList")} aria-pressed={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
              <G.bulletList size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.orderedList")} aria-pressed={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
              <G.orderedList size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.codeBlock")} aria-pressed={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
              <G.code size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.uploadImage")} onClick={() => fileInput.current?.click()}>
              <G.addImage size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("db.embed.insert")} title={t("db.embed.insert")} onClick={(e) => setDbPickerAnchor(dbPickerAnchor ? null : e.currentTarget)}>
              <G.database size={16} strokeWidth={1.5} aria-hidden />
            </button>
            {dbPickerAnchor && (
              <DatabasePicker anchor={dbPickerAnchor} onClose={() => setDbPickerAnchor(null)} onPick={(databaseId) => editor.chain().focus().insertContent({ type: "databaseView", attrs: { databaseId } }).run()} />
            )}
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
        <span className="flex-1" />
        {/* KB-11：在線成員有名稱，不只靠顏色 */}
        <span className="flex items-center gap-1" aria-label={online.map((o) => o.name).join("、")}>
          {online.slice(0, 6).map((o, i) => (
            <span key={`${o.name}${i}`} title={o.name} className="inline-flex size-[22px] items-center justify-center rounded-full text-xs text-background" style={{ background: o.color }}>
              {o.name.charAt(0)}
            </span>
          ))}
        </span>
        {status !== "connected" && <span className="text-xs text-muted-foreground">{t("kb.offline")}</span>}
      </div>
      {readOnlyReason && <p className="text-xs text-muted-foreground">{t(readOnlyReason === "editor_limit" ? "kb.readOnly.editor_limit" : "kb.readOnly.no_permission")}</p>}
      {uploadError && (
        <p role="alert" className="text-xs text-danger">
          {t("kb.uploadFailed")}
        </p>
      )}
      <EditorContent editor={editor} className="max-w-[760px]" />
    </div>
  );
}
