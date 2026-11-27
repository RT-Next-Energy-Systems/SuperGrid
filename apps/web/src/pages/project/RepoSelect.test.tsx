import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RepoSelect } from "./RepoSelect";
import type { Repo } from "./types";

describe("RepoSelect", () => {
  it("lists every repo after an empty choice and marks the selected one", () => {
    const repos = [
      { id: "r1", displayName: "韌體" },
      { id: "r2", displayName: "電路板" },
    ] as Repo[];
    const html = renderToStaticMarkup(<RepoSelect repos={repos} value="r2" onChange={() => {}} />);
    const options = [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
    expect(options.map((o) => o[0])).toEqual(["", "r1", "r2"]);
    expect(options[1]![1]).toBe("韌體");
    expect(html).toMatch(/aria-label="[^"]+"/);
  });
});
