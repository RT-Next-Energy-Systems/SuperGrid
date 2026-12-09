// 知識庫編輯器的區塊與快速鍵（對齊 Notion）：標註、目錄、Notion 的 Markdown 輸入規則與快速鍵。
import { geo } from "@kit/UI";
import { type Editor, Extension, InputRule, Node, mergeAttributes, wrappingInputRule } from "@tiptap/core";
import { copyText } from "../../lib/clipboard";
import { Select } from "../../components/app/Select";
import { TextSelection } from "@tiptap/pm/state";
import { Blockquote } from "@tiptap/extension-blockquote";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { EmojiPicker } from "../../components/app/EmojiPicker";
import { G } from "../../components/app/glyphs";
import { t } from "../../i18n";
import { editorLowlight } from "./highlight";
import { withoutBlockIds } from "./layout";
import { MermaidPreview } from "./technical";

// ---------- 標註（Notion 的 Callout） ----------

function CalloutView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const icon = String(node.attrs.icon || "💡");
  return (
    <NodeViewWrapper data-callout="" data-icon={icon}>
      {/* 點圖示更換（Notion）；移除圖示就回到預設的 💡。 */}
      <span className="callout-icon" contentEditable={false}>
        <EmojiPicker icon={icon} canEdit={editor.isEditable} onPick={(next) => updateAttributes({ icon: next ?? "💡" })} />
      </span>
      <NodeViewContent className="callout-body" />
    </NodeViewWrapper>
  );
}

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { icon: { default: "💡", parseHTML: (el) => el.getAttribute("data-icon") ?? "💡", renderHTML: (a) => ({ "data-icon": a.icon }) } };
  },
  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-callout": "" }, HTMLAttributes), ["span", { class: "callout-icon", contenteditable: "false" }, String(node.attrs.icon)], ["div", { class: "callout-body" }, 0]];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView, { contentDOMElementTag: "div" });
  },
});

// ---------- 程式碼區塊：語言選單與複製鈕（Notion、Docmost） ----------

export const CODE_LANGUAGES = ["", "bash", "c", "cpp", "css", "go", "html", "java", "javascript", "json", "markdown", "mermaid", "python", "rust", "sql", "typescript", "verilog", "yaml"] as const;

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const [copied, setCopied] = useState(false);
  const language = String(node.attrs.language ?? "");
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <NodeViewWrapper className="code-block">
      <div className="code-block-bar" contentEditable={false}>
        <Select
          bare
          aria-label={t("kb.code.language")}
          value={CODE_LANGUAGES.includes(language as never) ? language : ""}
          disabled={!editor.isEditable}
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
        >
          {CODE_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l === "" ? t("kb.code.plain") : l}
            </option>
          ))}
        </Select>
        <button
          type="button"
          aria-label={copied ? t("kb.code.copied") : t("kb.code.copy")}
          title={copied ? t("kb.code.copied") : t("kb.code.copy")}
          onClick={() => void copyText(node.textContent).then((ok) => ok && setCopied(true))}
        >
          {copied ? <G.check size={14} aria-hidden /> : <G.copy size={14} aria-hidden />}
          <span>{copied ? t("kb.code.copied") : t("kb.code.copy")}</span>
        </button>
      </div>
      <pre>
        <NodeViewContent as={"code" as "div"} className={language ? `language-${language}` : undefined} />
      </pre>
      {/* Mermaid（KB-41）：語言選 mermaid 時，在程式碼下方即時預覽圖表；套件只在這時才載入。 */}
      {language === "mermaid" && (
        <div contentEditable={false} className="mermaid-block">
          <MermaidPreview code={node.textContent} />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const NotionCodeBlock = CodeBlockLowlight.configure({ lowlight: editorLowlight }).extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
});

// ---------- 引用：Notion 用 `" ` 建立引用，`> ` 建立收合清單 ----------

