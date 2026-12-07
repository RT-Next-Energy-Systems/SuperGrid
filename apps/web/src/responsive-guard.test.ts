// 防止「之後改功能或加功能，手機與平板的版面就亂掉」（mobile-tablet.md 第 8 節、ADR 0016、NFR-5）。
// 每一條都對應 mobile-tablet.md 第 8 節的一條不變條件；要放寬任何一條，先改文件並說明原因，再改這裡的例外清單。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

function files(dir: string, ext = /\.tsx?$/): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}
const rel = (p: string) => p.slice(SRC.length + 1).replaceAll("\\", "/");
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** 所有 className 字串（"..."、{`...`}、以及 class 常數字串）。 */
function classStrings(text: string): string[] {
  return [...text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})|=\s*`([^`]*)`|=\s*"([^"]*)"/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
}

function offenders(test: (text: string, file: string) => boolean, allow: string[] = []) {
  return files(SRC)
    .map(rel)
    .filter((f) => !allow.includes(f))
    .filter((f) => test(strip(read(f)), f));
}

describe("全畫面禁止縮放（NFR-5、mobile-tablet.md）", () => {
  it("viewport 維持禁止縮放、鋪到安全區", () => {
    const html = readFileSync(join(SRC, "../index.html"), "utf8");
    expect(html).toContain('content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"');
  });

  it("html, body 擋捏合；手機與平板的輸入框 16px", () => {
    const css = read("index.css");
    expect(css).toMatch(/html, body \{\s*touch-action: pan-x pan-y;/);
    expect(css).toMatch(/html\[data-device="phone"\][^{]*,\s*html\[data-device="tablet"\][^{]*\{\s*font-size: 16px;/);
  });
});

describe("觸控尺寸（mobile-tablet.md 第 8 節）", () => {
  it("觸控裝置的按鈕、輸入框至少 44px（index.css 的 pointer: coarse 規則還在，ADR 0044）", () => {
    const css = read("index.css");
    expect(css).toMatch(/--touch-min: 44px;/);
    expect(css).toMatch(/@media \(pointer: coarse\)[\s\S]*?min-height: var\(--touch-min\);[\s\S]*?min-width: var\(--touch-min\);/);
    // 手機與平板模式（滑鼠縮窄視窗、或手動指定）也一樣。
    expect(css).toMatch(/html:not\(\[data-device="desktop"\]\) \{[\s\S]{0,400}min-height: var\(--touch-min\);[\s\S]{0,200}min-width: var\(--touch-min\);/);
  });

  it("不是 <button> 的選項（role=option、menuitem）用固定高度時要有 44px 以上的觸控高度（pointer-coarse:h-11…）", () => {
    const bad: string[] = [];
    for (const f of files(SRC).map(rel)) {
      // 開頭標籤裡常有 onClick={() => …}，`=>` 的 > 不能當成標籤結尾。
      for (const m of strip(read(f)).matchAll(/<(\w+)\b(?:=>|[^<>])*?role="(option|menuitem)"(?:=>|[^<>])*>/g)) {
        const tag = m[0];
        if (m[1] === "button") continue; // 全域規則已讓觸控裝置的按鈕 ≥ 44px
        if (/\b(h|min-h)-(6|7|8|9|10)\b/.test(tag) && !/(pointer-coarse:(min-)?h-(11|12|14)\b|pointer-coarse:h-\(--control-h\))/.test(tag)) bad.push(f);
      }
    }
    expect(bad, "這些選項在手機與平板上太矮，手指點不準").toEqual([]);
  });
});

describe("沒有 hover 的裝置（mobile-tablet.md）", () => {
  it("游標移上去才出現的東西（opacity-0 + hover:opacity-100），觸控裝置一律常駐（pointer-coarse:opacity-100）", () => {
    const bad = offenders((t) => classStrings(t).some((c) => /\bopacity-0\b/.test(c) && /hover[^\s]*:opacity-100/.test(c) && !c.includes("pointer-coarse:opacity-100")));
    expect(bad).toEqual([]);
  });

  it("游標移上去才顯示的區塊（hidden + group-hover:flex／block）不能是唯一入口", () => {
    const bad = offenders((t) => classStrings(t).some((c) => /\b(hidden|invisible)\b/.test(c) && /group-hover[^\s]*:(flex|block|inline-flex|visible)/.test(c) && !/pointer-coarse:(flex|block|inline-flex|visible)/.test(c)));
    expect(bad).toEqual([]);
  });
});

describe("視窗與鍵盤（mobile-tablet.md 第 8 節）", () => {
  it("不用 100vh／h-screen：手機瀏覽器的網址列與 iOS 主畫面 App 會讓它比實際螢幕高或矮", () => {
    const bad = files(SRC, /\.(tsx?|css)$/)
      .map(rel)
      .filter((f) => /\b(min-h|max-h|h)-screen\b|100vh/.test(strip(read(f))));
    expect(bad).toEqual([]);
  });

  it("「/」指令、「@」提及經過 placeFloating；Popover（shadcn Popover）讓出視窗控制列與螢幕鍵盤，手機是貼底面板", () => {
    for (const f of ["pages/kb/SlashCommand.tsx", "pages/kb/PageMention.tsx"]) expect(read(f), f).toContain("placeFloating(");
    // Popover 改用 kit 的 Popover（ADR 0055）：定位與避開螢幕鍵盤（visualViewport）由 kit 處理；手機（isPhone）才用底部面板
    const pop = read("components/app/Popover.tsx");
    for (const needle of ['from "@kit/UI"', "anchorRef", "sheetOnTouch={isPhone}"]) expect(pop, needle).toContain(needle);
  });
});

describe("手機的底部分頁列（mobile-tablet.md 第 8 節）", () => {
  it("Shell 把底部分頁列的實際高度寫進 --bottom-nav-h", () => {
    expect(read("components/app/Shell.tsx")).toMatch(/setProperty\("--bottom-nav-h"/);
  });

  it("貼著視窗底部的 fixed 元素（提示等）要停在底部分頁列上方", () => {
    const bad = offenders((t, f) => f !== "components/app/Shell.tsx" && classStrings(t).some((c) => /\bfixed\b/.test(c) && /\bbottom-/.test(c) && !c.includes("--bottom-nav-h")));
    expect(bad, "這些元素在手機上會蓋住底部分頁列").toEqual([]);
    expect(read("components/app/Toaster.tsx")).toContain('from "@kit/UI"'); // 底部位置由 kit 的 .ui-toaster 讀 --ui-bottom-nav-h（Shell 寫入）
  });
});

describe("放不下的列改橫向捲動（design.md 6.1、mobile-tablet.md 第 8 節）", () => {
  it("橫向捲動列都用 useScrollStrip（目前項目捲進畫面、可捲的一側淡出）", () => {
    // 例外：SettingsJump（專案設定的區塊跳轉）是自帶底色的黏頂列，淡出會連底色一起淡掉；它沒有「目前項目」。
    const bad = offenders((t) => classStrings(t).some((c) => /\bno-scrollbar\b/.test(c) && /\boverflow-x-auto\b/.test(c)) && !/useScrollStrip|<ScrollStrip\b/.test(t), ["pages/project/SettingsTab.tsx"]);
    expect(bad).toEqual([]);
  });

  it("橫向捲動列只能橫向捲：鎖住縱向（overflow-y-hidden）、滑到底不連動整頁（overscroll-x-contain）", () => {
    // overflow-x: auto 會讓 overflow-y 也變成 auto；內容只要比列高 1px（觸控 40px 的分頁放進 36px 的列），
    // 手機上直向滑過頂列就會把這一條上下推動，而不是捲動頁面（專案頂列的捲動錯誤，mobile-tablet.md M7）。
    const bad = offenders((t) => classStrings(t).some((c) => /\bno-scrollbar\b/.test(c) && /\boverflow-x-auto\b/.test(c) && !(/\boverflow-y-hidden\b/.test(c) && /\boverscroll-x-contain\b/.test(c))));
    expect(bad).toEqual([]);
  });

  it("邊緣淡出由 kit 的 .ui-scrollstrip／.ui-tabs 依 data-overflow（left／right／both）負責，不再自己寫遮罩", () => {
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    for (const edge of ["left", "right", "both"]) expect(kitCss).toContain(`[data-overflow="${edge}"]`);
    expect(read("index.css")).not.toContain("[data-overflow");
  });
});

describe("捲動時黏頂列蓋住內容（design.md 6.1 疊層順序）", () => {
  it("黏頂列在內容（≤ z-10）之上、平板側邊欄遮罩（z-20）之下；疊在第一層下方的列（z-[14]）不蓋過第一層（z-[15]）", () => {
    // 次要列在手機不黏頂、會捲進第一層下方；同層又出現在後面，就會畫在第一層上面（2026/11/27 電路分頁實測）。
    expect(read("components/app/PageBar.tsx")).toContain('${secondary ? "z-[14]" : "z-[15]"}');
    expect(read("pages/project/SettingsTab.tsx")).toMatch(/sticky top-\[var\(--pagebar-h,44px\)\] z-\[14\]/);
  });

  it("頁面內容不用高於 z-10 的疊層，除非是 fixed 浮層、浮動選單，或包在 isolate 的容器裡", () => {
    // 原本黏頂列 z-10 與內容同層，捲動時 KiCad 預覽的「全螢幕」按鈕（absolute z-10）畫在專案頂列上。
    // 例外：BubbleToolbar 是跟著選取文字的浮動工具列與其下拉，本來就要浮在頂列之上。
    const bad = offenders(
      (t, f) => f.startsWith("pages/") && !/\bisolate\b/.test(t) && classStrings(t).some((c) => /\bz-(20|30|40|50|\[(1[1-9]|[2-9]\d)\])\b/.test(c) && !/\bfixed\b/.test(c)),
      ["pages/kb/BubbleToolbar.tsx"],
    );
    expect(bad, "這些頁面的元件捲到頂列下方時會蓋住頂列").toEqual([]);
  });
});

describe("用 useDevice 判斷裝置（mobile-tablet.md）", () => {
  it("只有 lib/device.ts 監聽 pointer／寬度的 media query；其他地方用 useDevice() 或 Tailwind 的 pointer-coarse:", () => {
    const bad = offenders((t) => /matchMedia\(\s*["'`]\((pointer|any-pointer|hover|min-width|max-width)/.test(t), ["lib/device.ts"]);
    expect(bad).toEqual([]);
  });
});

