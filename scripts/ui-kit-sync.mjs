// 把 RTnexen UI Kit（https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit）原封不動放進 docs/design-system/（ADR 0055）。
//
// 更新 kit 的做法：
//   git clone https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit.git <暫存資料夾>
//   node scripts/ui-kit-sync.mjs <暫存資料夾>     # 整個取代 docs/design-system/，並更新 scripts/ui-kit.lock.json
//   node scripts/ui-kit-sync.mjs --verify         # 檢查 docs/design-system/ 是否與鎖定檔完全一致（測試也會跑），有待套用版本時 FAIL
//   node scripts/ui-kit-sync.mjs --ack            # 依 ui-kit/AGENTS.md Step 1 套用完待套用 CHANGELOG 後確認（kit v1.8.0）；
//                                                 # 先跑 check-project --adoption-only，ADOPTION.json 必採用項目未採用即拒絕（kit v1.12.0）
//
// 鎖定檔分開記「已同步」（version）與「已套用」（appliedVersion）：未 --ack 前每次同步都重印待套用 CHANGELOG，--verify 失敗。
//
// 手動複製也可以：把 kit 的檔案蓋到 docs/design-system/ 後執行 `node scripts/ui-kit-sync.mjs --lock <commit>` 重寫鎖定檔。
// 只複製 kit 的 README.md、LICENSE、CHANGELOG.md 與 ui-kit/（開發用的 package.json、tools/、.github/ 等不進來）。
// 只依賴 Node 與（選用的）git；不會修改 kit 檔的任何一個位元組。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const REPO = resolve(import.meta.dirname, "..");
const DEST = join(REPO, "docs", "design-system");
const LOCK = join(REPO, "scripts", "ui-kit.lock.json");
const SRC = join(REPO, "apps", "web", "src");
const SOURCE = "https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit";

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    if (n === ".git") return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
/** kit 對外發布的內容：根目錄的 README.md、LICENSE、CHANGELOG.md（README 有連結到它們，MIT 授權也要隨程式碼帶著）與 ui-kit/。 */
const isPublished = (r) => ["README.md", "LICENSE", "CHANGELOG.md"].includes(r) || r.startsWith("ui-kit/");
const rel = (root, p) => relative(root, p).split(sep).join("/");
const sha = (p) => {
  const buf = readFileSync(p);
  const normalized = buf.includes(0) ? buf : buf.toString("utf8").replaceAll("\r\n", "\n");
  return createHash("sha256").update(normalized).digest("hex");
};

/** 資料夾內所有檔案的 { 相對路徑: sha256 }（排序後穩定）。 */
export function manifest(root) {
  return Object.fromEntries(
    walk(root)
      .map((p) => [rel(root, p), sha(p)])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** 比對資料夾與鎖定檔；回傳差異清單（空陣列代表完全一致）。 */
export function verify(root = DEST, lockFile = LOCK) {
  const lock = JSON.parse(readFileSync(lockFile, "utf8"));
  const now = manifest(root);
  const problems = [];
  for (const [f, h] of Object.entries(lock.files)) {
    if (!(f in now)) problems.push(`缺少 ${f}`);
    else if (now[f] !== h) problems.push(`被改過 ${f}`);
  }
  for (const f of Object.keys(now)) if (!(f in lock.files)) problems.push(`多出 ${f}（kit 沒有這個檔案）`);
  return problems;
}

const readLock = () => (existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, "utf8")) : null);
const kitVersion = () => readFileSync(join(DEST, "ui-kit", "VERSION"), "utf8").trim();
export const isPending = (lock) => Boolean(lock?.appliedVersion && lock.appliedVersion !== lock.version);

