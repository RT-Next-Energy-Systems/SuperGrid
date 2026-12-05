// WCAG AA 對比度守門（DESIGN.md、docs/design.md 3.2、ADR 0044）：讀 index.css 的 token，換成 sRGB 算對比。
// 文字 4.5:1；表單邊框與焦點環（非文字）3:1。不通過就調 token，不要在元件裡打補丁。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "index.css"), "utf8");
const block = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  return css.slice(i, css.indexOf("\n}\n", i));
};
const parse = (b: string) => Object.fromEntries([...b.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
const light = parse(block(":root"));
const dark = { ...light, ...parse(block(".dark")) };

function resolve(d: Record<string, string>, name: string): string {
  const v = d[name]!;
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(v);
  return ref ? resolve(d, ref[1]!) : v;
}
function rgb(oklch: string): [number, number, number] {
  const m = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(oklch);
  if (!m) throw new Error(`不是 oklch：${oklch}`);
  const [L, C, h] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return [clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s), clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s), clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s)];
}
const lum = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function ratio(d: Record<string, string>, fg: string, bg: string) {
  const [x, y] = [lum(rgb(resolve(d, `--${fg}`))), lum(rgb(resolve(d, `--${bg}`)))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TEXT: [string, string][] = [
  ["foreground", "background"], ["foreground", "card"], ["muted-foreground", "background"], ["muted-foreground", "card"], ["muted-foreground", "muted"],
  ["muted-foreground", "container"], ["muted-foreground", "sidebar"], ["primary-foreground", "primary"],
  ["danger", "background"], ["danger", "card"], ["ok", "card"], ["warn", "card"], ["progress", "card"],
  ["ok", "ok-soft"], ["warn", "warn-soft"], ["danger", "danger-soft"], ["progress", "progress-soft"], ["idle", "idle-soft"],
  ...["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"].map((c): [string, string] => [`opt-${c}-fg`, `opt-${c}-bg`]),
];
// .selected-fade 最深處（底部）是 color-mix(in oklab, --selected 22%, transparent) 疊在底色上；選取字色要在這裡過 4.5:1。
function blendRatio(d: Record<string, string>, fg: string, top: string, alpha: number, base: string) {
  const lab = (v: string) => {
    const [L, C, h] = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(v)!.slice(1).map(Number) as [number, number, number];
    return [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
  };
  const [t, b] = [lab(resolve(d, `--${top}`)), lab(resolve(d, `--${base}`))];
  const [L, A, B] = t.map((v, i) => v * alpha + b[i]! * (1 - alpha)) as [number, number, number];
  const mix = `oklch(${L} ${Math.hypot(A, B)} ${((Math.atan2(B, A) * 180) / Math.PI + 360) % 360})`;
  const [x, y] = [lum(rgb(resolve(d, `--${fg}`))), lum(rgb(mix))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const UI: [string, string][] = [["selected", "sidebar"], ["selected", "container"], ["selected", "background"], ["input", "card"], ["input", "background"], ["ring", "card"], ["ring", "background"]];

describe.each([["淺色", light], ["深色", dark]] as const)("對比度（%s）", (_name, d) => {
  it("文字組合 ≥ 4.5:1（WCAG AA）", () => {
    const bad = TEXT.map(([f, b]) => [f, b, ratio(d, f, b)] as const).filter(([, , r]) => r < 4.5);
    expect(bad.map(([f, b, r]) => `${f} / ${b} = ${r.toFixed(2)}`)).toEqual([]);
  });
  it("選取字色在 .selected-fade 最深處 ≥ 4.5:1", () => {
    for (const base of ["background", "container", "sidebar", "card", "muted"]) expect(blendRatio(d, "selected-foreground", "selected", 0.22, base), base).toBeGreaterThanOrEqual(4.5);
  });
  it("表單邊框與焦點環 ≥ 3:1（WCAG 1.4.11）", () => {
    const bad = UI.map(([f, b]) => [f, b, ratio(d, f, b)] as const).filter(([, , r]) => r < 3);
    expect(bad.map(([f, b, r]) => `${f} / ${b} = ${r.toFixed(2)}`)).toEqual([]);
  });
});

describe("深色模式邊框線清晰度", () => {
  it("深色模式的 --border 與 --sidebar-border 對各底色有足夠區分（不與 --muted 同色）", () => {
    const checks: [string, string, number][] = [
      ["border", "background", 2.0],
      ["border", "container", 1.9],
      ["border", "card", 2.0],
      ["border", "sidebar", 1.8],
      ["border", "muted", 1.5],
      ["sidebar-border", "sidebar", 1.8],
    ];
    const bad = checks
      .map(([f, b, min]) => [f, b, min, ratio(dark, f, b)] as const)
      .filter(([, , min, r]) => r < min);
    expect(bad.map(([f, b, min, r]) => `${f} / ${b} = ${r.toFixed(2)} (< ${min})`)).toEqual([]);
  });
});

// 「目前所在」只用 --selected（docs/design.md 3.3）：導覽、分頁、切換器、側邊欄、頁面樹不能退回灰底的 accent。
describe("選取色（design.md 3.3）", () => {
  const files = ["components/app/Shell.tsx", "components/app/PageSidebar.tsx", "components/app/PageTree.tsx", "components/app/SideNav.tsx", "components/app/Tabs.tsx", "components/app/Segmented.tsx"];
  it.each(files)("%s 用 .selected-fade（側欄與頁面樹用 .nav-active）表示目前所在，不用灰底 accent", (f) => {
    const t = readFileSync(join(import.meta.dirname, f), "utf8");
    expect(t).toMatch(/selected-fade|nav-active/);
    expect(t).not.toMatch(/\bbg-selected\b(?!-)/);
    expect(t).not.toMatch(/(active|navActive)[^\n]*bg-(sidebar-)?accent font-medium/);
    expect(t).not.toContain("text-sidebar-accent-foreground");
  });
  it("側欄 active 的列用 .nav-active，且它的 hover 不被灰底蓋掉", () => {
    for (const f of ["components/app/Shell.tsx", "components/app/PageSidebar.tsx"]) {
      expect(readFileSync(join(import.meta.dirname, f), "utf8"), f).toContain("nav-active");
    }
    expect(readFileSync(join(import.meta.dirname, "index.css"), "utf8")).toMatch(/\.nav-active:hover\s*\{\s*background-color: transparent/);
  });
});

// 2026/11/26 的事故：Tabs 的 Radix 分頁選中時是「白底白字」。shadcn 的 TabsTrigger 預設有 data-[state=active]:text-foreground 與
// dark:data-[state=active]:text-foreground，而選中底色是 --selected（深色模式是白色），兩者同色就看不見字。
describe("選取底色上的文字不會被元件預設蓋掉", () => {
  const src = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");
  it("Tabs 的 triggerReset 把淺色與深色的選中字色都設成 selected-foreground", () => {
    const t = src("components/app/Tabs.tsx");
    expect(t).toMatch(/data-\[state=active\]:text-selected-foreground/);
    expect(t).toMatch(/dark:data-\[state=active\]:text-selected-foreground/);
  });
  it("Segmented 的選中字色用 selected-foreground（危險選項例外）", () => {
    expect(src("components/app/Segmented.tsx")).toMatch(/data-\[state=on\]:text-selected-foreground/);
  });
  it("選取項掛 on-selected，裡面的 muted 小圖示與計數才清楚", () => {
    for (const f of ["components/app/Shell.tsx", "components/app/PageSidebar.tsx", "components/app/PageTree.tsx", "components/app/SideNav.tsx", "components/app/Tabs.tsx"]) {
      // 側欄與頁面樹用 .nav-active（淡底，不是實心 --selected），裡面的 muted 不需要也不能改成選取字色。
      if (f.endsWith("Shell.tsx") || f.endsWith("PageSidebar.tsx") || f.endsWith("PageTree.tsx")) expect(src(f), f).toContain("nav-active");
      else expect(src(f), f).toContain("on-selected");
    }
    expect(css).toMatch(/\.on-selected \.text-muted-foreground/);
  });
  it("元件裡沒有把 data-[state=active|on]:text-… 設成會跟 --selected 同色的 foreground", () => {
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(import.meta.dirname, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (/\.tsx$/.test(e.name) && rel !== "components/ui/tabs.tsx" && /data-\[state=(active|on)\]:text-(foreground|primary|accent-foreground)/.test(src(rel))) bad.push(rel);
      }
    };
    walk("components");
    walk("pages");
    expect(bad).toEqual([]);
  });
});