describe("觸控尺寸規則不能把 Radix 勾選框與開關拉變形（mobile-tablet.md 第 8 節、ADR 0044、0045）", () => {
  // shadcn 的 Checkbox／Switch 是 <button role="checkbox|switch">，外觀固定 16px（開關 32×18），點擊區靠 ::after 向外延伸。
  // 任何對 button 設 min-height／min-width 的觸控規則若沒排除它們，勾選框會被拉成 16×44 的細長框（v0.6.1 的「已封存」）。
  it("index.css 裡對 button 設最小尺寸的規則，都排除 role=switch 與 role=checkbox", () => {
    const css = strip(read("index.css"));
    const bad: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = (m[1] ?? "").trim();
      if (!/min-(height|width)\s*:/.test(m[2] ?? "")) continue;
      if (!/\bbutton\b/.test(selector) || /\.prose-kb|\.touch-link|code-block-bar|callout/.test(selector)) continue;
      // 只看直接以 button 為目標、沒有進一步限定（:has、屬性、class）的規則
      for (const part of selector.split(/,(?![^(]*\))/)) {
        const p = part.trim();
        if (/\bbutton(?!\s*[.#\[])/.test(p) && !/\[role="(switch|checkbox)"\]|:has\(/.test(p) && !/\bbutton\[/.test(p)) bad.push(p.replace(/\s+/g, " ").slice(0, 160));
      }
    }
    expect(bad, "這些觸控規則會把 Radix 勾選框／開關拉變形；在 :not(...) 加上 [role=\"switch\"], [role=\"checkbox\"]").toEqual([]);
  });
});

describe("下拉要有碰撞處理（mobile-tablet.md M5）", () => {
  it("不用沒有碰撞處理的 absolute top-full 下拉；用 Popover，或 useDropdownPlacement 翻轉", () => {
    const bad = offenders((t, f) => {
      if (f === "lib/useDropdownPlacement.ts") return false;
      return classStrings(t).some((c) => /\babsolute\b/.test(c) && /(^|\s)top-full(\s|$)/.test(c)) && !t.includes("useDropdownPlacement");
    });
    expect(bad, "固定往下展開的下拉在手機清單靠下時會被底部分頁列蓋住，改用 components/app/Popover，或用 useDropdownPlacement").toEqual([]);
  });
});

describe("側邊欄導覽列不被壓扁（mobile-tablet.md 第 8 節）", () => {
  it("側邊欄 flex 欄裡的列與群組標題都 shrink-0；頁面樹圖示鈕用 touch-compact", () => {
    // 內容比螢幕高時，flex 欄會把沒有 shrink-0 的列壓成 20px（v0.6.5 平板的「收件匣／總覽」）。
    expect(read("components/app/Shell.tsx")).toMatch(/const navItem = [\x60]flex h-8 shrink-0 /);
    expect(read("components/app/PageSidebar.tsx")).toMatch(/const rowBtn = [\x60]flex h-8 shrink-0 /);
    expect(read("components/app/PageSidebar.tsx")).toMatch(/const groupLabel = "[^"]*min-h-7[^"]*!shrink-0/);
    // 三顆圖示鈕併排，不能每顆都撐到 44px 寬把標題擠成「TP…」。
    expect(read("components/app/PageTree.tsx")).toContain("touch-compact");
    expect(read("index.css")).toMatch(/\.touch-compact \{ min-width: 2\.25rem/);
  });
});

describe("元件尺寸階層（mobile-tablet.md M11、舊版 component-sizing.md（已由 RTnexen UI Kit 取代，ADR 0055））", () => {
  const css = read("index.css");
  it("階層的 token 在桌面與觸控兩處都有定義，且觸控的 M 可見 40px、S 32px、L 48px（ADR 0046）", () => {
    for (const t of ["--control-h", "--control-h-lg", "--control-h-s", "--control-fs", "--control-icon", "--check-size", "--switch-w", "--switch-h", "--switch-thumb"]) {
      const n = css.split(t + ":").length - 1;
      expect(n, t + " 要有桌面值與兩處觸控覆寫").toBe(3);
    }
    expect(css).toMatch(/--control-h: 2\.5rem;/);
    expect(css).toMatch(/--control-h-s: 2rem;/);
    expect(css).toMatch(/--control-fs: 1rem;/);
    expect(css).toMatch(/--control-h-lg: 3rem;/);
  });

  it("基礎元件掛 ctl 標記：按鈕、輸入框、文字框、下拉、選單項目", () => {
    // 按鈕、輸入框、文字框的階層與觸控尺寸由 RTnexen UI Kit 的 .ui-btn／.ui-input／.ui-textarea 負責（ADR 0055）；下拉仍是 ctl。
    expect(read("components/ui/button.tsx")).toMatch(/"ui-btn ui-hit-ext"/);
    expect(read("components/ui/input.tsx")).toMatch(/"ui-input"/);
    expect(read("components/ui/textarea.tsx")).toMatch(/"ui-textarea"/);
    expect(read("components/app/Popover.tsx")).toMatch(/KitMenuItem[\s\S]*ctl-row/); // 選單項目是 kit 的 MenuItem（.ui-menuitem），保留 ctl-row 標記
  });

  it("切換器的外框高度由項目的 token 算出（不再用 pointer-coarse 各寫一個高度）", () => {
    // 切換器與分頁的尺寸階層、觸控點擊區由 kit 的 .ui-segment／.ui-tab 負責（ADR 0055）
    const seg = read("components/app/Segmented.tsx");
    expect(seg).toContain('from "@kit/UI"');
    expect(seg).not.toMatch(/pointer-coarse:h-1[0-9]/);
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    // kit 0.5.0 起統一標準控制項高度：分頁與按鈕同高（--ui-control-h），切換器的項目比外框矮 4px
    expect(kitCss).toMatch(/\.ui-segment \{[^}]*height: calc\(var\(--ui-control-h\) - 4px\)/);
    expect(kitCss).toMatch(/\.ui-tab \{[^}]*height: var\(--ui-control-h\)/);
  });

  it("S 階層與 XS 標記的點擊區補到 44px：.hit-ext、勾選框與開關", () => {
    expect(css).toMatch(/\.hit-ext::after \{[^}]*var\(--touch-min\)/);
    expect(css).toMatch(/\[data-slot="checkbox"\] \{ width: var\(--check-size\)/);
    expect(css).toMatch(/\[data-slot="switch"\] \{ width: var\(--switch-w\)/);
  });

  it("可見尺寸小於 44px 的觸控目標不被全域 44px 規則撐大（.hit-ext、kit 的 .ui-hit-ext 在排除清單）", () => {
    expect((css.match(/\.hit-ext, \.ui-hit-ext, \.ctl/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it("控制項在觸控時高度吃 token：.ctl 40、.ctl-lg 48、.ctl-xs 32，選單列不補偽元素（.ctl-row）", () => {
    expect(css).toMatch(/\.ctl \{ min-height: var\(--control-h\);/);
    expect(css).toMatch(/\.ctl-lg \{ min-height: var\(--control-h-lg\);/);
    expect(css).toMatch(/\.ctl-xs \{ min-height: var\(--control-h-s\);/);
    expect(css).toMatch(/button\.ctl:not\(\.ctl-row\)::after \{[^}]*var\(--touch-min\)/);
    expect(read("components/ui/button.tsx")).toMatch(/ui-btn--l/);
    expect(read("components/app/Tabs.tsx")).toMatch(/ui-tab ui-hit-ext/); // 分頁的 44px 點擊區是 kit 的 .ui-tab（觸控 min-height 44）
    expect(read("components/app/Popover.tsx")).toMatch(/ctl-row/);
  });

  it("頁面不用 pointer-coarse:h-12 這類自己決定標準控制項的高度", () => {
    const bad: string[] = [];
    for (const f of files(SRC).map(rel)) {
      if (f.endsWith(".test.ts") || f.endsWith(".test.tsx")) continue;
      if (/pointer-coarse:h-1[2-9]\b/.test(strip(read(f)))) bad.push(f);
    }
    expect(bad, "高度改用 舊版 component-sizing.md（已由 RTnexen UI Kit 取代，ADR 0055） 的階層 token").toEqual([]);
  });
});
describe("手機的底部面板（舊版 mobile-tablet.md（已由 RTnexen UI Kit 取代，ADR 0055） M13、ADR 0047）", () => {
  it("選單與篩選的底部面板有把手（可向下滑關閉、可點）、橫放時左右讓出安全區", () => {
    // 浮層的手機底部面板是 kit 的 BottomSheet（把手 .ui-sheet-grabber、安全區 padding 在 kit 的 .ui-sheet）
    expect(read("components/app/Popover.tsx")).toContain("sheetOnTouch={isPhone}");
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    expect(kitCss).toContain(".ui-sheet-grabber");
    expect(kitCss).toContain("env(safe-area-inset-left");
    expect(kitCss).toContain("env(safe-area-inset-right");
    // 不能只靠手勢：kit 的底部面板可由遮罩點擊與 Esc 關閉（useModalDialog）
  });

  it("手機的確認視窗是貼底面板，按鈕滿版，左右與底部讓出安全區", () => {
    // 確認視窗是 RTnexen UI Kit 的 ConfirmDialog：觸控或窄螢幕自動變成貼底面板、按鈕滿版，安全區由 kit 的 CSS 處理（ADR 0055）。
    expect(read("components/app/ConfirmDialog.tsx")).toContain('from "@kit/UI"');
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    expect(kitCss).toContain(".ui-dialog--confirm");
    expect(kitCss).toContain("env(safe-area-inset-bottom");
  });

  it("手機底部分頁列（浮動膠囊）：目前項目的圖示加粗（不單靠顏色），每格 48px 高，其餘項目標籤保留給螢幕閱讀器", () => {
    const shell = read("components/app/Shell.tsx");
    expect(shell).toMatch(/\[&_svg\]:stroke-2/);
    expect(shell).toMatch(/flex h-12 min-w-12 items-center/);
    expect(shell).toMatch(/"sr-only"/);
  });

  it("手機底部分頁列有橫向滑動手勢，但只是捷徑：每格仍是連結或按鈕，連結不可被瀏覽器原生拖曳取消", () => {
    const shell = read("components/app/Shell.tsx");
    expect(shell).toContain("useBarSwipe");
    // 拖曳中版面固定、藥丸 1:1 跟著手指：data-active 是真正的目前項目，不是手指下的那一格
    expect(shell).toMatch(/follow: navX/);
    expect(shell).toMatch(/data-tab data-active=\{real\}/);
    expect(shell).toMatch(/draggable=\{false\} data-tab/);
    expect(shell).toMatch(/onClick=\{\(\) => setPaletteOpen\(true\)\}/);
  });
});

describe("頁面頂列在手機與平板不換成第二排（mobile-tablet.md M12）", () => {
  // 單列放得下的頁面（選項少、沒有多個下拉）：收件匣只有 2 個選項的切換。
  const SMALL = new Set(["pages/InboxPage.tsx"]);
  const pages = files(join(SRC, "pages")).filter((p) => /<PageBar[\s>]/.test(readFileSync(p, "utf8")));
  it("有 PageBar 的頁面都找得到，且 PageBarFilters 存在", () => {
    expect(pages.length).toBeGreaterThan(5);
    expect(read("components/app/PageBarFilters.tsx")).toMatch(/useDevice\(/);
  });
  it("PageBar 在手機預設單列不換行；只有分頁自成一列的頂列（wrap）與次要工具列可以換行", () => {
    const bar = read("components/app/PageBar.tsx");
    expect(bar).toContain('max-md:flex-nowrap md:flex-wrap');
    const wrapUsers: string[] = [];
    for (const p of pages) if (/<PageBar wrap[ >]/.test(readFileSync(p, "utf8"))) wrapUsers.push(rel(p));
    wrapUsers.sort();
    expect(wrapUsers, "新增 wrap 前先確認頂列真的有 basis-full 的分頁列").toEqual(["pages/project/ProjectPage.tsx", "pages/settings/SettingsNav.tsx"]);
  });
  for (const p of pages) {
    if (SMALL.has(rel(p))) continue;
    it(`${rel(p)}：頂列裡的 Select／Segmented 都在 PageBarFilters 之內`, () => {
      const text = strip(readFileSync(p, "utf8"));
      for (const m of text.matchAll(/<PageBar[\s>][\s\S]*?<\/PageBar>/g)) {
        const outside = m[0].replace(/<PageBarFilters[\s>][\s\S]*?<\/PageBarFilters>/g, "");
        expect(outside).not.toMatch(/<(Select|Segmented)[\s>]/);
      }
    });
  }
});

describe("裁切容器不可被捲動（mobile-tablet.md M14）", () => {
  const css = readFileSync(join(SRC, "index.css"), "utf8");
  it("Shell 的外框與欄位用 overflow-clip，不會被 scrollIntoView 或聚焦推上去", () => {
    const shell = read("components/app/Shell.tsx");
    expect(shell).toContain("fixed inset-x-0 top-0 flex flex-col overflow-clip");
    expect(shell).toContain('"flex min-h-0 flex-1 overflow-clip"');
    expect(shell).toContain("flex h-full flex-col overflow-clip bg-container");
  });
  it("Reveal 的內層用 overflow: clip、欄寬固定 minmax(0, 1fr)", () => {
    expect(css).toMatch(/\[data-motion="reveal"\] > \* \{[^}]*overflow: clip/);
    expect(css).toMatch(/\[data-motion="reveal"\] \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });
});

describe("手機與平板的底部分頁列與工具箱（display-modes.md 第 3 節、ADR 0048）", () => {
  it("平板與手機用同一套膠囊導覽；搜尋格換成工具箱，工具箱列出所有頁面，且方格／圖示尺寸統一、支援整張面板下拉收合", () => {
    const shell = read("components/app/Shell.tsx");
    expect(shell).toContain("const touchNav = isPhone || (isTablet && !spanned)");
    expect(shell).toMatch(/key: "toolbox"/);
    expect(shell).not.toMatch(/key: "search", href: null/);
    const box = read("components/app/Toolbox.tsx");
    for (const href of ['"/inbox"', '"/"', '"/projects"', '"/kb"', '"/calendar"']) expect(box).toContain(`href: ${href}`);
    expect(box).toContain("useSettingsGroups");
    // 工具箱是 kit 的 BottomSheet 加 ToolTile 方格（ADR 0055）：把手、方格與圖示尺寸統一由 kit 的 .ui-sheet／.ui-tile 負責
    expect(box).toContain("<BottomSheet");
    expect(box).toContain("<ToolTile");
  });
});

describe("三種顯示模式統一規範（舊版 display-modes.md（已由 RTnexen UI Kit 取代，ADR 0055） D1–D5、M15–M16、ADR 0050）", () => {
  it("D1：主要多欄頁面主容器使用 @container 容器查詢", () => {
    for (const f of ["pages/OverviewPage.tsx", "pages/ProjectsPage.tsx", "pages/project/ProjectPage.tsx", "pages/settings/SettingsNav.tsx"]) {
      expect(read(f), f).toContain("@container");
    }
  });

  it("D2：平板直／橫單一真相由 lib/device.ts 輸出 data-tablet-layout 與 isTabletLandscape，CSS 不另用 orientation 覆寫平板膠囊", () => {
    const dev = read("lib/device.ts");
    expect(dev).toContain("dataset.tabletLayout");
    expect(dev).toContain("isTabletLandscape");
    const css = read("index.css");
    expect(css).toContain('html[data-device="tablet"][data-tablet-layout="landscape"]');
    expect(css).not.toMatch(/@media \(orientation: landscape\) \{\s*html\[data-device="tablet"\]/);
    expect(read("components/app/Shell.tsx")).toContain("isTabletLandscape");
    expect(read("pages/calendar/CalendarPage.tsx")).toContain("isTabletLandscape");
  });

  it("D3：Esc 攔截檢查 Radix 對話框 [role=dialog]/[role=alertdialog]，不再殘留已淘汰的 dialog[open]", () => {
    expect(offenders((t) => t.includes('dialog[open]'))).toEqual([]);
    expect(read("components/app/Shell.tsx")).toContain('[role="dialog"], [role="alertdialog"]');
    expect(read("components/app/ExpandPanel.tsx")).toContain('[role="dialog"], [role="alertdialog"]');
  });

  it("D4：觸控左側抽屜附關閉鈕、外框不重複墊平板底部安全區，手機與平板頂端精簡列不出現選單鈕與品牌字", () => {
    const shell = read("components/app/Shell.tsx");
    expect(shell).toContain("renderSidebar(false, true)");
    expect(shell).toContain('touchNav ? "" : "pb-[env(safe-area-inset-bottom)]"');
    const hdrStart = shell.indexOf("<header className=");
    const hdr = shell.slice(hdrStart, shell.indexOf("</header>", hdrStart));
    expect(hdr).not.toContain('t("app.name")');
    expect(hdr).not.toContain('t("nav.menu")');
  });

  it("D5：按鈕連結（a.ctl）與按鈕觸控對等；CommandPalette 與 Drawer 避讓螢幕鍵盤與安全區；ExpandPanel 讓出左右安全區", () => {
    const css = read("index.css");
    expect(css).toContain("a.inline-flex:is(.h-8, .h-9):not(.ctl)");
    expect(css).toMatch(/a\.ctl:not\(\.ctl-row\)::after \{[^}]*var\(--touch-min\)/);
    // 指令面板改用 kit 的 CommandPalette（ADR 0055）：手機全高底部面板與避開螢幕鍵盤（--ui-kb-inset）由 kit 處理
    expect(read("components/app/CommandPalette.tsx")).toContain('from "@kit/UI"');
    expect(readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8")).toContain("--ui-kb-inset");
    // 抽屜是 kit 的 Drawer（ADR 0055）：避開螢幕鍵盤（--ui-kb-inset）、安全區與視窗按鈕（--ui-titlebar-h）都在 kit 的 .ui-drawer
    expect(read("components/app/ui.tsx")).toContain("<KitDrawer");
    const kitCss = readFileSync(join(SRC, "../../../docs/design-system/ui-kit/ui.css"), "utf8");
    expect(kitCss).toMatch(/\.ui-drawer \{[^}]*env\(safe-area-inset-right/);
    expect(kitCss).toMatch(/\.ui-drawer \{[^}]*var\(--ui-titlebar-h/);
    const exp = read("components/app/ExpandPanel.tsx");
    expect(exp).toContain("env(safe-area-inset-right)");
    expect(exp).toContain("env(safe-area-inset-left)");
  });

  it("M6 補充：日曆主內容在 #main 內（位於膠囊上方），不再重複墊 --bottom-nav-h", () => {
    expect(read("pages/calendar/CalendarPage.tsx")).not.toContain("--bottom-nav-h");
  });

  it("M15：平板橫式（isTabletLandscape）啟用總覽、日曆、元件庫與專案知識庫雙欄並排", () => {
    for (const f of ["pages/OverviewPage.tsx", "pages/calendar/CalendarPage.tsx", "pages/project/ComponentLibrary.tsx", "pages/project/ProjectKb.tsx"]) {
      expect(read(f), f).toContain("isTabletLandscape");
    }
  });

  it("總覽三模式架構：手機與平板依裝置採焦點分區、任務次要篩選收進浮層、優先提示支援收折", () => {
    const ov = read("pages/OverviewPage.tsx");
    expect(ov).toContain("useDevice()");
    expect(ov).toContain("isPhone");
    expect(ov).toContain("isTabletLandscape");
    expect(read("pages/overview/Tasks.tsx")).toContain("<Popover");
    expect(read("pages/overview/Top.tsx")).toContain("<Reveal");
  });

  it("M16：專案列表頂列篩選在新增按鈕之前，不以 order-last 在手機與桌面顛倒順序", () => {
    const proj = read("pages/ProjectsPage.tsx");
    expect(proj).not.toContain("md:order-last");
    const bar = proj.slice(proj.indexOf("<PageBar>"), proj.indexOf("</PageBar>"));
    expect(bar.indexOf("<PageBarFilters")).toBeGreaterThan(-1);
    expect(bar.indexOf('t("project.new")')).toBeGreaterThan(bar.indexOf("<PageBarFilters"));
  });

  it("三模式按鈕與互動元件：pointer-coarse 同步手動模式、PageBar 按鈕只在手機收成圖示、圖面工具列與資料庫工具列具完整點擊區與無障礙標籤", () => {
    const css = read("index.css");
    expect(css).toContain("@custom-variant pointer-coarse");
    expect(css).toContain('html[data-device="phone"] .phone-sr-only');
    expect(offenders((t) => t.includes("max-md:sr-only"))).toEqual([]);
    expect(read("components/app/Shell.tsx")).toContain("const iconButton = `ctl ");
    expect(read("pages/project/DrawingViewer.tsx")).toContain("ctl-xs hit-ext");
    const db = read("pages/kb/database/DatabaseView.tsx");
    expect(db).toContain("aria-label={label}");
    expect(db).toContain('className="sr-only"');
  });

  it("手機去噪與任務工具列收斂：WorkItems 觸控篩選收進 Popover、手機列不擠多顆前置鈕，總覽無公告不顯示空框", () => {
    const wi = read("pages/project/WorkItems.tsx");
    expect(wi).toContain("useDevice()");
    expect(wi).toContain("<Popover");
    expect(wi).toContain("editable && !isPhone");
    expect(read("pages/overview/Top.tsx")).toContain("(!canManage || isPhone)");
  });

  it("M17：auto-fill／auto-fit 網格的 minmax(Npx, 1fr) 必須包 min(Npx, 100%)，避免手機溢出", () => {
    const bad = offenders((t) => /repeat\(auto-(?:fill|fit),\s*minmax\(\d+px,/.test(t));
    expect(bad, "這些網格在窄手機會水平溢出；請改用 minmax(min(Npx,100%),1fr)").toEqual([]);
  });

  it("M18–M19：成員表格對齊與最小欄寬不超過 @3xl（48rem），凍結首欄在手機限寬", () => {
    const members = read("pages/settings/MembersRolesPage.tsx");
    expect(members).toContain("overflow-hidden rounded-card");
    expect(members).toContain("justify-start");
    expect(members).not.toMatch(/role="cell"[^>]*justify-end/);
    expect(members).toContain("w-full sm:w-44");
    const tab = read("pages/project/SettingsTab.tsx");
    expect(tab).toMatch(/sticky left-0[^>]*max-w-4[04]/);
  });
});

describe("字級下限與點擊區（display-modes.md 3.4、component-sizing.md 第 5 節）", () => {
  const css = strip(read("index.css"));
  it("最小字級 text-2xs 不小於 12px（中文字在 11px 以下難以辨識）", () => {
    const m = css.match(/--text-2xs:\s*([\d.]+)rem/);
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(0.75);
    expect(files(SRC).filter((f) => /text-\[(?:[0-9]|1[01])px\]/.test(read(rel(f)))).map(rel)).toEqual([]);
  });
  it(".hit-ext 的 position 在 @layer 裡，元件的 absolute 才不會被蓋成 relative", () => {
    expect(css).toMatch(/@layer components\s*\{\s*\.hit-ext\s*\{\s*position:\s*relative;\s*\}\s*\}/);
    expect(css).not.toMatch(/^\.hit-ext\s*\{\s*position:\s*relative;/m);
  });
  it("滑鼠的小圖示鈕、勾選框、開關點擊區至少 24px（WCAG 2.5.8）", () => {
    expect(css).toMatch(/^\.hit-ext::after\s*\{[^}]*24px/m);
    expect(css).toMatch(/^:is\(\[role="switch"\], \[role="checkbox"\]\)::after\s*\{[^}]*24px/m);
  });
});