export const NotionBlockquote = Blockquote.extend({
  addInputRules() {
    return [wrappingInputRule({ find: /^\s*["“”]\s$/, type: this.type })];
  },
});

// ---------- 目錄 ----------

interface Heading { level: number; text: string; pos: number }

function collectHeadings(editor: ReactNodeViewProps["editor"]): Heading[] {
  const out: Heading[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") out.push({ level: Number(node.attrs.level), text: node.textContent, pos });
  });
  return out;
}

function TocView({ editor }: ReactNodeViewProps) {
  const [headings, setHeadings] = useState<Heading[]>(() => collectHeadings(editor));
  useEffect(() => {
    const update = () => setHeadings(collectHeadings(editor));
    editor.on("update", update);
    return () => void editor.off("update", update);
  }, [editor]);
  return (
    <NodeViewWrapper contentEditable={false} className="my-2 rounded-md border border-border px-3 py-2 text-sm" data-toc="">
      <p className="mb-1 text-xs font-medium text-muted-foreground">{t("kb.toc")}</p>
      {headings.length === 0 && <p className="text-muted-foreground">{t("kb.toc.empty")}</p>}
      <ul className="flex flex-col">
        {headings.map((h, i) => (
          <li key={`${h.pos}-${i}`} className="ui-geo-indent" style={geo({ indent: (h.level - 1) * 16 })}>
            <button
              type="button"
              onClick={() => {
                const dom = editor.view.nodeDOM(h.pos) as HTMLElement | null;
                dom?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
              className="w-full truncate py-0.5 text-left text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
            >
              {h.text || t("kb.untitled")}
            </button>
          </li>
        ))}
      </ul>
    </NodeViewWrapper>
  );
}

export const TableOfContents = Node.create({
  name: "tableOfContents",
  group: "block",
  atom: true,
  draggable: true,
  parseHTML() {
    return [{ tag: "div[data-toc-block]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-toc-block": "" }, HTMLAttributes)];
  },
  addNodeView() {
    return ReactNodeViewRenderer(TocView);
  },
});

// ---------- Notion 的 Markdown 輸入規則與快速鍵 ----------

export interface NotionKeysOptions {
  /** Cmd/Ctrl+Shift+9：新增子頁面（由外部提供）。 */
  onNewPage?: () => void;
  /** Cmd/Ctrl+K：在浮動工具列開啟連結輸入（取代 window.prompt）。 */
  onLink?: () => void;
}

export const NotionKeys = Extension.create<NotionKeysOptions>({
  name: "notionKeys",

  addInputRules() {
    return [
      // `> ` 建立收合清單（Toggle list）。
      new InputRule({
        find: /^>\s$/,
        handler: ({ range, chain }) => {
          chain().deleteRange(range).setDetails().updateAttributes("details", { open: true }).run();
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    const e = this.editor;
    return {
      // 轉換區塊類型（Notion：Cmd/Ctrl+Shift+0 到 9）。
      "Mod-Shift-0": () => e.chain().focus().clearNodes().setParagraph().run(),
      "Mod-Shift-1": () => e.chain().focus().setHeading({ level: 1 }).run(),
      "Mod-Shift-2": () => e.chain().focus().setHeading({ level: 2 }).run(),
      "Mod-Shift-3": () => e.chain().focus().setHeading({ level: 3 }).run(),
      "Mod-Shift-4": () => e.chain().focus().toggleTaskList().run(),
      "Mod-Shift-5": () => e.chain().focus().toggleBulletList().run(),
      "Mod-Shift-6": () => e.chain().focus().toggleOrderedList().run(),
      "Mod-Shift-7": () => (e.isActive("details") ? e.chain().focus().unsetDetails().run() : e.chain().focus().setDetails().updateAttributes("details", { open: true }).run()),
      "Mod-Shift-8": () => e.chain().focus().toggleCodeBlock().run(),
      "Mod-Shift-9": () => {
        this.options.onNewPage?.();
        return true;
      },
      // 連結（Notion：Cmd/Ctrl+K）：選取文字後開啟浮動工具列的連結輸入；游標在連結裡就先選起整個連結。
      "Mod-k": () => {
        if (e.state.selection.empty) {
          if (!e.isActive("link")) return true;
          e.chain().focus().extendMarkRange("link").run();
        }
        this.options.onLink?.();
        return true;
      },
      // 複製區塊（Notion：Cmd/Ctrl+D）：游標所在的區塊（清單項目、標註裡的段落等），不限第一層。
      "Mod-d": () => {
        const depth = blockDepth(e);
        if (depth < 1) return true;
        const { $from } = e.state.selection;
        e.chain().focus().insertContentAt($from.after(depth), withoutBlockIds($from.node(depth).toJSON())).run();
        return true;
      },
      // 上下移動區塊（Notion：Cmd/Ctrl+Shift+上下鍵）。
      "Mod-Shift-ArrowUp": () => moveBlock(e, -1),
      "Mod-Shift-ArrowDown": () => moveBlock(e, 1),
    };
  },
});

/** 游標所在的「區塊」深度：清單項目與待辦項目算一個區塊，其餘為文字區塊本身（可在標註、收合清單、表格儲存格裡）。 */
export function blockDepth(e: Editor): number {
  const { $from } = e.state.selection;
  for (let d = $from.depth; d >= 1; d--) {
    const name = $from.node(d).type.name;
    if (name === "listItem" || name === "taskItem") return d;
  }
  for (let d = $from.depth; d >= 1; d--) if ($from.node(d).isTextblock) return d;
  return $from.depth >= 1 ? 1 : 0;
}

function moveBlock(e: Editor, dir: -1 | 1): boolean {
  const { state } = e;
  const { $from } = state.selection;
  const depth = blockDepth(e);
  if (depth < 1) return true;
  const parent = $from.node(depth - 1);
  const index = $from.index(depth - 1);
  const target = index + dir;
  if (target < 0 || target >= parent.childCount) return true;
  const node = parent.child(index);
  const start = $from.before(depth);
  const end = start + node.nodeSize;
  const offset = state.selection.from - start;
  const tr = state.tr;
  let next: number;
  if (dir === -1) {
    const prevStart = start - parent.child(index - 1).nodeSize;
    tr.delete(start, end).insert(prevStart, node);
    next = prevStart + offset;
  } else {
    const after = parent.child(index + 1);
    tr.insert(end + after.nodeSize, node).delete(start, end);
    next = start + after.nodeSize + offset;
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(next, tr.doc.content.size))));
  e.view.dispatch(tr.scrollIntoView());
  return true;
}
