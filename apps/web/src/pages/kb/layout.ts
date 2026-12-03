// 知識庫的版面與文字色（KB-47、KB-48、KB-49，對齊 Notion）：
// - 文字色與背景色：具名色票（淺色與深色主題各自調過對比，index.css 的 [data-color]／[data-bg]），不存任意色碼。
// - 摺疊標題 1–3：收合清單（details）的摘要加上標題層級。
// - 多欄：2 至 3 欄並排；把區塊的把手拖到另一個區塊的左右邊緣就會並排；手機與平板自動堆疊。
import { type Editor, Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import { DetailsSummary } from "@tiptap/extension-details";
import { Fragment, type Node as PMNode, Slice } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// ---------- 文字色與背景色 ----------

export const TEXT_COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type ColorName = (typeof TEXT_COLORS)[number];

const isColor = (v: unknown): v is ColorName => typeof v === "string" && (TEXT_COLORS as readonly string[]).includes(v);

function colorMark(name: "textColor" | "bgColor", attr: "data-color" | "data-bg") {
  return Mark.create({
    name,
    addAttributes() {
      return {
        color: {
          default: null,
          parseHTML: (el) => {
            const v = el.getAttribute(attr);
            return isColor(v) ? v : null;
          },
          renderHTML: (a) => (isColor(a.color) ? { [attr]: a.color } : {}),
        },
      };
    },
    parseHTML() {
      return [{ tag: `span[${attr}]` }];
    },
    renderHTML({ HTMLAttributes }) {
      return ["span", mergeAttributes(HTMLAttributes), 0];
    },
  });
}

export const TextColor = colorMark("textColor", "data-color");
export const BgColor = colorMark("bgColor", "data-bg");

export function setColor(editor: Editor, kind: "textColor" | "bgColor", color: ColorName | null) {
  const chain = editor.chain().focus();
  if (color) chain.setMark(kind, { color }).run();
  else chain.unsetMark(kind).run();
}

/** 整個區塊上色（Notion 區塊選單的「顏色」）：對區塊內所有文字加上或移除顏色。 */
export function setBlockColor(editor: Editor, pos: number, kind: "textColor" | "bgColor", color: ColorName | null) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  const from = pos + 1, to = pos + node.nodeSize - 1;
  const type = editor.schema.marks[kind]!;
  const tr = editor.state.tr.removeMark(from, to, type);
  if (color) tr.addMark(from, to, type.create({ color }));
  editor.view.dispatch(tr);
}

/** 區塊裡第一段文字的顏色，給區塊選單標示目前的選擇。 */
export function blockColor(editor: Editor, pos: number, kind: "textColor" | "bgColor"): ColorName | null {
  let first: PMNode | undefined;
  editor.state.doc.nodeAt(pos)?.descendants((n) => {
    if (first) return false;
    if (n.isText) first = n;
    return !n.isText;
  });
  const v = first?.marks.find((m) => m.type.name === kind)?.attrs.color;
  return isColor(v) ? v : null;
}

export function activeColor(editor: Editor, kind: "textColor" | "bgColor"): ColorName | null {
  const v = editor.getAttributes(kind).color;
  return isColor(v) ? v : null;
}

// ---------- 區塊連結（Notion 的「複製區塊連結」） ----------

const LINKABLE = ["paragraph", "heading", "bulletList", "orderedList", "taskList", "blockquote", "codeBlock", "callout", "details", "table", "image", "horizontalRule"];
const BLOCK_ID = /^[a-z0-9]{8}$/;
const linkedKey = new PluginKey<string | null>("blockLinked");
export const canLinkBlock = (node: PMNode | null | undefined) => Boolean(node && LINKABLE.includes(node.type.name));

/** 區塊識別碼：只有被「複製區塊連結」的區塊才會有，不會回頭改寫既有頁面。 */
export const BlockId = Extension.create({
  name: "blockId",
  addGlobalAttributes() {
    return [{
      types: LINKABLE,
      attributes: {
        blockId: {
          default: null,
          // 複製、貼上、建立副本的區塊不能帶走同一個識別碼（連結只指向原本那一個）。
          keepOnSplit: false,
          parseHTML: (el) => { const v = el.getAttribute("data-block-id"); return v && BLOCK_ID.test(v) ? v : null; },
          renderHTML: (a) => (a.blockId ? { "data-block-id": a.blockId } : {}),
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    return [
      // 貼上的內容拿新的身分：識別碼清掉，連結仍只指向原本的區塊。
      new Plugin({ key: new PluginKey("blockIdPaste"), props: { transformPasted: (slice) => new Slice(stripFragment(slice.content), slice.openStart, slice.openEnd) } }),
      // 被連到的區塊加上標示（裝飾由 ProseMirror 管，重繪也不會掉）。
      new Plugin<string | null>({
        key: linkedKey,
        state: { init: () => null, apply: (tr, v) => (tr.getMeta(linkedKey) !== undefined ? (tr.getMeta(linkedKey) as string | null) : v) },
        props: {
          decorations(state) {
            const id = linkedKey.getState(state);
            if (!id) return null;
            let deco: Decoration | null = null;
            state.doc.descendants((n, pos) => {
              if (deco) return false;
              if (n.attrs.blockId === id) deco = Decoration.node(pos, pos + n.nodeSize, { class: "kb-linked" });
              return true;
            });
            return deco ? DecorationSet.create(state.doc, [deco]) : null;
          },
        },
      }),
    ];
  },
});

function stripFragment(f: Fragment): Fragment {
  const out: PMNode[] = [];
  f.forEach((n) => out.push(n.isText ? n : n.type.create(n.attrs.blockId ? { ...n.attrs, blockId: null } : n.attrs, stripFragment(n.content), n.marks)));
  return Fragment.from(out);
}

/** 建立副本用：去掉區塊識別碼（JSON 形式）。 */
export function withoutBlockIds<T>(json: T): T {
  return JSON.parse(JSON.stringify(json), (k, v) => (k === "blockId" ? null : v));
}

/** 給 pos 上的區塊一個識別碼（已有就沿用），回傳連結用的 hash；不支援的區塊回傳 null。 */
export function blockLinkHash(editor: Editor, pos: number): string | null {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !canLinkBlock(node)) return null;
  let id = node.attrs.blockId as string | null;
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
    editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "blockId", id));
  }
  return `#block-${id}`;
}

