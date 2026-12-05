// 防止「過度動畫」再次出現（docs/design-system/motion.md、ADR 0031）：禁止縮放進場、彈跳／脈動、超過 250ms、帶回彈的曲線。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const MAX_MS = 250;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx|ts|css)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}
const rel = (f: string) => f.slice(SRC.length + 1).replaceAll("\\", "/");
const all = files(SRC).map((f) => ({ f: rel(f), text: readFileSync(f, "utf8") }));
const find = (re: RegExp) => all.flatMap(({ f, text }) => [...text.matchAll(re)].map((m) => `${f}: ${m[0]}`));

describe("動態規範（docs/design-system/motion.md）", () => {
  it("沒有縮放進場、彈跳、脈動", () => {
    expect(find(/\bzoom-(in|out)-\d+|animate-(bounce|pulse|ping)\b/g), "浮層只淡入淡出；載入只用 animate-spin").toEqual([]);
  });

  it(`沒有超過 ${MAX_MS}ms 的 duration 類別或 CSS 時間`, () => {
    const classes = find(/\bduration-(\d{3,4})\b/g).filter((m) => Number(/duration-(\d+)/.exec(m)![1]) > MAX_MS);
    const css = all
      .filter(({ f }) => f.endsWith(".css"))
      .flatMap(({ f, text }) => [...text.matchAll(/(\d+(?:\.\d+)?)(ms|s)\b/g)].filter((m) => (m[2] === "s" ? Number(m[1]) * 1000 : Number(m[1])) > MAX_MS).map((m) => `${f}: ${m[0]}`));
    expect([...classes, ...css]).toEqual([]);
  });

  it("沒有回彈的曲線（cubic-bezier 的 y 值必須在 0 到 1 之間）", () => {
    const bad = find(/cubic-bezier\(([^)]*)\)/g).filter((m) => {
      const n = /cubic-bezier\(([^)]*)\)/.exec(m)![1]!.split(",").map(Number);
      return n[1]! < 0 || n[1]! > 1 || n[3]! < 0 || n[3]! > 1;
    });
    expect(bad, "回彈會讓介面像在晃；用 ease-out 或 --sg-ease-slide").toEqual([]);
  });

  it("三種裝置共用同一組時間：index.css 沒有依 data-device 改 --sg-dur", () => {
    const css = readFileSync(join(SRC, "index.css"), "utf8");
    expect(css).not.toMatch(/data-device="[a-z]+"\]\s*\{[^}]*--sg-dur/);
  });

  it("浮層、目錄軌、新增圖示按鈕沒有任何動畫或補間（使用者明確要求）", () => {
    for (const f of ["components/app/Popover.tsx", "pages/kb/OutlineRail.tsx", "components/app/EmojiPicker.tsx"]) {
      expect(readFileSync(join(SRC, f), "utf8"), f).not.toMatch(/animate-|transition(-|)|duration-/);
    }
  });

  it("沒有換頁轉場，也沒有 tw-animate-css 的進退場類別（開合動畫只走 data-motion）", () => {
    expect(find(/startViewTransition|::view-transition|\banimate-(in|out)\b|(?<!sg-)\b(fade|slide|zoom|spin)-(in|out)-[\w/[\]-]+/g)).toEqual([]);
  });
});

// ===== 開合（docs/design-system/motion.md 第 3 節、ADR 0043）：依展示目的分類，每種只有一套動畫 =====
const KINDS = ["reveal", "modal", "sheet", "drawer", "drawer-left", "toast", "scrim", "focus"] as const;
const tsx = all.filter(({ f }) => /\.tsx$/.test(f));
const css = readFileSync(join(SRC, "index.css"), "utf8");
const doc = readFileSync(join(SRC, "../../../docs/design-system/motion.md"), "utf8");

describe("開合分類（docs/design-system/motion.md 第 3 節）", () => {
  it("@keyframes 只能出現在 index.css，名稱一律 sg- 開頭", () => {
    const outside = all.filter(({ f }) => f !== "index.css").flatMap(({ f, text }) => (/@keyframes/.test(text) ? [f] : []));
    expect(outside).toEqual([]);
    const names = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]!);
    expect(names.filter((n) => !n.startsWith("sg-"))).toEqual([]);
  });

  it("data-motion 只能用規範裡的種類，且每個種類在 index.css 都有對應的動畫規則", () => {
    // 字串常值與 {cond ? "a" : "b"} 裡的字串都算。
    const used = new Set(tsx.flatMap(({ text }) => [...text.matchAll(/data-motion=(?:\{([^}]*)\}|"([\w-]+)")/g)].flatMap((m) => (m[2] ? [m[2]] : [...(m[1] ?? "").matchAll(/"([\w-]+)"/g)].map((x) => x[1]!)))));
    expect([...used].filter((k) => !(KINDS as readonly string[]).includes(k))).toEqual([]);
    expect(KINDS.filter((k) => !css.includes(`data-motion="${k}"`))).toEqual([]);
  });

  it("規範文件（motion.md）每一種開合都有寫，新增種類必須先改文件", () => {
    expect(KINDS.filter((k) => !doc.includes(`\`${k}\``))).toEqual([]);
  });

  it("每個 <dialog> 都屬於 modal、sheet 或 drawer（不會有沒分類的對話框）", () => {
    // 開標籤可能含 `=>`，不能用「到第一個 >」判斷：取 <dialog 之後 400 字內有沒有 data-motion。
    const bad = tsx.filter(({ text }) => [...text.matchAll(/<dialog/g)].some((m) => !/data-motion=(?:"(?:modal|sheet|drawer)"|\{[^}]*"(?:modal|sheet|drawer)"[^}]*\})/.test(text.slice(m.index, m.index + 400))));
    expect(bad.map((b) => b.f)).toEqual([]);
  });

  it("展開箭頭與展開內容只有 Reveal／ExpandChevron／CollapsibleCard 一套：不自己旋轉箭頭、不換箭頭圖示、不用 <details>", () => {
    const offenders = tsx
      .filter(({ f }) => f !== "components/app/Reveal.tsx")
      .filter(({ text }) => /\brotate-90\b/.test(text) || /<details\b/.test(text) || /\?\s*<G\.chevron(Right|Down)[^>]*\/>\s*:\s*<G\.chevron(Right|Down)/.test(text));
    expect(offenders.map((o) => o.f), "用 <Reveal> 與 <ExpandChevron>；要標題列用 <CollapsibleCard>").toEqual([]);
  });

  it("關閉動畫的等待時間讀同一組 CSS 變數（presence.ts），不寫死毫秒", () => {
    expect(readFileSync(join(SRC, "lib/presence.ts"), "utf8")).toMatch(/getComputedStyle/);
  });
});
