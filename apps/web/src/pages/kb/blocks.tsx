// 知識庫編輯器的區塊與快速鍵（對齊 Notion）：標註、目錄、Notion 的 Markdown 輸入規則與快速鍵。
import { type Editor, Extension, InputRule, Node, mergeAttributes, wrappingInputRule } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Blockquote } from "@tiptap/extension-blockquote";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { t } from "../../i18n";

// ---------- 標註（Notion 的 Callout） ----------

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
          <li key={`${h.pos}-${i}`} style={{ paddingLeft: (h.level - 1) * 16 }}>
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
      // 連結（Notion：Cmd/Ctrl+K）。
      "Mod-k": () => {
        const prev = e.getAttributes("link").href as string | undefined;
        const url = window.prompt(t("kb.linkPrompt"), prev ?? "https://");
        if (url === null) return true;
        if (url.trim() === "") e.chain().focus().extendMarkRange("link").unsetLink().run();
        else e.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
        return true;
      },
      // 複製區塊（Notion：Cmd/Ctrl+D）。
      "Mod-d": () => {
        const { $from } = e.state.selection;
        const depth = Math.max(1, Math.min($from.depth, 1));
        const node = $from.node(depth);
        const end = $from.after(depth);
        e.chain().focus().insertContentAt(end, node.toJSON()).run();
        return true;
      },
      // 上下移動區塊（Notion：Cmd/Ctrl+Shift+上下鍵）。
      "Mod-Shift-ArrowUp": () => moveBlock(e, -1),
      "Mod-Shift-ArrowDown": () => moveBlock(e, 1),
    };
  },
});

function moveBlock(e: Editor, dir: -1 | 1): boolean {
  const { state } = e;
  const { $from } = state.selection;
  if ($from.depth < 1) return true;
  const index = $from.index(0);
  const doc = state.doc;
  const target = index + dir;
  if (target < 0 || target >= doc.childCount) return true;
  const node = doc.child(index);
  const start = $from.before(1);
  const end = start + node.nodeSize;
  const offset = state.selection.from - start;
  const tr = state.tr;
  let next: number;
  if (dir === -1) {
    const prevStart = start - doc.child(index - 1).nodeSize;
    tr.delete(start, end).insert(prevStart, node);
    next = prevStart + offset;
  } else {
    const after = doc.child(index + 1);
    tr.insert(end + after.nodeSize, node).delete(start, end);
    next = start + after.nodeSize + offset;
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(next, tr.doc.content.size))));
  e.view.dispatch(tr.scrollIntoView());
  return true;
}
