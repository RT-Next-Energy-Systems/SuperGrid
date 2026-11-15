// KB-43、KB-44：單頁權限只收緊、不放寬；沿路徑逐層套用（ADR 0032）。
import { describe, expect, it } from "vitest";
import { type ChainNode, type GrantLevel, type PageNodeRow, evaluateChain, evaluatePages } from "./page-access.js";

const node = (id: string, access: ChainNode["access"], createdBy: string | null = "owner"): ChainNode => ({ id, access, createdBy });
const none = new Map<string, GrantLevel>();

describe("evaluateChain", () => {
  it("does not restrict inherited pages", () => {
    expect(evaluateChain([node("a", "inherit"), node("b", "inherit")], none, "u", false)).toMatchObject({ view: true, edit: true, governedBy: null });
  });

  it("hides private pages from everyone except the creator and overriders", () => {
    const chain = [node("a", "private")];
    expect(evaluateChain(chain, none, "other", false)).toMatchObject({ view: false, edit: false, governedBy: { pageId: "a", mode: "private" } });
    expect(evaluateChain(chain, none, "owner", false).view).toBe(true);
    expect(evaluateChain(chain, none, "other", true).view).toBe(true);
  });

  it("makes read-only pages view-only for others", () => {
    const rule = evaluateChain([node("a", "read")], none, "other", false);
    expect(rule).toMatchObject({ view: true, edit: false });
    expect(evaluateChain([node("a", "read")], none, "owner", false).edit).toBe(true);
  });

  it("custom pages follow the grants: none hides, view is read-only, edit is unrestricted", () => {
    const chain = [node("a", "custom")];
    expect(evaluateChain(chain, none, "u", false).view).toBe(false);
    expect(evaluateChain(chain, new Map([["a", "view" as const]]), "u", false)).toMatchObject({ view: true, edit: false });
    expect(evaluateChain(chain, new Map([["a", "edit" as const]]), "u", false)).toMatchObject({ view: true, edit: true });
  });

  it("only tightens along the path: a child cannot loosen its parent", () => {
    // 私人頁面底下的子頁面設成「唯讀」或「指定成員」，仍然看不到。
    expect(evaluateChain([node("p", "private"), node("c", "read")], none, "other", false).view).toBe(false);
    expect(evaluateChain([node("p", "private"), node("c", "custom")], new Map([["c", "edit" as const]]), "other", false).view).toBe(false);
    // 唯讀頁面底下即使被授予編輯，仍然唯讀。
    expect(evaluateChain([node("p", "read"), node("c", "custom")], new Map([["c", "edit" as const]]), "other", false)).toMatchObject({ view: true, edit: false });
  });

  it("exempts the creator of one level only for that level", () => {
    // 我是上層的建立者，下層是別人建立的私人頁面：下層仍然擋我。
    const chain = [node("p", "private", "me"), node("c", "private", "someone")];
    expect(evaluateChain(chain, none, "me", false).view).toBe(false);
  });

  it("reports the first governing level", () => {
    expect(evaluateChain([node("a", "inherit"), node("b", "read"), node("c", "private")], none, "owner", false).governedBy).toEqual({ pageId: "b", mode: "read" });
  });
});

describe("evaluatePages", () => {
  const rows: PageNodeRow[] = [
    { id: "root", parentId: null, access: "inherit", createdBy: "owner" },
    { id: "secret", parentId: "root", access: "private", createdBy: "owner" },
    { id: "child", parentId: "secret", access: "inherit", createdBy: "owner" },
    { id: "sibling", parentId: "root", access: "inherit", createdBy: "owner" },
  ];

  it("applies a private page to its whole subtree and nothing else", () => {
    const rules = evaluatePages(rows, none, "other", false);
    expect(rules.get("root")!.view).toBe(true);
    expect(rules.get("secret")!.view).toBe(false);
    expect(rules.get("child")!.view).toBe(false);
    expect(rules.get("sibling")!.view).toBe(true);
    expect(rules.get("child")!.governedBy).toEqual({ pageId: "secret", mode: "private" });
  });

  it("survives cycles in bad data", () => {
    const loop: PageNodeRow[] = [
      { id: "a", parentId: "b", access: "inherit", createdBy: null },
      { id: "b", parentId: "a", access: "private", createdBy: null },
    ];
    expect(evaluatePages(loop, none, "u", false).get("a")!.view).toBe(false);
  });
});
