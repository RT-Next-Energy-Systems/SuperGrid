import { describe, expect, it } from "vitest";
import type { GroupKind } from "../db/schema.js";
import type { PermissionKey } from "../permissions/keys.js";
import { evaluateProjectAccess } from "./access.js";

const OWNER = "owner";
const ME = "me";

function evaluate(opts: {
  visibility?: "internal" | "private";
  isMember?: boolean;
  groups?: GroupKind[];
  permissions?: PermissionKey[];
  userId?: string;
}) {
  return evaluateProjectAccess({
    userId: opts.userId ?? ME,
    access: { level: 10, permissions: new Set(opts.permissions ?? []) },
    project: { ownerId: OWNER, visibility: opts.visibility ?? "internal" },
    isMember: opts.isMember ?? false,
    groupKinds: new Set(opts.groups ?? []),
  });
}

const tabs = (a: { editableTabs: ReadonlySet<string> }) => [...a.editableTabs].sort();

describe("AUTH-5 visibility", () => {
  it("lets everyone view internal projects", () => {
    expect(evaluate({}).canView).toBe(true);
  });

  it("hides private projects from non-members", () => {
    const a = evaluate({ visibility: "private" });
    expect(a.canView).toBe(false);
    expect(a.editableTabs.size).toBe(0);
  });

  it("shows private projects to members, the owner and project.view_private holders", () => {
    expect(evaluate({ visibility: "private", isMember: true }).canView).toBe(true);
    expect(evaluate({ visibility: "private", userId: OWNER }).canView).toBe(true);
    expect(evaluate({ visibility: "private", permissions: ["project.view_private"] }).canView).toBe(true);
  });

  it("does not let project.manage bypass privacy on its own", () => {
    expect(evaluate({ visibility: "private", permissions: ["project.manage"] }).canManage).toBe(false);
  });
});

describe("AUTH-3 / AUTH-4 tab editing", () => {
  it("lets any viewer edit the general, kb and notes tabs only (NOTE-2)", () => {
    expect(tabs(evaluate({}))).toEqual(["general", "kb", "notes"]);
  });

  it("adds the tab of each group the member belongs to (union)", () => {
    expect(tabs(evaluate({ isMember: true, groups: ["circuit"] }))).toEqual(["circuit", "general", "kb", "notes"]);
    expect(tabs(evaluate({ isMember: true, groups: ["circuit", "code"] }))).toEqual([
      "circuit",
      "code",
      "general",
      "kb",
      "notes",
    ]);
  });

  it("lets tab.edit_any holders and the owner edit every tab", () => {
    const all = ["circuit", "code", "general", "kb", "mechanical", "notes"];
    expect(tabs(evaluate({ permissions: ["tab.edit_any"] }))).toEqual(all);
    expect(tabs(evaluate({ userId: OWNER }))).toEqual(all);
  });
});

describe("project management", () => {
  it("allows the owner and project.manage holders", () => {
    expect(evaluate({ userId: OWNER }).canManage).toBe(true);
    expect(evaluate({ permissions: ["project.manage"] }).canManage).toBe(true);
    expect(evaluate({ isMember: true }).canManage).toBe(false);
  });

  it("lets project.members.manage holders manage members but not settings", () => {
    const a = evaluate({ permissions: ["project.members.manage"] });
    expect(a.canManageMembers).toBe(true);
    expect(a.canManage).toBe(false);
  });
});
