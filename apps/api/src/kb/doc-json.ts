// 協作文件（Yjs，y-prosemirror 的結構）轉成 ProseMirror JSON，再交給 export-markdown 轉 Markdown。
// 不需要編輯器的 schema：元素的 nodeName 就是節點型別，屬性照搬；文字的格式（marks）存在 XmlText 的屬性裡。
import * as Y from "yjs";
import { type PMNode, toMarkdown } from "./export-markdown.js";

/** y-prosemirror 對重疊的同名 mark 會在名稱後加 `--雜湊`。 */
const markName = (key: string) => key.split("--")[0]!;

function textNodes(node: Y.XmlText): PMNode[] {
  const out: PMNode[] = [];
  for (const op of node.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof op.insert !== "string" || op.insert === "") continue;
    const marks = Object.entries(op.attributes ?? {}).map(([key, value]) => ({
      type: markName(key),
      ...(value && typeof value === "object" ? { attrs: value as Record<string, unknown> } : {}),
    }));
    out.push(marks.length ? { type: "text", text: op.insert, marks } : { type: "text", text: op.insert });
  }
  return out;
}

function children(node: Y.XmlElement | Y.XmlFragment): PMNode[] {
  return node.toArray().flatMap((child): PMNode[] => {
    if (child instanceof Y.XmlText) return textNodes(child);
    if (child instanceof Y.XmlElement) {
      const attrs = child.getAttributes() as Record<string, unknown>;
      const content = children(child);
      return [{ type: child.nodeName, ...(Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) }];
    }
    return [];
  });
}

export function docToJson(doc: Y.Doc): PMNode {
  return { type: "doc", content: children(doc.getXmlFragment("default")) };
}

/** 頁面內文的 Markdown（不含標題）。頁面提及用 titles 查標題。 */
export function docToMarkdown(doc: Y.Doc, titles: Map<string, string> = new Map()) {
  return toMarkdown(docToJson(doc), "", { pageTitle: (id) => titles.get(id.toLowerCase()) }).trimEnd();
}

/** 文件裡提及的頁面 id（查標題用）。 */
export function mentionedPageIds(json: PMNode, ids = new Set<string>()) {
  const id = json.type === "pageMention" ? json.attrs?.pageId : undefined;
  if (typeof id === "string") ids.add(id.toLowerCase());
  for (const c of json.content ?? []) mentionedPageIds(c, ids);
  return ids;
}
