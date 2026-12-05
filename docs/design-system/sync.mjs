#!/usr/bin/env node
// 共用設計資料夾的同步與檢查（README.md「共用規則」、ADR 0054）。
// 這個檔案隨資料夾一起被複製到 KiVo；SuperGrid 是唯一的來源，KiVo 只用它更新與檢查，不手改資料夾內容。
//
//   node sync.mjs <tag> [--to <dir>] [--from <repo>] [--init]   用 SuperGrid 的 <tag> 取代資料夾內容
//   node sync.mjs --verify [--to <dir>]                          檢查資料夾內容是否與上次同步時完全相同
//
// --to    目標資料夾，預設是本檔所在的資料夾。
// --from  SuperGrid 的 git 位址或本機路徑，預設 GitHub。
// --init  第一次同步（目標還沒有 .supergrid-version）時必須加，避免在 SuperGrid 自己的 repo 裡誤刪來源。
// 只用 Node 內建模組與 git，不需要安裝任何套件。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SOURCE_DIR = "docs/design-system";
const DEFAULT_FROM = "https://github.com/RT-Next-Energy-Systems/SuperGrid.git";
const VERSION_FILE = ".supergrid-version";
const MANIFEST_FILE = ".supergrid-manifest.json";

function parseArgs(argv) {
  const opts = { ref: null, to: dirname(fileURLToPath(import.meta.url)), from: DEFAULT_FROM, init: false, verify: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--to") opts.to = resolve(argv[++i] ?? fail("--to 需要資料夾"));
    else if (a === "--from") opts.from = argv[++i] ?? fail("--from 需要位址");
    else if (a === "--init") opts.init = true;
    else if (a === "--verify") opts.verify = true;
    else if (a.startsWith("--")) fail(`不認得的參數 ${a}`);
    else opts.ref = a;
  }
  return opts;
}

function fail(msg) {
  console.error(`sync.mjs：${msg}`);
  process.exit(1);
}

/** 資料夾內所有檔案（相對路徑、以 / 分隔），不含同步紀錄本身。 */
function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return listFiles(p, base);
    const rel = relative(base, p).split(sep).join("/");
    return rel === VERSION_FILE || rel === MANIFEST_FILE ? [] : [rel];
  });
}

// 換行一律算成 \n：Windows 的 git 會把檔案換成 CRLF，同一份內容不該因此被判成「被改過」。
const hash = (file) => createHash("sha256").update(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).digest("hex");

function manifest(dir) {
  return Object.fromEntries(listFiles(dir).sort().map((f) => [f, hash(join(dir, f))]));
}

function verify(dir) {
  const file = join(dir, MANIFEST_FILE);
  if (!existsSync(file)) fail(`${dir} 沒有 ${MANIFEST_FILE}，請先執行同步`);
  const expected = JSON.parse(readFileSync(file, "utf8")).files;
  const actual = manifest(dir);
  const problems = [
    ...Object.keys(expected).filter((f) => !(f in actual)).map((f) => `缺少  ${f}`),
    ...Object.keys(actual).filter((f) => !(f in expected)).map((f) => `多出  ${f}`),
    ...Object.keys(actual).filter((f) => f in expected && expected[f] !== actual[f]).map((f) => `被改  ${f}`),
  ];
  if (problems.length) {
    console.error(`共用資料夾與 SuperGrid ${readFileSync(join(dir, VERSION_FILE), "utf8").trim()} 不一致（只能由 SuperGrid 修改；KiVo 的補充寫在資料夾外）：`);
    problems.forEach((p) => console.error(`  ${p}`));
    process.exit(1);
  }
  console.log(`共用資料夾與 SuperGrid ${readFileSync(join(dir, VERSION_FILE), "utf8").trim()} 一致（${Object.keys(actual).length} 個檔案）。`);
}

function sync({ ref, to, from, init }) {
  if (!ref) fail("要指定 SuperGrid 的 tag，例如 node sync.mjs v0.10.3");
  if (!init && !existsSync(join(to, VERSION_FILE))) fail(`${to} 沒有 ${VERSION_FILE}；第一次同步請加 --init（不要在 SuperGrid 自己的 repo 裡執行）`);
  const url = existsSync(from) ? pathToFileURL(resolve(from)).href : from;
  const work = mkdtempSync(join(tmpdir(), "supergrid-sync-"));
  const git = (...args) => execFileSync("git", ["-C", work, ...args], { stdio: ["ignore", "ignore", "inherit"] });
  try {
    git("init", "-q");
    git("sparse-checkout", "set", "--no-cone", `/${SOURCE_DIR}/`);
    git("fetch", "-q", "--depth", "1", url, ref);
    git("checkout", "-q", "FETCH_HEAD");
    const commit = execFileSync("git", ["-C", work, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const src = join(work, ...SOURCE_DIR.split("/"));
    if (!existsSync(join(src, "README.md"))) fail(`${ref} 沒有 ${SOURCE_DIR}`);
    rmSync(to, { recursive: true, force: true });
    cpSync(src, to, { recursive: true });
    writeFileSync(join(to, VERSION_FILE), `${ref} ${commit}\n`);
    writeFileSync(join(to, MANIFEST_FILE), `${JSON.stringify({ ref, commit, files: manifest(to) }, null, 2)}\n`);
    console.log(`已同步 SuperGrid ${ref}（${commit.slice(0, 7)}）到 ${to}。`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.verify) verify(opts.to);
else sync(opts);
