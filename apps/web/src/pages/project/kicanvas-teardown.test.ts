import { describe, expect, it } from "vitest";
import { isKicanvasTeardownError } from "./KicadPreview";

describe("isKicanvasTeardownError", () => {
  const src = "https://kicanvas.org/kicanvas/kicanvas.js";
  it("swallows KiCanvas errors only after its element left the page", () => {
    expect(isKicanvasTeardownError(src, src, 0)).toBe(true);
    expect(isKicanvasTeardownError(`${src}?v=1`, src, 0)).toBe(true);
    expect(isKicanvasTeardownError(src, src, 1)).toBe(false);
    expect(isKicanvasTeardownError("https://supergrid.example/assets/index.js", src, 0)).toBe(false);
    expect(isKicanvasTeardownError(undefined, src, 0)).toBe(false);
  });
});
