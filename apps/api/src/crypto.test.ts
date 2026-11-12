import { describe, expect, it } from "vitest";
import { createCipher } from "./crypto.js";

describe("createCipher (NFR-4)", () => {
  const cipher = createCipher("x".repeat(32));

  it("round-trips values", () => {
    const value = { webhookUrl: "https://discord.com/api/webhooks/1/abc" };
    expect(cipher.decrypt(cipher.encrypt(value))).toEqual(value);
  });

  it("does not store the plaintext", () => {
    const data = cipher.encrypt({ token: "secret-token-123" });
    expect(data.toString("utf8")).not.toContain("secret-token-123");
  });

  it("uses a fresh IV each time", () => {
    expect(cipher.encrypt("a").equals(cipher.encrypt("a"))).toBe(false);
  });

  it("rejects tampering and other keys", () => {
    const data = cipher.encrypt("a");
    const tampered = Buffer.from(data);
    tampered[tampered.length - 1]! ^= 1;
    expect(() => cipher.decrypt(tampered)).toThrow();
    expect(() => createCipher("y".repeat(32)).decrypt(data)).toThrow();
  });
});
