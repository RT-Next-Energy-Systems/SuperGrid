import { describe, expect, it } from "vitest";
import type { PermissionKey } from "./keys.js";
import { builtinColumnsFor, canEditMemberValues, canManageMemberFields, MEMBER_POLICY } from "./member-policy.js";
import { wouldCycle } from "./service.js";

const access = (level: number, keys: PermissionKey[] = []) => ({ level, permissions: new Set(keys) });

describe("成員欄位的鎖定規則（AUTH-9，#101）", () => {
  it("姓名、Email、權重一律不能從介面改", () => {
    const cols = builtinColumnsFor(access(100, ["system.roles.manage", "system.members.manage"]));
    expect(cols.name).toEqual({ editable: false, reason: "google" });
    expect(cols.email).toEqual({ editable: false, reason: "google" });
    expect(cols.level).toEqual({ editable: false, reason: "derived" });
    expect(cols.roles.editable).toBe(true);
    expect(cols.status.editable).toBe(true);
  });

  it("角色與狀態欄跟著各自的權限鍵", () => {
    const cols = builtinColumnsFor(access(50, ["system.members.manage"]));
    expect(cols.roles.editable).toBe(false);
    expect(cols.status.editable).toBe(true);
  });

  it("管理自訂欄位需要 system.members.manage", () => {
    expect(canManageMemberFields(access(50, ["system.members.manage"]))).toBe(true);
    expect(canManageMemberFields(access(50, ["system.roles.manage"]))).toBe(false);
  });

  it("只能改權重比自己低的成員的值；管理員可改所有人", () => {
    const manager = { id: "a", access: access(50, ["system.members.manage"]) };
    expect(canEditMemberValues(manager, { id: "b", level: 40 })).toBe(true);
    expect(canEditMemberValues(manager, { id: "b", level: 50 })).toBe(false);
    expect(canEditMemberValues({ id: "a", access: access(100, ["system.members.manage"]) }, { id: "b", level: 100 })).toBe(true);
  });

  it("沒有權限時連自己的值都不能改（self 預設關閉）", () => {
    expect(MEMBER_POLICY.fields.self).toBe(false);
    expect(canEditMemberValues({ id: "a", access: access(10) }, { id: "a", level: 10 })).toBe(false);
  });
});

describe("角色上級不能形成環（AUTH-10，#101）", () => {
  // admin ← director ← deputy ← member
  const parentOf = new Map<string, string | null>([
    ["admin", null],
    ["director", "admin"],
    ["deputy", "director"],
    ["member", "deputy"],
  ]);

  it("把上級設成自己或自己的下級會形成環", () => {
    expect(wouldCycle(parentOf, "director", "director")).toBe(true);
    expect(wouldCycle(parentOf, "director", "member")).toBe(true);
    expect(wouldCycle(parentOf, "admin", "deputy")).toBe(true);
  });

  it("設成別條分支或更上層不會", () => {
    expect(wouldCycle(parentOf, "member", "admin")).toBe(false);
    expect(wouldCycle(parentOf, "deputy", "admin")).toBe(false);
    expect(wouldCycle(parentOf, null, "member")).toBe(false);
  });

  it("資料裡已經有環時也能停下來", () => {
    const broken = new Map<string, string | null>([
      ["x", "y"],
      ["y", "x"],
    ]);
    expect(wouldCycle(broken, "z", "x")).toBe(true);
  });
});
