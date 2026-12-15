// 角色組織圖的節點轉換（AUTH-10）：排版、連接線與循環處理由 kit 的 OrgChart 負責（kit 有自己的測試），這裡只測交給它的資料。
import { describe, expect, it } from "vitest";
import { roleNodes, type TreeRole } from "./RoleTree";

const role = (id: string, level: number, parentId: string | null = null): TreeRole => ({ id, name: id, level, parentId, memberCount: 0 });

describe("roleNodes (AUTH-10)", () => {
  it("returns nothing for no roles", () => {
    expect(roleNodes([])).toEqual([]);
  });

  it("keeps parent links and orders siblings by weight, then name", () => {
    const nodes = roleNodes([role("member", 10, "admin"), role("admin", 100), role("lead", 30, "admin"), role("intern", 10, "admin")]);
    expect(nodes.map((n) => n.id)).toEqual(["admin", "lead", "intern", "member"]);
    expect(nodes.find((n) => n.id === "lead")?.parentId).toBe("admin");
    expect(nodes.find((n) => n.id === "admin")?.parentId).toBeNull();
  });

  it("puts weight and member count on the second line", () => {
    const [node] = roleNodes([{ ...role("x", 40), memberCount: 3 }]);
    expect(String(node?.description)).toContain("40");
    expect(String(node?.description)).toContain("3");
  });
});
