import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const base = {
  DATABASE_URL: "postgres://localhost/test",
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
};

describe("loadConfig", () => {
  it("applies the default port", () => {
    expect(loadConfig(base).PORT).toBe(3000);
  });

  it("names the missing variable without echoing values", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({})).not.toThrow(/postgres:/);
  });

  it("rejects a short auth secret", () => {
    expect(() => loadConfig({ ...base, BETTER_AUTH_SECRET: "short" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("parses allowed email domains", () => {
    const config = loadConfig({ ...base, AUTH_ALLOWED_EMAIL_DOMAINS: " Example.com, ,team.org " });
    expect(config.AUTH_ALLOWED_EMAIL_DOMAINS).toEqual(["example.com", "team.org"]);
  });

  it("treats missing allowed domains as no restriction", () => {
    expect(loadConfig(base).AUTH_ALLOWED_EMAIL_DOMAINS).toEqual([]);
  });
});
