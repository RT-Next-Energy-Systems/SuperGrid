import { describe, expect, it } from "vitest";
import { PERMISSION_KEYS } from "./keys.js";
import { type Access, canManageLevel, type Effect, forbiddenPermissionChanges, mergeAccess } from "./rules.js";

const role = (level: number, permissions: [string, Effect][] = [], systemKey: string | null = null) => ({
  level,
  systemKey,
  permissions: permissions.map(([key, effect]) => ({ key, effect })),
});

describe("mergeAccess (ADR 0011)", () => {
  it("gives level 0 and no permissions without roles", () => {
    const access = mergeAccess([]);
    expect(access.level).toBe(0);
    expect(access.permissions.size).toBe(0);
  });

  it("takes the highest level across roles", () => {
    expect(mergeAccess([role(10), role(50), role(40)]).level).toBe(50);
  });

  it("unions allows across roles (AUTH-4 style)", () => {
    const access = mergeAccess([role(10, [["project.create", "allow"]]), role(10, [["tab.edit_any", "allow"]])]);
    expect([...access.permissions].sort()).toEqual(["project.create", "tab.edit_any"]);
  });

  it("lets any deny win over allows from other roles", () => {
    const access = mergeAccess([role(50, [["tab.edit_any", "allow"]]), role(10, [["tab.edit_any", "deny"]])]);
    expect(access.permissions.has("tab.edit_any")).toBe(false);
  });

  it("ignores keys no longer defined in code", () => {
    const access = mergeAccess([role(10, [["legacy.removed", "allow"]])]);
    expect(access.permissions.size).toBe(0);
  });

  it("gives the admin system role every permission regardless of rows", () => {
    const access = mergeAccess([role(100, [["tab.edit_any", "deny"]], "admin")]);
    expect([...access.permissions].sort()).toEqual([...PERMISSION_KEYS].sort());
  });
});

describe("canManageLevel", () => {
  it("allows only strictly lower levels below 100", () => {
    expect(canManageLevel(50, 40)).toBe(true);
    expect(canManageLevel(50, 50)).toBe(false);
    expect(canManageLevel(50, 60)).toBe(false);
  });

  it("lets level 100 manage peers", () => {
    expect(canManageLevel(100, 100)).toBe(true);
    expect(canManageLevel(100, 101)).toBe(false);
  });

  it("gives level 0 nothing to manage", () => {
    expect(canManageLevel(0, 0)).toBe(false);
  });
});

describe("forbiddenPermissionChanges", () => {
  const actor: Access = { level: 50, permissions: new Set(["project.create"]) };

  it("allows changing keys the actor holds", () => {
    expect(
      forbiddenPermissionChanges(actor, new Map(), new Map([["project.create", "allow"]])),
    ).toEqual([]);
  });

  it("refuses to grant keys the actor lacks", () => {
    expect(
      forbiddenPermissionChanges(actor, new Map(), new Map([["system.roles.manage", "allow"]])),
    ).toEqual(["system.roles.manage"]);
  });

  it("refuses to remove keys the actor lacks", () => {
    expect(
      forbiddenPermissionChanges(actor, new Map([["tab.edit_any", "allow"]]), new Map()),
    ).toEqual(["tab.edit_any"]);
  });

  it("ignores unchanged keys the actor lacks", () => {
    const same = new Map<string, Effect>([["tab.edit_any", "allow"]]);
    expect(forbiddenPermissionChanges(actor, same, new Map(same))).toEqual([]);
  });
});