/** 開啟帶 #block-xxx 的連結時，捲到那個區塊並標示 2 秒（內容是同步後才出現，瀏覽器自己的錨點捲動來不及）。 */
export function revealLinkedBlock(editor: Editor): boolean {
  const m = /^#block-([a-z0-9]{8})$/.exec(window.location.hash);
  if (!m) return false;
  const el = editor.view.dom.querySelector<HTMLElement>(`[data-block-id="${m[1]}"]`);
  if (!el) return false;
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  editor.view.dispatch(editor.state.tr.setMeta(linkedKey, m[1]).setMeta("addToHistory", false));
  setTimeout(() => !editor.isDestroyed && editor.view.dispatch(editor.state.tr.setMeta(linkedKey, null).setMeta("addToHistory", false)), 2000);
  return true;
}

// ---------- 摺疊標題 ----------

/** 收合清單的摘要，可帶標題層級（1–3），顯示成對應大小的標題。 */
export const ToggleSummary = DetailsSummary.extend({
  addAttributes() {
    return {
      level: {
        default: null,
        parseHTML: (el) => {
          const v = Number(el.getAttribute("data-level"));
          return v >= 1 && v <= 3 ? v : null;
        },
        renderHTML: (a) => (a.level ? { "data-level": String(a.level) } : {}),
      },
    };
  },
});

export function insertToggleHeading(editor: Editor, level: 1 | 2 | 3) {
  editor
    .chain()
    .focus()
    .insertContent({
      type: "details",
      attrs: { open: true },
      content: [
        { type: "detailsSummary", attrs: { level } },
        { type: "detailsContent", content: [{ type: "paragraph" }] },
      ],
    })
    .run();
}

// ---------- 多欄 ----------

export const Column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  defining: true,
  parseHTML() {
    return [{ tag: "div[data-column]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-column": "" }, HTMLAttributes), 0];
  },
});

const columnsKey = new PluginKey<{ pos: number; side: "left" | "right" } | null>("columnsDrop");

/** 找出游標座標底下的「區塊」：文件最上層的區塊，或欄裡面的區塊。 */
function blockAt(view: import("@tiptap/pm/view").EditorView, event: DragEvent) {
  const found = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!found) return null;
  // `pos` 是座標最近的游標位置（在文字區塊裡 depth ≥ 1）；落在最上層時（atom 區塊）改用 `inside` 之後。
  let $pos = view.state.doc.resolve(found.pos);
  if ($pos.depth === 0 && found.inside >= 0) $pos = view.state.doc.resolve(Math.min(found.inside + 1, view.state.doc.content.size));
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const parent = depth === 0 ? $pos.node(0) : $pos.node(depth - 1);
    const node = depth === 0 ? null : $pos.node(depth);
    if (node && (parent.type.name === "doc" || parent.type.name === "column") && node.isBlock && node.type.name !== "columns") {
      return { pos: $pos.before(depth), node, parent, depth };
    }
    if (node && node.type.name === "columns") return null;
  }
  return null;
}

function dropSide(view: import("@tiptap/pm/view").EditorView, event: DragEvent, pos: number): "left" | "right" | null {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  const rect = dom.getBoundingClientRect();
  if (rect.width < 160) return null;
  const ratio = (event.clientX - rect.left) / rect.width;
  return ratio < 0.2 ? "left" : ratio > 0.8 ? "right" : null;
}