/** CHANGELOG 中比 since 新的段落（不含 since 本身）。 */
export function changelogSince(changelog, since) {
  const idx = changelog.indexOf(`## [${since}]`);
  if (idx > 0) return changelog.slice(0, idx).replace(/^[\s\S]*?(?=## \[)/, "").trim();
  return changelog.match(/## \[[^\]]+\][\s\S]*?(?=\n## \[|$)/)?.[0].trim() ?? "";
}

/** 版號依數字比較（1.10.0 > 1.9.0）。 */
export function cmpVersion(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** ADOPTION.json 中 since 落在 (from, to] 的必採用項目（kit v1.12.0）。 */
export function adoptionSince(from, to, file = join(DEST, "ui-kit", "ADOPTION.json")) {
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")).items ?? []).filter((i) => cmpVersion(i.since, from) > 0 && cmpVersion(i.since, to) <= 0);
}

function printPending(lock) {
  console.log(`\n--- 待套用 CHANGELOG（已套用 v${lock.appliedVersion} → 已同步 v${lock.version}）---\n${lock.pendingChangelog ?? "（無）"}`);
  const items = adoptionSince(lock.appliedVersion, lock.version);
  if (items.length) {
    console.log("\n--- 必採用項目（ADOPTION.json，不得以「選用」或「維持現狀」略過）---");
    for (const i of items) console.log(`- [${i.id}｜v${i.since}｜${i.level}] ${i.title}：${i.todo}（依據 ${i.doc}）`);
  }
  console.log("\nPENDING：依 ui-kit/AGENTS.md Step 1 套用上述全部變更後，執行 `node scripts/ui-kit-sync.mjs --ack`；未 ack 前 --verify 會 FAIL。");
}

/** applied：已套用的版本；舊鎖定檔沒有時以上次同步的版本視為已套用。 */
function writeLock(commit, applied) {
  const prev = readLock();
  const files = manifest(DEST);
  const version = kitVersion();
  const appliedVersion = applied ?? prev?.appliedVersion ?? prev?.version ?? version;
  const lock = { source: SOURCE, commit, version, appliedVersion };
  if (prev?.appliedAt) lock.appliedAt = prev.appliedAt;
  if (appliedVersion !== version) lock.pendingChangelog = changelogSince(readFileSync(join(DEST, "CHANGELOG.md"), "utf8"), appliedVersion);
  writeFileSync(LOCK, JSON.stringify({ ...lock, files }, null, 2) + "\n");
  return lock;
}

function gitCommit(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "unknown";
  }
}

function main(args) {
  if (args[0] === "--verify") {
    const problems = verify();
    if (problems.length) {
      console.error("docs/design-system/ 與鎖定檔不一致：\n" + problems.map((p) => "  - " + p).join("\n"));
      process.exit(1);
    }
    console.log("docs/design-system/ 與鎖定檔一致");
    const lock = readLock();
    if (isPending(lock)) {
      printPending(lock);
      process.exit(1);
    }
    console.log(`套用狀態：APPLIED（v${lock.appliedVersion ?? lock.version}）`);
    return;
  }
  if (args[0] === "--ack") {
    const problems = verify();
    if (problems.length) {
      console.error("無法確認：docs/design-system/ 與鎖定檔不一致，請先還原");
      process.exit(1);
    }
    const checker = join(DEST, "ui-kit", "check-project.mjs");
    if (existsSync(join(DEST, "ui-kit", "ADOPTION.json")) && existsSync(checker)) {
      try {
        execFileSync(process.execPath, [checker, SRC, "--adoption-only"], { stdio: "inherit" });
      } catch {
        console.error("無法確認：必採用項目未完成（見上方 FAIL），請先依 ui-kit/AGENTS.md Step 1 套用");
        process.exit(1);
      }
    }
    const lock = readLock();
    const from = lock.appliedVersion ?? lock.version;
    lock.appliedVersion = lock.version;
    lock.appliedAt = new Date().toISOString();
    delete lock.pendingChangelog;
    writeFileSync(LOCK, JSON.stringify(lock, null, 2) + "\n");
    console.log(`ACK：已確認套用 v${from} → v${lock.version}`);
    return;
  }
  if (args[0] === "--lock") {
    const lock = writeLock(args[1] ?? "unknown");
    console.log(`已寫入 ${rel(REPO, LOCK)}`);
    if (isPending(lock)) printPending(lock);
    return;
  }
  if (!args[0]) {
    console.error("用法：node scripts/ui-kit-sync.mjs <kit 資料夾> | --verify | --ack | --lock <commit>");
    process.exit(2);
  }
  const from = resolve(args[0]);
  if (!existsSync(join(from, "ui-kit", "ui.css"))) {
    console.error(`${from} 看起來不是 RTnexen_UI_Kit（找不到 ui-kit/ui.css）`);
    process.exit(2);
  }
  const prev = readLock();
  // 舊鎖定檔沒有 version：以覆蓋前複本的 VERSION 為上次同步版本
  const applied = prev?.appliedVersion ?? prev?.version ?? (existsSync(join(DEST, "ui-kit", "VERSION")) ? kitVersion() : undefined);
  rmSync(DEST, { recursive: true, force: true });
  mkdirSync(DEST, { recursive: true });
  for (const p of walk(from)) {
    if (!isPublished(rel(from, p))) continue; // 開發用檔案（package.json、tools/、.github/ 等）不進 SuperGrid
    const to = join(DEST, rel(from, p));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(p, to); // 逐位元組複製，不轉換換行
  }
  const lock = writeLock(gitCommit(from), applied);
  console.log(`已同步 RTnexen UI Kit v${lock.version} 到 ${rel(REPO, DEST)}，鎖定檔已更新`);
  if (isPending(lock)) printPending(lock);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2));
