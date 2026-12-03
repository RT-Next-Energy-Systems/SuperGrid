import { describe, expect, it } from "vitest";
import { type SlashContext, filterSlashItems } from "./SlashCommand";

const ctx = { canCreatePage: true } as SlashContext;
const ids = (q: string) => filterSlashItems(q, ctx).map((i) => i.id);

describe("slash menu actions and colors (Notion /delete, /red)", () => {
  it("hides actions and colors until something is typed", () => {
    expect(ids("")).not.toContain("delete");
    expect(ids("").some((id) => id.startsWith("color-") || id.startsWith("bg-"))).toBe(false);
  });

  it("finds them by English or Chinese name", () => {
    expect(ids("red")[0]).toBe("color-red");
    expect(ids("blue background")[0]).toBe("bg-blue");
    expect(ids("delete")[0]).toBe("delete");
    expect(ids("duplicate")[0]).toBe("duplicate");
    expect(ids("刪除")).toContain("delete");
  });

  it("still puts block types first for their own names", () => {
    expect(ids("h1")[0]).toBe("h1");
  });
});