/** 拖曳到區塊左右邊緣時並排成欄；其餘情況交給預設的移動。 */
function columnsPlugin() {
  return new Plugin({
    key: columnsKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(columnsKey);
        return meta === undefined ? value : meta;
      },
    },
    props: {
      decorations(state) {
        const cue = columnsKey.getState(state);
        if (!cue) return null;
        const node = state.doc.nodeAt(cue.pos);
        return node ? DecorationSet.create(state.doc, [Decoration.node(cue.pos, cue.pos + node.nodeSize, { class: `drop-cue-${cue.side}` })]) : null;
      },
      handleDOMEvents: {
        dragover(view, event) {
          const sel = view.state.selection;
          if (!view.dragging || !(sel instanceof NodeSelection)) return false;
          const target = blockAt(view, event as DragEvent);
          const side = target ? dropSide(view, event as DragEvent, target.pos) : null;
          const next = target && side && target.pos !== sel.from && !(target.pos >= sel.from && target.pos < sel.to) ? { pos: target.pos, side } : null;
          const prev = columnsKey.getState(view.state);
          if (prev?.pos !== next?.pos || prev?.side !== next?.side) view.dispatch(view.state.tr.setMeta(columnsKey, next).setMeta("addToHistory", false));
          return false;
        },
        dragleave(view) {
          if (columnsKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(columnsKey, null).setMeta("addToHistory", false));
          return false;
        },
      },
      handleDrop(view, event) {
        const cue = columnsKey.getState(view.state);
        const sel = view.state.selection;
        if (!cue || !view.dragging || !(sel instanceof NodeSelection)) return false;
        const target = blockAt(view, event);
        const side = target ? dropSide(view, event, target.pos) : null;
        const clear = (tr: Transaction) => tr.setMeta(columnsKey, null);
        if (!target || !side || target.pos === sel.from) {
          view.dispatch(clear(view.state.tr));
          return false;
        }
        const dragged = sel.node;
        const { schema } = view.state;
        const column = (n: PMNode) => schema.nodes.column!.create(null, n);
        let tr = view.state.tr;
        if (target.parent.type.name === "column") {
          // 已經在欄裡：在它所屬的欄旁邊加一欄（最多 3 欄）。
          const $col = view.state.doc.resolve(target.pos);
          const colDepth = $col.depth;
          const colPos = $col.before(colDepth);
          const columns = $col.node(colDepth - 1);
          if (columns.childCount >= 3) {
            view.dispatch(clear(tr));
            return false;
          }
          const insertAt = side === "left" ? colPos : colPos + $col.node(colDepth).nodeSize;
          tr = tr.insert(insertAt, column(dragged));
          const from = sel.from >= insertAt ? sel.from + column(dragged).nodeSize : sel.from;
          tr = tr.delete(from, from + dragged.nodeSize);
        } else {
          const targetNode = target.node;
          const pair = side === "left" ? [column(dragged), column(targetNode)] : [column(targetNode), column(dragged)];
          const wrapped = schema.nodes.columns!.create(null, pair);
          // 先處理位置較後面的，前面的位置才不會位移。
          if (sel.from > target.pos) {
            tr = tr.delete(sel.from, sel.to).replaceWith(target.pos, target.pos + targetNode.nodeSize, wrapped);
          } else {
            tr = tr.replaceWith(target.pos, target.pos + targetNode.nodeSize, wrapped).delete(sel.from, sel.to);
          }
        }
        view.dispatch(clear(tr).setMeta("uiEvent", "drop").scrollIntoView());
        view.dragging = null;
        event.preventDefault();
        return true;
      },
    },
    // 欄只剩一個、或拖曳後留下空的欄時，整理回單欄／移除空欄。
    appendTransaction(trs, _old, state) {
      if (!trs.some((tr) => tr.docChanged)) return null;
      const fromDrop = trs.some((tr) => tr.getMeta("uiEvent") === "drop");
      const tr = state.tr;
      let changed = false;
      const targets: { pos: number; node: PMNode }[] = [];
      state.doc.descendants((node, pos) => {
        if (node.type.name === "columns") targets.push({ pos, node });
      });
      for (const { pos, node } of targets.reverse()) {
        const kept: PMNode[] = [];
        node.forEach((col) => {
          const empty = col.childCount === 1 && col.firstChild!.type.name === "paragraph" && col.firstChild!.content.size === 0;
          if (!(fromDrop && empty)) kept.push(col);
        });
        if (kept.length >= 2 && kept.length === node.childCount) continue;
        const mapped = tr.mapping.map(pos);
        const size = node.nodeSize;
        if (kept.length >= 2) tr.replaceWith(mapped, mapped + size, state.schema.nodes.columns!.create(null, kept));
        else {
          const content = kept.flatMap((col) => col.content.content);
          tr.replaceWith(mapped, mapped + size, content.length ? content : state.schema.nodes.paragraph!.create());
        }
        changed = true;
      }
      return changed ? tr : null;
    },
  });
}

export const Columns = Node.create({
  name: "columns",
  group: "block",
  content: "column{2,3}",
  isolating: true,
  defining: true,
  parseHTML() {
    return [{ tag: "div[data-columns]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-columns": String(node.childCount) }, HTMLAttributes), 0];
  },
  addProseMirrorPlugins() {
    return [columnsPlugin()];
  },
});

export function insertColumns(editor: Editor, count: 2 | 3) {
  const columns = Array.from({ length: count }, () => ({ type: "column", content: [{ type: "paragraph" }] }));
  editor.chain().focus().insertContent({ type: "columns", content: columns }).run();
}

