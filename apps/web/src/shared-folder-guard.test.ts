// 與 KiVo 共用的設計資料夾（docs/design-system，ADR 0054）：KiVo 原封不動複製整個資料夾，
// 所以資料夾內的相對連結不能指到資料夾外（在 KiVo 會變成壞連結），外部文件一律用 GitHub 的完整網址；
// 同步腳本 sync.mjs 要能把資料夾複製出去並偵測被改過的檔案。
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const REPO = join(import.meta.dirname, "../../..");
const SHARED = join(REPO, "docs", "design-system");

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });

describe("共用設計資料夾（ADR 0054）", () => {
  it("相對連結都留在資料夾內，且指到存在的檔案", () => {
    const bad: string[] = [];
    for (const f of files(SHARED).filter((p) => /\.(md|tsx|css|html)$/.test(p))) {
      for (const m of readFileSync(f, "utf8").matchAll(/\]\(([^)#\s]+)(#[^)\s]*)?\)/g)) {
        const target = m[1]!;
        if (/^[a-z]+:/.test(target)) continue;
        const full = normalize(join(dirname(f), target));
        const where = `${relative(REPO, f).split(sep).join("/")} → ${target}`;
        if (!full.startsWith(SHARED + sep) && full !== SHARED) bad.push(`${where}（在資料夾外，改用 GitHub 完整網址）`);
        else if (!existsSync(full)) bad.push(`${where}（檔案不存在）`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("sync.mjs 能複製目前提交的資料夾，並偵測被改過的檔案", () => {
    const to = join(mkdtempSync(join(tmpdir(), "sg-shared-")), "supergrid");
    const run = (...args: string[]) => execFileSync("node", [join(SHARED, "sync.mjs"), ...args], { encoding: "utf8", stdio: "pipe" });
    try {
      run("HEAD", "--from", REPO, "--to", to, "--init");
      expect(existsSync(join(to, "README.md"))).toBe(true);
      expect(run("--verify", "--to", to)).toContain("一致");
      appendFileSync(join(to, "README.md"), "\nKiVo 改的\n");
      expect(() => run("--verify", "--to", to)).toThrow();
    } finally {
      rmSync(dirname(to), { recursive: true, force: true });
    }
  }, 60_000);
});
