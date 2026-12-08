// 捲軸規範（design.md 7.3）：不得露出系統預設捲軸；側邊欄與頁面樹不橫向捲動。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

describe("捲軸規範（design.md 7.3）", () => {
  it("index.css 對全站設定細捲軸，且只用 token 顏色", () => {
    const css = read("index.css");
    expect(css).toMatch(/\*\s*\{[^}]*scrollbar-width:\s*thin/);
    expect(css).toMatch(/\*\s*\{[^}]*scrollbar-color:\s*var\(--border\)/);
  });

  it("不使用 overflow-scroll、overflow-x-scroll、overflow-y-scroll（永遠顯示捲軸）", () => {
    const bad = files(SRC).filter((f) => /\boverflow(-[xy])?-scroll\b/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => f.slice(SRC.length + 1))).toEqual([]);
  });

  it("元件不自己設定捲軸顏色或寬度（只有 index.css 可以）", () => {
    const bad = files(SRC).filter((f) => /scrollbar-(color|width)|::-webkit-scrollbar/.test(readFileSync(f, "utf8")));
    expect(bad.map((f) => f.slice(SRC.length + 1))).toEqual([]);
  });

  it("只設縱向捲動的容器橫向一律隱藏（全站規則），頁面樹的容器明確寫 overflow-x-hidden", () => {
    expect(read("index.css")).toMatch(/\.overflow-y-auto:not\([^)]*overflow-x-[^)]*\)\s*\{[^}]*overflow-x:\s*hidden/);
    expect(read("pages/kb/KbWorkspace.tsx")).toContain("lg:overflow-y-auto lg:overflow-x-hidden lg:pb-1");
  });

  it("沒有高度上限的橫向捲動容器（資料庫表格）只橫向捲動，不另外長出縱向捲軸", () => {
    const table = read("pages/kb/database/TableView.tsx");
    expect(table).toContain('role="grid"');
    expect(table).toMatch(/role="grid"[^>]*className="[^"]*overflow-x-auto overflow-y-hidden/);
    expect(table).not.toMatch(/role="grid"[^>]*className="[^"]*overflow-auto/);
  });

  it("側邊欄與頁面樹不橫向捲動", () => {
    expect(read("components/app/Shell.tsx")).toContain("<AppShell");
    const kitCss = read("../../../docs/design-system/ui-kit/ui.css");
    expect(kitCss).toMatch(/\.ui-shell-sidenav\s*\{[^}]*overflow-x:\s*hidden/);
    for (const f of ["components/app/PageSidebar.tsx", "components/app/PageTree.tsx"]) {
      expect(read(f), f).not.toMatch(/overflow-x-(auto|scroll)|overflow-(auto|scroll)\b/);
    }
  });
});
