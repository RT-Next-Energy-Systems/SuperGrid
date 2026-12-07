// 防止元件裡寫死顏色、像素與調色盤（quick-reference.md、舊版 design.md（已由 RTnexen UI Kit 取代，ADR 0055） 第 3 節、ADR 0044）。
// 顏色、間距、字級、圓角、寬度一律走 index.css 的 token 與 Tailwind 主題；要放寬先改 quick-reference.md 寫出原因，再改這裡的例外清單。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

function files(dir: string, ext = /\.(tsx?|css)$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}
const rel = (p: string) => p.slice(SRC.length + 1).replaceAll("\\", "/");
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** 品牌標誌（Google 的 G）有固定色碼，是唯一允許寫死色碼的檔案。 */
const BRAND_MARKS = ["pages/LoginPage.tsx"];

function offenders(re: RegExp, allow: string[] = [], exts = /\.tsx?$/) {
  return files(SRC, exts)
    .map(rel)
    .filter((f) => !allow.includes(f))
    .filter((f) => re.test(strip(read(f))));
}

describe("設計 token（quick-reference.md）", () => {
  it("元件裡沒有寫死的色碼（#rrggbb）、rgb()／hsl()", () => {
    expect(offenders(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(/, BRAND_MARKS)).toEqual([]);
  });

  it("index.css 只在 token 與印刷規則外沒有色碼（色碼只能用 oklch 或語意變數）", () => {
    const css = strip(read("index.css"));
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });

  it("不用 Tailwind 的調色盤與純黑白（bg-white、text-black、bg-red-500…）：深淺色都要靠語意變數", () => {
    expect(offenders(/\b(bg|text|border|ring|fill|stroke)-(white|black|(red|blue|green|gray|zinc|slate|neutral|stone|yellow|orange|amber|emerald|teal|cyan|sky|indigo|violet|purple|pink|rose|lime)-\d{2,3})\b/, BRAND_MARKS)).toEqual([]);
  });

  it("不寫 text-[13px]、p-[13px]、max-w-[720px] 這類任意像素值：用 Tailwind 刻度或 index.css 的 token", () => {
    expect(offenders(/\b(?:[a-z-]+:)*(?:text|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|w|h|size|min-w|max-w|min-h|max-h|rounded|leading|tracking|ring|border|top|left|right|bottom|inset)-\[-?[0-9.]+(?:px|rem|em)\]/)).toEqual([]);
  });
});

describe("深淺色（quick-reference.md）", () => {
  it(".dark 與 :root 定義同一批核心變數", () => {
    const css = read("index.css");
    const block = (sel: string) => css.slice(css.indexOf(`${sel} {`), css.indexOf("\n}\n", css.indexOf(`${sel} {`)));
    const names = (b: string) => new Set([...b.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]));
    const light = names(block(":root"));
    const dark = names(block(".dark"));
    for (const v of ["--background", "--foreground", "--card", "--popover", "--primary", "--muted", "--muted-foreground", "--accent", "--border", "--input", "--ring", "--destructive", "--sidebar", "--danger", "--ok", "--warn", "--progress"]) {
      expect(light.has(v), `:root 缺 ${v}`).toBe(true);
      expect(dark.has(v), `.dark 缺 ${v}`).toBe(true);
    }
  });
});
