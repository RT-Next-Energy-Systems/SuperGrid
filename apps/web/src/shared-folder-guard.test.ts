// RTnexen UI Kit（docs/design-system，ADR 0055）：kit 原封不動放在這個資料夾，之後 kit 更新時整個複製過來覆蓋。
// 所以這裡只檢查兩件事：資料夾內容與 scripts/ui-kit.lock.json 完全一致（沒有人手改過 kit 檔）、資料夾內的相對連結都有效。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error 純 .mjs 腳本，沒有型別宣告
import { changelogSince, isPending, verify } from "../../../scripts/ui-kit-sync.mjs";

const REPO = join(import.meta.dirname, "../../..");
const KIT = join(REPO, "docs", "design-system");

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });

describe("RTnexen UI Kit（ADR 0055）", () => {
  it("docs/design-system 與 scripts/ui-kit.lock.json 完全一致：kit 檔不准手改，要更新就用 scripts/ui-kit-sync.mjs 整個覆蓋", () => {
    expect(verify() as string[]).toEqual([]);
  });

  it("待套用 CHANGELOG 只取已套用版本之後的段落，appliedVersion 落後時為 PENDING（kit v1.8.0）", () => {
    const log = "# Changelog\n\n## [1.8.0] - x\n\n- a\n\n## [1.7.1] - y\n\n- b\n";
    expect(changelogSince(log, "1.7.1")).toBe("## [1.8.0] - x\n\n- a");
    expect(isPending({ version: "1.8.0", appliedVersion: "1.7.1" })).toBe(true);
    expect(isPending({ version: "1.8.0", appliedVersion: "1.8.0" })).toBe(false);
  });

  it("kit 內的相對連結都留在資料夾內，且指到存在的檔案", () => {
    const bad: string[] = [];
    for (const f of files(KIT).filter((p) => /\.md$/.test(p))) {
      for (const m of readFileSync(f, "utf8").matchAll(/\]\(([^)#\s]+)(#[^)\s]*)?\)/g)) {
        const target = m[1]!;
        if (/^[a-z]+:/.test(target)) continue;
        // kit repo 裡有、但同步腳本不帶進來的開發用檔案（CONTRIBUTING、issue 範本、範例專案）
        if (/^(\.\.\/)*(\.github\/|CONTRIBUTING\.md|examples\/)/.test(target)) continue;
        const full = normalize(join(dirname(f), target));
        const where = `${relative(REPO, f).split(sep).join("/")} → ${target}`;
        if (!full.startsWith(KIT + sep)) bad.push(`${where}（在資料夾外）`);
        else if (!existsSync(full)) bad.push(`${where}（檔案不存在）`);
      }
    }
    expect(bad).toEqual([]);
  });
});
