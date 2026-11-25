import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { docToJson, docToMarkdown, mentionedPageIds } from "./doc-json.js";
import { blocksToYDoc, parseMarkdown } from "./markdown.js";

const roundTrip = (md: string) => docToMarkdown(blocksToYDoc(parseMarkdown(md).blocks));

describe("docToMarkdown (read_kb_page, AI-3)", () => {
  it("keeps headings, lists, task state, tables and code blocks", () => {
    const md = "## 小節\n\n- 項目\n- [x] 完成的\n- [ ] 待辦\n\n1. 第一\n2. 第二\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```";
    const out = roundTrip(md);
    for (const part of ["## 小節", "- 項目", "- [x] 完成的", "- [ ] 待辦", "1. 第一", "2. 第二", "| A | B |", "| 1 | 2 |", "```ts\nconst x = 1;\n```"]) {
      expect(out, part).toContain(part);
    }
  });

  it("keeps inline marks and links", () => {
    const out = roundTrip("有 **粗體**、*斜體*、`code` 與 [連結](https://example.com)");
    expect(out).toContain("**粗體**");
    expect(out).toContain("*斜體*");
    expect(out).toContain("`code`");
    expect(out).toContain("[連結](https://example.com)");
  });

  it("reads mark names that y-prosemirror suffixes with a hash", () => {
    const doc = new Y.Doc();
    const p = new Y.XmlElement("paragraph");
    const t = new Y.XmlText();
    t.insert(0, "粗", { "bold--abc123": {} });
    p.insert(0, [t]);
    doc.getXmlFragment("default").insert(0, [p]);
    expect(docToMarkdown(doc)).toBe("**粗**");
  });

  it("names mentioned pages by their title", () => {
    const doc = new Y.Doc();
    const p = new Y.XmlElement("paragraph");
    const m = new Y.XmlElement("pageMention");
    const id = "0b6a0f4e-3a33-4b5e-9a1a-1f4a2b3c4d5e";
    m.setAttribute("pageId", id);
    p.insert(0, [m]);
    doc.getXmlFragment("default").insert(0, [p]);
    expect([...mentionedPageIds(docToJson(doc))]).toEqual([id]);
    expect(docToMarkdown(doc, new Map([[id, "規格書"]]))).toBe(`[規格書](/kb/${id})`);
  });

  it("returns an empty string for an empty page", () => {
    expect(docToMarkdown(new Y.Doc())).toBe("");
  });
});
