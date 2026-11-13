// 知識庫編輯器（KB-1、KB-3、KB-4、KB-11、KB-13、design.md 8.5）：Tiptap + Yjs + Hocuspocus。
// 編輯區單行寬度上限 760px；離線時修改保存在 IndexedDB，重新連線後自動同步。
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Collaboration } from "@tiptap/extension-collaboration";
import { CollaborationCaret } from "@tiptap/extension-collaboration-caret";
import { Image } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Bold, Code, Heading2, ImagePlus, Italic, List, ListOrdered } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { t } from "../../i18n";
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

export function KbEditor({ pageId, user, canEdit }: { pageId: string; user: { id: string; name: string }; canEdit: boolean }) {
  const doc = useMemo(() => new Y.Doc(), [pageId]);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(canEdit ? null : "no_permission");
  const [uploadError, setUploadError] = useState(false);
  const [online, setOnline] = useState<{ name: string; color: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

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
    };
  }, [pageId, doc]);

  const editable = canEdit && readOnlyReason === null;

  const editor = useEditor(
    {
      editable,
      extensions: [
        StarterKit.configure({ undoRedo: false, link: { openOnClick: true, autolink: true } }),
        Collaboration.configure({ document: doc }),
        ...(provider ? [CollaborationCaret.configure({ provider, user: { name: user.name, color: colorFor(user.id) } })] : []),
        Image.configure({ inline: false }),
        Placeholder.configure({ placeholder: t("kb.bodyPlaceholder") }),
        PageMention,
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
    <div className="flex flex-col gap-2">
      <div className="sticky top-12 z-10 flex flex-wrap items-center gap-1 border-b border-border bg-background/95 py-1 backdrop-blur">
        {editable && editor && (
          <>
            <button type="button" className={tool} aria-label={t("kb.heading")} aria-pressed={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
              <Heading2 size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.bold")} aria-pressed={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
              <Bold size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.italic")} aria-pressed={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
              <Italic size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.bulletList")} aria-pressed={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
              <List size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.orderedList")} aria-pressed={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
              <ListOrdered size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.codeBlock")} aria-pressed={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
              <Code size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button type="button" className={tool} aria-label={t("kb.uploadImage")} onClick={() => fileInput.current?.click()}>
              <ImagePlus size={16} strokeWidth={1.5} aria-hidden />
            </button>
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
