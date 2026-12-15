// 角色組織圖的排版（AUTH-10、#101）：由上往下、上級在下級上方、每條上下關係一條連接線、壞資料不會讓頁面掛掉。
import { describe, expect, it } from "vitest";
import { layoutRoles, type TreeRole } from "./RoleTree";

const role = (id: string, parentId: string | null, level = 0): TreeRole => ({ id, name: id, level, parentId, memberCount: 0 });

describe("layoutRoles", () => {
  it("沒有角色時是空的", () => {
    expect(layoutRoles([])).toEqual({ cards: [], links: [], width: 0, height: 0 });
  });

  it("下級排在上級下方，每條上下關係一條線，頂層角色在第一排", () => {
    const { cards, links } = layoutRoles([role("ceo", null, 100), role("eng", "ceo", 50), role("ops", "ceo", 40), role("dev", "eng", 10)]);
    const y = Object.fromEntries(cards.map((c) => [c.role.id, c.y]));
    expect(y.ceo).toBe(0);
    expect(y.eng).toBeGreaterThan(y.ceo!);
    expect(y.ops).toBe(y.eng);
    expect(y.dev).toBeGreaterThan(y.eng!);
    expect(links).toHaveLength(3);
    expect(Math.min(...cards.map((c) => c.x))).toBe(0);
  });

  it("上級不存在或指向自己時當成頂層，不丟錯", () => {
    const { cards, links } = layoutRoles([role("a", "missing"), role("b", "b")]);
    expect(cards.map((c) => c.y)).toEqual([0, 0]);
    expect(links).toHaveLength(0);
  });

  it("資料有環時攤平成頂層，仍畫得出來", () => {
    const { cards } = layoutRoles([role("a", "b"), role("b", "a")]);
    expect(cards).toHaveLength(2);
    expect(cards.every((c) => c.y === 0)).toBe(true);
  });
});
