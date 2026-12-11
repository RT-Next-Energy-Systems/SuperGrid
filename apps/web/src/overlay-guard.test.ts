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
  it("manifest.webmanifest 預設使用 standalone，不主動啟用 window-controls-overlay", () => {
    const manifest = JSON.parse(readFileSync(join(SRC, "../public/manifest.webmanifest"), "utf8")) as {
      display?: string;
      display_override?: string[];
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.display_override ?? []).not.toContain("window-controls-overlay");
  });

  it("index.css 定義 --titlebar-h，並只在 data-wco=on 時有值", () => {
    const css = readFileSync(join(SRC, "index.css"), "utf8");
    expect(css).toMatch(/:root\s*\{[^}]*--titlebar-h:\s*0px/);
    expect(css).toMatch(/html\[data-wco="on"\]\s*\{[^}]*--titlebar-h:/);
  });

  it("貼齊視窗頂端的 <dialog> 與 Sheet 抽屜（h-dvh、inset-0、top-0）都讓出 --titlebar-h", () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/<dialog\b[\s\S]*?>/g)) {
        const tag = m[0];
        if (/\b(max-)?h-dvh\b|\binset-0\b|\btop-0\b|\binset-y-0\b/.test(tag) && !tag.includes("--titlebar-h")) offenders.push(file.slice(SRC.length + 1));
      }
    }
    expect(offenders, "這些 dialog 貼著視窗頂端卻沒有讓出 var(--titlebar-h)，視窗按鈕會壓住右上角的內容").toEqual([]);
    // 抽屜是 kit 的 Drawer（ADR 0055）：頂端讓出 --ui-titlebar-h，它在 index.css 與 --titlebar-h 同值。
    expect(readFileSync(join(SRC, "components/app/ui.tsx"), "utf8")).toContain("<KitDrawer");
    expect(readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8")).toMatch(/\.ui-drawer \{[^}]*var\(--ui-titlebar-h/);
    expect(readFileSync(join(SRC, "index.css"), "utf8")).toMatch(/--ui-titlebar-h:\s*var\(--titlebar-h\)/);
  });

  it("Popover 是 kit 的 Popover（ADR 0055）：依錨點定位、避開螢幕邊緣與鍵盤；頂端離視窗按鈕至少 8px 由 kit 的邊界處理", () => {
    const pop = readFileSync(join(SRC, "components/app/Popover.tsx"), "utf8");
    expect(pop).toContain('from "@kit/UI"');
    expect(pop).toContain("anchorRef");
  });

  it("貼頂的 fixed 元素只能是外框本身或遮罩（Shell），其他要用 Drawer 或讓出 --titlebar-h", () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      if (file.endsWith("Shell.tsx")) continue;
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const cls = m[1] ?? m[2] ?? "";
        if (/fixed/.test(cls) && /(top-0|inset-0|inset-y-0|inset-x-0)/.test(cls) && !cls.includes("--titlebar-h")) offenders.push(file.slice(SRC.length + 1));
      }
    }
    expect(offenders, "貼著視窗頂端的 fixed 元素會被視窗按鈕壓住").toEqual([]);
  });

  it("提示（Toaster，RTnexen UI Kit）由 kit 處理安全區與底部分頁列，AppShell 要把分頁列高度寫進 kit 讀的 --ui-bottom-nav-h", () => {
    // 用 AppShell 內建的 Toaster（kit 1.7.0：位置不得覆寫），不另掛、不關掉。
    const shell = readFileSync(join(SRC, "components/app/Shell.tsx"), "utf8");
    expect(shell).toContain("<AppShell");
    expect(shell).not.toMatch(/toaster=\{false\}/);
    const kitUi = files(join(SRC, "../../../docs/design-system/ui-kit")).map((p) => readFileSync(p, "utf8")).join("\n");
    expect(kitUi).toContain('setProperty("--ui-bottom-nav-h"');
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    expect(kitCss).toContain("env(safe-area-inset-bottom");
    expect(kitCss).toContain("var(--ui-bottom-nav-h)");
  });
});
