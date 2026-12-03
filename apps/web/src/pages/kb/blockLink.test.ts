import { describe, expect, it } from "vitest";
import { withoutBlockIds } from "./layout";

describe("block links (Notion: copy link to block)", () => {
  it("drops block ids from a duplicated block and its children", () => {
    const json = { type: "bulletList", attrs: { blockId: "abcd1234" }, content: [{ type: "listItem", content: [{ type: "paragraph", attrs: { blockId: "zzzz9999" }, content: [{ type: "text", text: "x" }] }] }] };
    const copy = withoutBlockIds(json);
    expect(copy.attrs.blockId).toBeNull();
    expect((copy.content[0]!.content[0] as { attrs: { blockId: unknown } }).attrs.blockId).toBeNull();
    expect(json.attrs.blockId).toBe("abcd1234");
  });
});
