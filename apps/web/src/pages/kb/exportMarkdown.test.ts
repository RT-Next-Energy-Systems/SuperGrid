// KB-42：匯出 Markdown。
import { describe, expect, it } from "vitest";
import { type PMNode, exportFileName, toMarkdown } from "./exportMarkdown";

const text = (t: string, marks?: PMNode["marks"]): PMNode => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const p = (...c: PMNode[]): PMNode => ({ type: "paragraph", content: c });
const doc = (...c: PMNode[]): PMNode => ({ type: "doc", content: c });

describe("export markdown (KB-42)", () => {
  it("writes the title, headings and formatted text", () => {
    const md = toMarkdown(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("章節")] },
        p(text("粗", [{ type: "bold" }]), text(" 與 "), text("斜", [{ type: "italic" }]), text("刪", [{ type: "strike" }]), text("碼", [{ type: "code" }])),
        p(text("網站", [{ type: "link", attrs: { href: "https://example.com" } }])),
      ),
      "我的頁面",
    );
    expect(md).toContain("# 我的頁面\n\n## 章節");
    expect(md).toContain("**粗** 與 *斜*~~刪~~`碼`");
    expect(md).toContain("[網站](https://example.com)");
  });

  it("keeps whitespace outside emphasis markers", () => {
    expect(toMarkdown(doc(p(text("a "), text(" 粗 ", [{ type: "bold" }]), text("b"))))).toContain("a  **粗** b");
  });

  it("escapes characters that would change meaning", () => {
    expect(toMarkdown(doc(p(text("1 * 2 _ 3 [x] <b>"))))).toContain("1 \\* 2 \\_ 3 \\[x\\] \\<b\\>");
  });

  it("writes nested, ordered and task lists", () => {
    const md = toMarkdown(
      doc(
        { type: "bulletList", content: [{ type: "listItem", content: [p(text("a")), { type: "bulletList", content: [{ type: "listItem", content: [p(text("b"))] }] }] }] },
        { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p(text("三"))] }, { type: "listItem", content: [p(text("四"))] }] },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(text("完成"))] }, { type: "taskItem", attrs: { checked: false }, content: [p(text("待辦"))] }] },
      ),
    );
    expect(md).toContain("- a\n  - b");
    expect(md).toContain("3. 三\n4. 四");
    expect(md).toContain("- [x] 完成\n- [ ] 待辦");
  });

  it("writes code blocks with language, using a longer fence when the code contains one", () => {
    expect(toMarkdown(doc({ type: "codeBlock", attrs: { language: "python" }, content: [text("print(1)")] }))).toContain("```python\nprint(1)\n```");
    expect(toMarkdown(doc({ type: "codeBlock", attrs: { language: "" }, content: [text("```\nx\n```")] }))).toContain("~~~~\n```\nx\n```\n~~~~");
    expect(toMarkdown(doc({ type: "codeBlock", attrs: { language: "mermaid" }, content: [text("graph TD\nA-->B")] }))).toContain("```mermaid\ngraph TD\nA-->B\n```");
  });

  it("writes tables with a header separator and escaped pipes", () => {
    const cell = (t: string): PMNode => ({ type: "tableCell", content: [p(text(t))] });
    const md = toMarkdown(doc({ type: "table", content: [{ type: "tableRow", content: [cell("欄 1"), cell("欄 2")] }, { type: "tableRow", content: [cell("a|b"), cell("c")] }] }));
    expect(md).toContain("| 欄 1 | 欄 2 |\n| --- | --- |\n| a\\|b | c |");
  });

  it("writes math, callouts, quotes, toggles, images, page mentions and placeholders", () => {
    const md = toMarkdown(
      doc(
        { type: "mathBlock", attrs: { latex: "E=mc^2" } },
        p({ type: "text", text: "行內 " }, { type: "mathInline", attrs: { latex: "x^2" } }),
        { type: "callout", attrs: { icon: "💡" }, content: [p(text("注意"))] },
        { type: "blockquote", content: [p(text("引文"))] },
        { type: "details", content: [{ type: "detailsSummary", content: [text("摘要")] }, { type: "detailsContent", content: [p(text("內容"))] }] },
        { type: "image", attrs: { src: "/api/kb/attachments/1", alt: "圖" } },
        p({ type: "pageMention", attrs: { pageId: "abc" } }),
        { type: "databaseView", attrs: {} },
        { type: "tableOfContents" },
        { type: "horizontalRule" },
      ),
      "",
      { pageTitle: (id) => (id === "abc" ? "規格" : undefined) },
    );
    expect(md).toContain("$$\nE=mc^2\n$$");
    expect(md).toContain("行內 $x^2$");
    expect(md).toContain("> 💡 注意");
    expect(md).toContain("> 引文");
    expect(md).toContain("<details>\n<summary>摘要</summary>\n\n內容\n\n</details>");
    expect(md).toContain("![圖](/api/kb/attachments/1)");
    expect(md).toContain("[規格](/kb/abc)");
    expect(md).toContain("> 資料庫檢視");
    expect(md).toContain("> 目錄");
    expect(md).toContain("\n---\n");
  });

  it("makes safe file names", () => {
    expect(exportFileName(" 電源/設計: v2? ")).toBe("電源_設計_ v2_.md");
    expect(exportFileName("")).toBe("untitled.md");
    expect(exportFileName("a".repeat(200)).length).toBe(83);
  });
});
