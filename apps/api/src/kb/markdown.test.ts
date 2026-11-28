import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { blocksToYDoc, parseInline, parseMarkdown, titleFromPath } from "./markdown.js";
import { extractFromDoc } from "./service.js";

const types = (md: string) => parseMarkdown(md).blocks.map((b) => b.type);

describe("parseMarkdown（KB-55）", () => {
  it("第一個 H1 成為標題並從內文移除；沒有 H1 用後備標題", () => {
    const a = parseMarkdown("# 電源設計\n\n內文");
    expect(a.title).toBe("電源設計");
    expect(a.blocks.map((b) => b.type)).toEqual(["paragraph"]);
    expect(parseMarkdown("內文", "備用").title).toBe("備用");
  });

  it("front matter 的 title 優先，且不進內文", () => {
    const r = parseMarkdown("---\ntitle: 規格書\ntags: [a]\n---\n\n## 章節");
    expect(r.title).toBe("規格書");
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0]).toMatchObject({ type: "heading", attrs: { level: 2 } });
  });

  it("標題、清單、待辦、引用、分隔線、程式碼區塊", () => {
    const md = ["## 標題", "", "- a", "- b", "  - 巢狀", "", "1. 一", "2. 二", "", "- [x] 完成", "- [ ] 待辦", "", "> 引用", "", "---", "", "```mermaid", "graph TD", "```"].join("\n");
    expect(types(md)).toEqual(["heading", "bulletList", "orderedList", "taskList", "blockquote", "horizontalRule", "codeBlock"]);
    const blocks = parseMarkdown(md).blocks;
    const list = blocks[1]!;
    expect(list.content).toHaveLength(2);
    // 巢狀清單在第二個項目裡。
    expect(list.content![1]!.content!.map((b) => b.type)).toEqual(["paragraph", "bulletList"]);
    expect(blocks[3]!.content!.map((i) => i.attrs?.checked)).toEqual([true, false]);
    expect(blocks[6]).toMatchObject({ type: "codeBlock", attrs: { language: "mermaid" } });
  });

  it("待辦與一般項目相連時分成兩個清單，待辦的勾選狀態保留", () => {
    const blocks = parseMarkdown(["- 一般", "- [x] 完成", "- [ ] 待辦"].join("\n")).blocks;
    expect(blocks.map((b) => b.type)).toEqual(["bulletList", "taskList"]);
    expect(blocks[1]!.content!.map((i) => i.attrs?.checked)).toEqual([true, false]);
  });

  it("表格第一列是表頭，欄數補齊", () => {
    const [table] = parseMarkdown("| 名稱 | 值 |\n| --- | --- |\n| R1 | 10k |\n| C1 |").blocks;
    expect(table!.type).toBe("table");
    expect(table!.content!.map((r) => r.content!.map((c) => c.type))).toEqual([
      ["tableHeader", "tableHeader"],
      ["tableCell", "tableCell"],
      ["tableCell", "tableCell"],
    ]);
  });

  it("單獨一行的圖片成為圖片區塊；危險協定的連結被拿掉", () => {
    expect(parseMarkdown("![圖](https://x.test/a.png)").blocks[0]).toMatchObject({ type: "image", attrs: { src: "https://x.test/a.png", alt: "圖" } });
    const [p] = parseMarkdown("[點我](javascript:alert(1))").blocks;
    expect(p!.content![0]!.marks).toBeUndefined();
    expect(p!.content![0]!.text).toBe("點我");
  });

  it("區塊公式", () => {
    expect(parseMarkdown("$$\nE=mc^2\n$$").blocks[0]).toMatchObject({ type: "mathBlock", attrs: { latex: "E=mc^2" } });
  });

  it("Setext 標題與 CRLF", () => {
    const r = parseMarkdown("標題\r\n===\r\n\r\n副標\r\n---");
    expect(r.title).toBe("標題");
    expect(r.blocks.map((b) => [b.type, b.attrs?.level])).toEqual([["heading", 2]]);
  });
});

describe("parseInline", () => {
  it("粗體、斜體、刪除線、行內程式碼、連結的標記", () => {
    const nodes = parseInline("**粗**與*斜*與~~刪~~與`code`與[連結](https://a.test)");
    const find = (t: string) => nodes.find((n) => n.text === t);
    expect(find("粗")!.marks).toEqual([{ type: "bold" }]);
    expect(find("斜")!.marks).toEqual([{ type: "italic" }]);
    expect(find("刪")!.marks).toEqual([{ type: "strike" }]);
    expect(find("code")!.marks).toEqual([{ type: "code" }]);
    expect(find("連結")!.marks).toEqual([{ type: "link", attrs: { href: "https://a.test" } }]);
  });

  it("snake_case 與跳脫字元不被當成斜體", () => {
    expect(parseInline("my_var_name \\*x\\*").map((n) => n.text).join("")).toBe("my_var_name *x*");
  });

  it("巢狀：粗體裡有連結", () => {
    const [n] = parseInline("**[a](https://b.test)**");
    expect(n!.marks).toEqual([{ type: "bold" }, { type: "link", attrs: { href: "https://b.test" } }]);
  });

  it("拒絕含控制字元的危險協定，且大量強調不會堆疊溢位", () => {
    const [bad] = parseInline("[click](java\tscript:alert(1))");
    expect(bad!.marks).toBeUndefined();
    const many = Array.from({ length: 4000 }, () => "**a**").join(" ");
    expect(parseInline(many).length).toBeGreaterThan(4000);
    const kept = parseMarkdown("# Keep Me\n\nBody", "", { extractTitle: false });
    expect(kept.blocks[0]?.type).toBe("heading");
  });
});

describe("blocksToYDoc", () => {
  it("寫成 Yjs 後可取出純文字（供搜尋），標記以文字屬性保存", () => {
    const { blocks } = parseMarkdown("## 標題\n\n一段**粗體**文字\n\n- 項目一\n- 項目二");
    const doc = blocksToYDoc(blocks);
    // 往返編碼：與協作伺服器儲存的格式相同。
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    const { text } = extractFromDoc(copy);
    expect(text).toContain("標題");
    expect(text).toContain("一段粗體文字");
    expect(text).toContain("項目二");
    const fragment = copy.getXmlFragment("default");
    expect(fragment.length).toBe(3);
    const heading = fragment.get(0) as Y.XmlElement;
    expect(heading.nodeName).toBe("heading");
    expect(heading.getAttribute("level")).toBe(2);
    const para = fragment.get(1) as Y.XmlElement;
    const delta = (para.get(0) as Y.XmlText).toDelta();
    expect(delta).toEqual([{ insert: "一段" }, { insert: "粗體", attributes: { bold: {} } }, { insert: "文字" }]);
  });
});

describe("titleFromPath", () => {
  it("去掉資料夾與副檔名", () => {
    expect(titleFromPath("docs/design-notes_v2.md")).toBe("design notes v2");
  });
});
