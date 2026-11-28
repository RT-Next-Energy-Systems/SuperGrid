// TSK-5：Markdown 預覽——格式正確，而且不給腳本任何執行的機會。
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { renderMarkdown, safeHref, safeImageSrc } from "./markdown";

const html = (s: string) => renderToStaticMarkup(<>{renderMarkdown(s)}</>);

describe("markdown preview (TSK-5)", () => {
  it("renders headings, emphasis, inline code, links and mentions", () => {
    const out = html("# 標題\n\n**粗** *斜* ~~刪~~ `code` [網站](https://example.com) @ann");
    expect(out).toContain("<h1");
    expect(out).toContain("<strong>粗</strong>");
    expect(out).toContain("<em>斜</em>");
    expect(out).toContain("<del>刪</del>");
    expect(out).toContain("<code");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain("@ann");
  });

  it("renders nested and task lists, quotes and fenced code", () => {
    const out = html("- a\n  - b\n- [x] done\n- [ ] todo\n\n1. one\n2. two\n\n> quote\n\n```js\nconst a = 1 < 2;\n```");
    expect((out.match(/<ul/g) ?? []).length).toBe(2);
    expect(out).toContain('type="checkbox"');
    expect(out).toContain("<ol");
    expect(out).toContain("<blockquote");
    expect(out).toContain("const a = 1 &lt; 2;");
  });

  it("never emits raw HTML: tags are shown as text", () => {
    const out = html("<script>alert(1)</script> <img src=x onerror=alert(1)> **ok**");
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain("<strong>ok</strong>");
  });

  it("drops dangerous link and image targets", () => {
    const out = html("[x](javascript:alert(1)) ![y](javascript:alert(1)) [d](data:text/html;base64,AAAA) [e](//evil.example.com)");
    expect(out).not.toContain('href="javascript');
    expect(out).not.toContain("<img");
    expect(out).not.toContain('href="data:');
    expect(out).not.toContain('href="//evil');
    expect(safeHref("JAVASCRIPT:alert(1)")).toBeNull();
    expect(safeHref("/projects/1")).toBe("/projects/1");
    expect(safeImageSrc("/api/projects/1/work-items/attachments/2")).toBe("/api/projects/1/work-items/attachments/2");
    expect(safeImageSrc("/etc/passwd")).toBeNull();
  });

  it("opens external links safely and keeps line breaks", () => {
    const out = html("line1\nline2 https://example.com/a?b=1.");
    expect(out).toContain("<br/>");
    expect(out).toContain('rel="noreferrer noopener"');
    expect(out).toContain('target="_blank"');
  });

  it("handles fenced code info strings with special chars and indented headings without hanging", () => {
    const out = html('```c#\nint x = 1;\n```\n\n```ts title="foo.ts"\nconst y = 2;\n```\n\n  # Indented Heading');
    expect(out).toContain("int x = 1;");
    expect(out).toContain("const y = 2;");
    expect(out).toContain("<h1");
    expect(out).toContain("Indented Heading");
  });
});
