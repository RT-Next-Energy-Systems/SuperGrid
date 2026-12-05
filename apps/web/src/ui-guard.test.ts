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
    expect(offenders((t) => /<select\b/.test(t.replace(/\/\/.*$/gm, "")), ["components/app/Select.tsx", "components/ui/native-select.tsx"])).toEqual([]);
  });

  it("不使用 window.prompt、window.confirm、window.alert", () => {
    expect(offenders((t) => /(^|[^.\w])(prompt|confirm|alert)\(|\bwindow\.(prompt|confirm|alert)\(/.test(t.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")))).toEqual([]);
  });

  it("頁面不自刻 role=menu／listbox（浮層用 Popover + MenuItem，快速選單用 PickerMenu）", () => {
    // 例外（design.md 7.2）：PickerMenu 與 SuggestionPanel 是標準元件本身；BubbleToolbar 的「轉換為」下拉需要不搶編輯器焦點，容器自刻但項目用 MenuItem；
    // CommandPalette（搜尋框與結果）、資料庫儲存格的選項編輯器、Git 樹狀圖的提交清單是各自獨立的能力。
    const allow = ["components/app/PickerMenu.tsx", "components/app/Select.tsx", "components/app/SuggestionPanel.tsx", "pages/kb/BubbleToolbar.tsx", "components/app/CommandPalette.tsx", "pages/kb/database/cells.tsx", "pages/project/GitGraph.tsx"];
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

  it("點擊後不畫灰色焦點框：只用 focus-visible，且滑鼠／觸控後清掉（design.md 7.4、Issue #68）", () => {
    expect(offenders((t) => /\bfocus:ring-/.test(t))).toEqual([]);
    expect(readFileSync(join(SRC, "main.tsx"), "utf8")).toMatch(/dataset\.input/);
    expect(readFileSync(join(SRC, "index.css"), "utf8")).toMatch(/html\[data-input="pointer"\] :focus-visible/);
  });
});

// ===== UX 規範（docs/design-system/ux-guidelines.md、ADR 0044）：狀態、分頁、手機底部面板 =====
describe("狀態與回饋（ux-guidelines）", () => {
  const read = (f: string) => readFileSync(join(SRC, f), "utf8");

  it("骨架超過 400ms 才顯示", () => {
    const ui = read("components/app/ui.tsx");
    expect(ui).toMatch(/SKELETON_DELAY_MS = 400/);
    expect(ui).toMatch(/setTimeout\(\(\) => setShown\(true\), SKELETON_DELAY_MS\)/);
  });

  it("錯誤狀態有重試（404 除外）", () => {
    const ui = read("components/app/ui.tsx");
    expect(ui).toMatch(/onRetry\?: \(\) => void/);
    expect(ui).toContain('t("state.retry")');
    expect(ui).toMatch(/httpStatus !== 404/);
  });

  it("離線橫幅掛在 Shell", () => {
    expect(read("components/app/Shell.tsx")).toContain("<OfflineBanner />");
    expect(read("components/app/OfflineBanner.tsx")).toContain("useOnline");
  });

  it("手機的確認視窗與浮層是底部面板", () => {
    expect(read("components/app/ConfirmDialog.tsx")).toMatch(/isPhone \? "sheet" : "modal"/);
    expect(read("components/app/Popover.tsx")).toMatch(/if \(isPhone\)/);
    expect(read("components/app/Popover.tsx")).toContain("keyboardInset()");
  });

  it("頁面外層有錯誤邊界；確認視窗處理中停用按鈕；資料庫表格有 aria-sort 與分頁", () => {
    expect(read("App.tsx")).toContain("<ErrorBoundary");
    expect(read("components/app/ConfirmDialog.tsx")).toContain("disabled={busy}");
    expect(read("pages/kb/database/TableView.tsx")).toContain("aria-sort=");
    expect(read("pages/kb/database/DatabaseView.tsx")).toContain("<Pager ");
  });

  it("超過 20 筆的清單用 Pager（任務、專案、收件匣、成員、邀請）", () => {
    expect(read("components/app/Pager.tsx")).toMatch(/PAGE_SIZE = 20/);
    for (const f of ["pages/project/WorkItems.tsx", "pages/ProjectsPage.tsx", "pages/InboxPage.tsx", "pages/settings/MembersRolesPage.tsx", "pages/settings/InvitationsPage.tsx"]) expect(read(f), f).toContain("<Pager ");
  });
});

// ===== shadcn/ui（ADR 0045）：基礎元件一律來自 components/ui =====
describe("基礎元件是 shadcn/ui", () => {
  const read = (f: string) => readFileSync(join(SRC, f), "utf8");
  const uses: [string, string][] = [
    ["components/app/styles.ts", "@/components/ui/button"],
    ["components/app/ConfirmDialog.tsx", "@/components/ui/alert-dialog"],
    ["components/app/ui.tsx", "@/components/ui/sheet"],
    ["components/app/Popover.tsx", "@/components/ui/popover"],
    ["components/app/Toaster.tsx", "@/components/ui/sonner"],
    ["components/app/CommandPalette.tsx", "@/components/ui/command"],
    ["components/app/Select.tsx", "./Popover"],
    ["components/app/Switch.tsx", "@/components/ui/switch"],
    ["components/app/Segmented.tsx", "@/components/ui/toggle-group"],
    ["components/app/Tabs.tsx", "@/components/ui/tabs"],
    ["components/app/Pager.tsx", "@/components/ui/pagination"],
  ];
  it.each(uses)("%s 使用 %s", (file, mod) => {
    expect(read(file)).toContain(mod);
  });

  it("沒有原生 <dialog>、原生 checkbox，也沒有自己寫的 <input>／<textarea> 外觀（除了檔案選擇、隱藏欄位與編輯器內的特殊欄位）", () => {
    expect(offenders((t) => /<dialog\b/.test(t))).toEqual([]);
    expect(offenders((t) => /<input\b[^>]*type="checkbox"/.test(t), ["components/ui/checkbox.tsx"])).toEqual([]);
    // 還在用 styles.ts 的 input／textarea 字串當 className 的原生欄位：只剩 <Input>／<Textarea> 能用它。
    expect(offenders((t) => /<(input|textarea)\b[^>]*className=\{`?(\$\{)?(input|textarea)\b/.test(t))).toEqual([]);
  });

  it("components.json 與 @ 別名存在，cn() 來自 lib/utils", () => {
    expect(readFileSync(join(SRC, "../components.json"), "utf8")).toContain("new-york");
    expect(read("lib/utils.ts")).toContain("twMerge");
  });
});
