#!/usr/bin/env node
// 用法：node ui-kit/check-project.mjs <原始碼目錄，如 src> [--strict] [--json]；硬規則失敗 exit 1，軟規則只警告（--strict 轉失敗）。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2];
if (!root) { console.error("用法：check-project <原始碼目錄> [--strict]"); process.exit(2); }
const strict = process.argv.includes("--strict");
const SKIP = new Set(["node_modules", "ui-kit", "dist", "build", ".next", ".git"]);

const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    if (SKIP.has(n)) continue;
    const p = join(d, n);
    statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?|css)$/.test(n) && files.push(p);
  }
})(root);

const HARD = [
  [/!important/, "禁止 !important 覆寫 kit"],
  [/(^|[^\w-])\.ui-[\w-]+[^{}]*\{/m, "禁止在專案 CSS 重寫 .ui-* 樣式", /\.css$/],
  [/className=["'`][^"'`]*\bui-settings-row\b/, "設定列請用 SettingsCard／SettingsRow"],
  [/className=["'`][^"'`]*\bui-(pagebar|bottomnav|sidenav|shell)\b/, "版面請用 AppShell，不自行組 .ui-pagebar／.ui-bottomnav／.ui-sidenav"],
];
const SOFT = [
  [/\sstyle=\{\{/, "inline style：kit 元件不得用自訂樣式改外觀", /\.[jt]sx$/],
  [/#[0-9a-fA-F]{3,8}\b/, "寫死色碼：請用 --ui-* token", /\.css$/],
  [/<(nav|header|aside)[\s>]/, "原生 <nav>／<header>／<aside>：外殼用 AppShell，內容區地標用 <Landmark as label>", /\.[jt]sx$/],
  [/from\s+["']@solar-icons\/react/, "請透過專案單一 glyphs.ts 依 ui-kit/ICONS.md 語意鍵取用圖示，勿在一般元件直接匯入 @solar-icons/react", /^(?!.*(?:^|[\\/])(?:glyphs|icons)\.[jt]sx?$).*\.[jt]sx?$/],
];

const errors = [], warns = [];
let usesShell = false, usesKit = false;
for (const f of files) {
  const lines = readFileSync(f, "utf8").split(/\r?\n/);
  const rel = relative(root, f);
  if (/\.[jt]sx?$/.test(f)) {
    const t = lines.join("\n");
    usesShell ||= /<AppShell[\s>]/.test(t);
    usesKit ||= /ui-kit/.test(t);
  }
  const inDrawer = /\.[jt]sx$/.test(f) && /<Drawer[\s>]/.test(lines.join("\n"));
  lines.forEach((line, i) => {
    if (/KIT-GAP/.test(line)) return;
    if (inDrawer && /pinned=["{']*bottom/.test(line)) warns.push(`${rel}:${i + 1} Drawer 內的主要動作請用 <Drawer footer>（pinned="bottom" 被 form／wrapper 包住時無法貼齊抽屜底端）`);
    for (const [re, msg, only] of HARD) if ((!only || only.test(f)) && re.test(line)) errors.push(`${rel}:${i + 1} ${msg}`);
    for (const [re, msg, only] of SOFT) if ((!only || only.test(f)) && re.test(line)) warns.push(`${rel}:${i + 1} ${msg}`);
  });
}
if (usesKit && !usesShell) errors.push("全專案沒有任何 <AppShell>：所有頁面必須包在 AppShell 內");

const asJson = process.argv.includes("--json");
if (asJson) console.log(JSON.stringify({ errors, warns }));
else warns.forEach((w) => console.warn("WARN ", w));
if (!asJson) errors.forEach((e) => console.error("FAIL ", e));
const fail = errors.length > 0 || (strict && warns.length > 0);
if (!asJson) console.log(fail ? `FAIL：${errors.length} 項硬規則、${warns.length} 項警告` : `PASS（${files.length} 檔，${warns.length} 項警告）`);
process.exit(fail ? 1 : 0);
