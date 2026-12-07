// Issue #84：正式建置時 kit 的 ui.css 會排在 index.css 之前載入，層級順序必須在 index.html 的 <style> 先宣告，
// 否則 ui-kit 變成最低優先、被 Tailwind preflight 蓋掉（輸入框框線、按鈕、分段控制消失）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ORDER = "@layer theme, base, ui-kit, components, utilities;";

describe("CSS 層級順序（Issue #84）", () => {
  it("index.html 在所有樣式表之前宣告層級順序，且與 index.css 一致", () => {
    const html = readFileSync(join(import.meta.dirname, "../index.html"), "utf8");
    const css = readFileSync(join(import.meta.dirname, "index.css"), "utf8");
    expect(html).toContain(`<style>${ORDER}</style>`);
    expect(css).toContain(ORDER);
    expect(html.indexOf(ORDER)).toBeLessThan(html.indexOf("</head>"));
  });
});
