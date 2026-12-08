#!/usr/bin/env node
// 用法：node ui-kit/kit-request.mjs --type bug|request --title "<標題>" [--body-file <檔>|stdin] [--dry-run]
// 由 AI 代理直接對 kit repo 開 Issue（內文＝AGENTS.md d) 的合併 Prompt）；缺 gh 或未登入時 exit 3 並印出內文。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "RT-Next-Energy-Systems/RTnexen_UI_Kit";
const a = process.argv.slice(2);
const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const type = opt("--type"), title = opt("--title"), file = opt("--body-file");
if (!["bug", "request"].includes(type) || !title) { console.error("需要 --type bug|request 與 --title"); process.exit(2); }

const body = file ? readFileSync(file, "utf8") : readFileSync(0, "utf8");
const dir = dirname(fileURLToPath(import.meta.url));
const lockPath = resolve(dir, ".ui-kit-lock.json");
const ver = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) : { version: readFileSync(resolve(dir, "VERSION"), "utf8").trim() };
const full = `${body.trim()}\n\n---\nkit 版本：v${ver.version}${ver.commit ? ` / ${ver.commit.slice(0, 7)}` : ""}（由 AI 代理經 kit-request.mjs 建立）\n`;
const label = type === "bug" ? "bug-report" : "kit-request";

if (a.includes("--dry-run")) { console.log(`[dry-run] ${label}: ${title}\n\n${full}`); process.exit(0); }
try {
  const url = execFileSync("gh", ["issue", "create", "--repo", REPO, "--title", title, "--label", label, "--body", full], { encoding: "utf8" }).trim();
  console.log(url);
} catch {
  console.error("FAIL：gh 不可用或未登入（gh auth login），無法自動開 Issue。內文如下，請改由人類貼到 kit repo：\n");
  console.log(full);
  process.exit(3);
}
