// 防止「按鈕、圖示、文字被視窗控制列（WCO）壓住」再次發生（design.md 6.3）。
// 原生 <dialog> 在最上層，會蓋過 Shell 的標題列；貼著視窗頂端的最上層元素，頂端必須讓出 var(--titlebar-h)。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(name) ? [p] : [];
  });
}

describe("視窗控制列覆蓋（WCO）", () => {
  it("index.css 定義 --titlebar-h，並只在 data-wco=on 時有值", () => {
    const css = readFileSync(join(SRC, "index.css"), "utf8");
    expect(css).toMatch(/:root\s*\{[^}]*--titlebar-h:\s*0px/);
    expect(css).toMatch(/html\[data-wco="on"\]\s*\{[^}]*--titlebar-h:/);
  });

  it("貼齊視窗頂端的 <dialog>（h-dvh、inset-0、top-0）都讓出 --titlebar-h", () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/<dialog\b[\s\S]*?>/g)) {
        const tag = m[0];
        if (/\b(max-)?h-dvh\b|\binset-0\b|\btop-0\b|\binset-y-0\b/.test(tag) && !tag.includes("--titlebar-h")) offenders.push(file.slice(SRC.length + 1));
      }
    }
    expect(offenders, "這些 dialog 貼著視窗頂端卻沒有讓出 var(--titlebar-h)，視窗按鈕會壓住右上角的內容").toEqual([]);
  });

  it("Popover 定位會避開標題列", () => {
    expect(readFileSync(join(SRC, "components/app/Popover.tsx"), "utf8")).toContain("titlebarHeight()");
  });
});
