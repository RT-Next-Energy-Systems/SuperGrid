import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("applies the default port", () => {
    const config = loadConfig({ DATABASE_URL: "postgres://localhost/test" });
    expect(config.PORT).toBe(3000);
  });

  it("names the missing variable without echoing values", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });
});
