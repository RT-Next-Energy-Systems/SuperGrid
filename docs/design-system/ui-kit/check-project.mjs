#!/usr/bin/env node
// 用法：node ui-kit/check-project.mjs <原始碼目錄，如 src> [--strict] [--json] [--adoption-only] [--adoption <ui-kit.adoption.json>]
// 硬規則失敗 exit 1，軟規則只警告（--strict 轉失敗）。另依同目錄 ADOPTION.json 檢查必採用項目（見 AGENTS.md Step 1）。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const root = args[0];
if (!root || root.startsWith("-")) { console.error("用法：check-project <原始碼目錄> [--strict] [--json] [--adoption-only] [--adoption <檔案>]"); process.exit(2); }
const strict = args.includes("--strict");
const adoptionOnly = args.includes("--adoption-only");
const adoptionArg = args.includes("--adoption") ? args[args.indexOf("--adoption") + 1] : undefined;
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
  [/className=["'`][^"'`]*\bui-(pagebar|bottomnav|floatpill|sidenav|shell)\b/, "版面請用 AppShell，不自行組 .ui-pagebar／.ui-bottomnav／.ui-floatpill／.ui-sidenav"],
  [/<(?:button|Button|a|Link)\b[^>]*>(?:\s*(?:←|‹|«|<)?\s*)?(?:返回(?:上一[頁層]|首頁|列表)?|回上一[頁層]|Back)\s*<\/(?:button|Button|a|Link)>/, "禁止自刻返回按鈕，請改用 <AppShell level=\"child\" onBack={...}>、<PageBar onBack={...}> 或 <BackButton>", /\.[jt]sx$/],
  [/^(?!.*<BackButton\b).*onClick=\{\s*(?:\(\)|[a-zA-Z_$][\w$]*)\s*=>\s*(?:history\.back\(\)|router\.back\(\)|navigate\(-1\))\s*\}/, "禁止在一般按鈕用 onClick 返回，請改用 <AppShell level=\"child\" onBack={...}>、<PageBar onBack={...}> 或 <BackButton>", /\.[jt]sx$/],
  [/(?:^|[^\w.$])(?:window\.)?(?:confirm|alert)\(\s*["'`]/, "禁止瀏覽器原生 confirm()／alert()，確認用 <ConfirmDialog>、通知用 toast()", /\.[jt]sx?$/],
];
const SOFT = [
  [/<input\b[^>]*type=["'](?:number|date|datetime-local)["']/, "原生數字／日期輸入：數值用 <NumberInput>，日期用 <DatePicker>", /\.[jt]sx$/],
  [/\sstyle=\{\{/, "inline style：kit 元件不得用自訂樣式改外觀", /\.[jt]sx$/],
  [/#[0-9a-fA-F]{3,8}\b/, "寫死色碼：請用 --ui-* token", /\.css$/],
  [/<(nav|header|aside)[\s>]/, "原生 <nav>／<header>／<aside>：外殼用 AppShell，內容區地標用 <Landmark as label>", /\.[jt]sx$/],
  [/from\s+["']@solar-icons\/react/, "請透過專案單一 glyphs.ts 依 ui-kit/ICONS.md 語意鍵取用圖示，勿在一般元件直接匯入 @solar-icons/react", /^(?!.*(?:^|[\\/])(?:glyphs|icons)\.[jt]sx?$).*\.[jt]sx?$/],
];

const errors = [], warns = [];
let usesShell = false, usesKit = false, usesBack = false;
for (const f of files) {
  const lines = readFileSync(f, "utf8").split(/\r?\n/);
  const rel = relative(root, f);
  if (/\.[jt]sx?$/.test(f)) {
    const t = lines.filter((line) => !/KIT-GAP/.test(line)).join("\n");
    usesShell ||= /<AppShell[\s>]/.test(t);
    usesKit ||= /ui-kit/.test(t);
    usesBack ||= /<BackButton[\s/>]/.test(t) || (/<(?:AppShell|PageBar)[\s>]/.test(t) && /\bonBack\s*=/.test(t));
    if (/\.[jt]sx$/.test(f) && /<(?:AppShell|PageBar)[\s>]/.test(t) && /\bbreadcrumbs\s*=/.test(t) && !/\bonBack\s*=/.test(t)) {
      errors.push(`${rel} 使用了 breadcrumbs 但缺少 onBack：子層頁面必須提供返回鍵`);
    }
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
if (usesKit && !usesBack) errors.push("全專案沒有任何返回鍵：深層頁面必須使用 <AppShell level=\"child\" onBack={...}>、<PageBar onBack={...}> 或 <BackButton>");

// ---- 必採用項目（ADOPTION.json）：kit 標準寫法不因元件預設值或「選用」字樣而略過 ----
const adoption = [], aErrors = [], aWarns = [];
const registryPath = join(dirname(fileURLToPath(import.meta.url)), "ADOPTION.json");
const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, "utf8")) : { items: [] };
function findDecisions() {
  if (adoptionArg) return resolve(adoptionArg);
  for (let d = resolve(root); ; d = dirname(d)) {
    const p = join(d, "ui-kit.adoption.json");
    if (existsSync(p)) return p;
    if (existsSync(join(d, ".git")) || dirname(d) === d) return undefined;
  }
}
const decisionsPath = findDecisions();
const decisions = decisionsPath && existsSync(decisionsPath) ? JSON.parse(readFileSync(decisionsPath, "utf8")).decisions ?? {} : {};
const code = files.filter((f) => /\.[jt]sx?$/.test(f)).map((f) => ({ rel: relative(root, f), lines: readFileSync(f, "utf8").split(/\r?\n/) }));
const allText = code.map((c) => c.lines.join("\n")).join("\n");
for (const item of registry.items ?? []) {
  const when = new RegExp(item.when);
  if (!code.some((c) => when.test(c.lines.filter((l) => !/KIT-GAP/.test(l)).join("\n")))) continue;
  const tag = `[${item.id}｜v${item.since}｜${item.level === "required" ? "必須採用" : "建議採用"}]`;
  const gap = new RegExp(`KIT-GAP:\\s*${item.id}\\b`).test(allText);
  const adopted = new RegExp(item.adopted).test(allText);
  const decision = decisions[item.id];
  let state = adopted ? "adopted" : "missing";
  if (!adopted && gap) {
    state = "deferred";
    aWarns.push(`${tag} ${item.title}：以 KIT-GAP 暫緩採用，須已交接 UI Team 並於 kit 回覆後立即採用`);
  } else if (!adopted && item.level !== "required" && decision?.status === "declined" && String(decision.reason ?? "").trim()) {
    state = "declined";
    aWarns.push(`${tag} ${item.title}：已登記不採用（${decision.reason}）`);
  } else if (!adopted) {
    const how = item.level === "required"
      ? "required 不得自行略過；無法套用時以 // KIT-GAP: " + item.id + " 標註並交接 UI Team"
      : `或在 ${decisionsPath ? relative(process.cwd(), decisionsPath) : "專案根目錄 ui-kit.adoption.json"} 登記 { "decisions": { "${item.id}": { "status": "declined", "reason": "…" } } }`;
    aErrors.push(`${tag} 未採用 ${item.title}。需要做：${item.todo}（依據 ${item.doc}；${how}）`);
  }
  if (state !== "deferred") {
    for (const { pattern, message } of item.forbid ?? []) {
      const re = new RegExp(pattern);
      // 例外：同一行或上一行標 ui-kit-allow: <id> <理由>（理由必填），轉為 WARN 留痕；用於規則以單行特徵誤判的情況（例：AppShell 外的登入頁品牌欄）
      const allow = new RegExp(`ui-kit-allow:\\s*${item.id}\\s+([^*}\\n]*[^\\s*}])`);
      for (const c of code) c.lines.forEach((l, i) => {
        if (/KIT-GAP/.test(l) || !re.test(l)) return;
        const m = allow.exec(l) ?? (i > 0 ? allow.exec(c.lines[i - 1]) : null);
        if (m) aWarns.push(`${c.rel}:${i + 1} ${tag} 已標註例外（${m[1].trim()}）`);
        else aErrors.push(`${c.rel}:${i + 1} ${tag} ${message}`);
      });
    }
  }
  adoption.push({ id: item.id, level: item.level, since: item.since, state });
}
if (adoptionOnly) { errors.length = 0; warns.length = 0; }
errors.push(...aErrors);
warns.push(...aWarns);

const asJson = args.includes("--json");
if (asJson) console.log(JSON.stringify({ errors, warns, adoption }));
else {
  warns.forEach((w) => console.warn("WARN ", w));
  errors.forEach((e) => console.error("FAIL ", e));
  if (adoption.length) console.log(`必採用項目：${adoption.map((a) => `${a.id}=${a.state}`).join("、")}`);
}
const fail = errors.length > 0 || (strict && warns.length > 0);
if (!asJson) console.log(fail ? `FAIL：${errors.length} 項硬規則、${warns.length} 項警告` : `PASS（${files.length} 檔，${warns.length} 項警告）`);
process.exit(fail ? 1 : 0);
