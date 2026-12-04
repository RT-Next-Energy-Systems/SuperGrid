import { describe, expect, it } from "vitest";
import { sortTagsDesc } from "./routes.js";

describe("sortTagsDesc (COD)", () => {
  it("orders version tags numerically, newest first", () => {
    const names = ["v0.9.4", "v0.9.39", "v0.9.9", "v0.10.0", "v0.9.10"].map((name) => ({ name }));
    expect(sortTagsDesc(names).map((t) => t.name)).toEqual(["v0.10.0", "v0.9.39", "v0.9.10", "v0.9.9", "v0.9.4"]);
  });
});
