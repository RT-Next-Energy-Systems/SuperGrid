// 防止「同一種能力出現不同 UI」再次發生（UX-1、design.md 7.2、ADR 0035）。
// 規則：下拉單選只能用 Select、不用瀏覽器的 prompt／confirm／alert、頁面不自刻 role="menu"／"listbox"、
// 行內改名與複製走共用的 InlineRename 與 copyText。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

function offenders(test: (text: string, file: string) => boolean, allow: string[] = []) {
  return files(SRC)
    .map((f) => f.slice(SRC.length + 1).replaceAll("\\", "/"))
    .filter((f) => !allow.includes(f))
    .filter((f) => test(readFileSync(join(SRC, f), "utf8"), f));
}

describe("同一種能力只有一套 UI", () => {
  it("原生 <select> 只出現在 components/app/Select.tsx", () => {
    expect(offenders((t) => /<select\b/.test(t.replace(/\/\/.*$/gm, "")), ["components/app/Select.tsx"])).toEqual([]);
  });

  it("不使用 window.prompt、window.confirm、window.alert", () => {
    expect(offenders((t) => /(^|[^.\w])(prompt|confirm|alert)\(|\bwindow\.(prompt|confirm|alert)\(/.test(t.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")))).toEqual([]);
  });

  it("頁面不自刻 role=menu／listbox（浮層用 Popover + MenuItem，快速選單用 PickerMenu）", () => {
    // 例外（design.md 7.2）：PickerMenu 與 SuggestionPanel 是標準元件本身；BubbleToolbar 的「轉換為」下拉需要不搶編輯器焦點，容器自刻但項目用 MenuItem；
    // CommandPalette（搜尋框與結果）、資料庫儲存格的選項編輯器、Git 樹狀圖的提交清單是各自獨立的能力。
    const allow = ["components/app/PickerMenu.tsx", "components/app/SuggestionPanel.tsx", "pages/kb/BubbleToolbar.tsx", "components/app/CommandPalette.tsx", "pages/kb/database/cells.tsx", "pages/project/GitGraph.tsx"];
    expect(offenders((t) => /role="(menu|listbox)"/.test(t), allow)).toEqual([]);
  });

  it("分頁切換只有 Tabs 一套（頁面不自刻 role=tablist／tab）", () => {
    // 例外：資料庫的檢視分頁是 Notion 式底線分頁，帶拖曳排序與重新命名，是另一種能力。
    expect(offenders((t) => /role="(tablist|tab)"/.test(t), ["components/app/Tabs.tsx", "pages/kb/database/DatabaseView.tsx"])).toEqual([]);
  });

  it("專案頁的清單／看板用 layout 參數，不佔用分頁的 view 參數", () => {
    // 程式、電路分頁的 ?view= 是 Issue／預覽／圖等分頁；WorkItems 若也用 view，選看板時會被當成不存在的分頁而跳走。
    expect(readFileSync(join(SRC, "pages/project/WorkItems.tsx"), "utf8")).not.toMatch(/(get|setParam)\(\s*"view"/);
  });

  it("分組導覽只有 SideNav 一套：設定側欄與窄螢幕分頁吃同一份分組，群組標題不自刻", () => {
    const nav = readFileSync(join(SRC, "pages/settings/SettingsNav.tsx"), "utf8");
    expect(nav).toMatch(/<SideNav\b/);
    expect(nav).not.toMatch(/<nav\b/);
    // 窄螢幕的分頁帶 group 欄位（Tabs 會插入小字標題與分隔線）。
    expect(nav).toMatch(/group:\s*g\.label/);
    // 群組標題的樣式只寫在 SideNav／Tabs：頁面不自己用 <p> 做「小字灰色標題」再接一串連結。
    expect(offenders((t) => /<p className="[^"]*px-3 text-xs[^"]*text-muted-foreground">\{t\("settings\./.test(t))).toEqual([]);
    // 每個群組必須有標題（型別上 label 為必填）。
    expect(readFileSync(join(SRC, "components/app/SideNav.tsx"), "utf8")).toMatch(/label: string;/);
  });

  it("複製文字一律走 copyText，不直接呼叫 navigator.clipboard", () => {
    expect(offenders((t) => /navigator\.clipboard/.test(t), ["lib/clipboard.ts"])).toEqual([]);
  });

  it("Select 沿用共用樣式：styles.ts 不再匯出 select 樣式", () => {
    expect(readFileSync(join(SRC, "components/app/styles.ts"), "utf8")).not.toMatch(/export const select\b/);
  });
});
