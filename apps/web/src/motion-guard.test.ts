// 防止「過度動畫」再次出現（docs/motion.md、ADR 0031）：禁止縮放進場、彈跳／脈動、超過 250ms、帶回彈的曲線。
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
const rel = (f: string) => f.slice(SRC.length + 1);
const all = files(SRC).map((f) => ({ f: rel(f), text: readFileSync(f, "utf8") }));
const find = (re: RegExp) => all.flatMap(({ f, text }) => [...text.matchAll(re)].map((m) => `${f}: ${m[0]}`));

describe("動態規範（docs/motion.md）", () => {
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

  it("沒有進場與退場動畫：浮層、對話框、抽屜、通知、遮罩、換頁都是即時的", () => {
    expect(find(/animate-(in|out)|(fade|slide)-(in|out)-?[a-z0-9-]*|startViewTransition|::view-transition|@keyframes/g)).toEqual([]);
  });
});
