import { describe, expect, it } from "vitest";
import { checkLogin, isEmailAllowed } from "./access.js";

describe("isEmailAllowed", () => {
  it("allows everyone when no domain is configured", () => {
    expect(isEmailAllowed("a@anything.com", [])).toBe(true);
  });

  it("matches the domain case-insensitively", () => {
    expect(isEmailAllowed("A@Example.COM", ["example.com"])).toBe(true);
  });

  it("rejects other domains and look-alike subdomains", () => {
    expect(isEmailAllowed("a@other.com", ["example.com"])).toBe(false);
    expect(isEmailAllowed("a@evil-example.com", ["example.com"])).toBe(false);
    expect(isEmailAllowed("a@example.com.evil.io", ["example.com"])).toBe(false);
  });

  it("rejects malformed addresses when restricted", () => {
    expect(isEmailAllowed("no-at-sign", ["example.com"])).toBe(false);
  });
});

describe("checkLogin", () => {
  it("rejects deactivated users before checking the domain", () => {
    expect(checkLogin({ email: "a@example.com", isActive: false }, [])).toEqual({
      allowed: false,
      reason: "inactive",
    });
  });

  it("rejects users outside the allowed domains", () => {
    expect(checkLogin({ email: "a@other.com", isActive: true }, ["example.com"])).toEqual({
      allowed: false,
      reason: "domain",
    });
  });

  it("allows active users in an allowed domain", () => {
    expect(checkLogin({ email: "a@example.com" }, ["example.com"])).toEqual({ allowed: true });
  });
});
