import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RepoSelect } from "./RepoSelect";
import type { Repo } from "./types";

describe("RepoSelect", () => {
  it("shows the selected repo on the trigger", () => {
    const repos = [
      { id: "r1", displayName: "韌體" },
      { id: "r2", displayName: "電路板" },
    ] as Repo[];
    const html = renderToStaticMarkup(<RepoSelect repos={repos} value="r2" onChange={() => {}} />);
    // 下拉清單收合時只渲染觸發鈕：顯示目前選的 repo，且有 aria-label。
    expect(html).toContain("電路板");
    expect(html).not.toContain("韌體");
    expect(html).toMatch(/aria-label="[^"]+"/);
  });
});
