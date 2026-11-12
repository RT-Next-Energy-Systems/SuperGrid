import { describe, expect, it } from "vitest";
import { mentionTokens } from "./mentions.js";

describe("mentionTokens (NTF-4)", () => {
  it("finds @handles at word starts", () => {
    expect([...mentionTokens("請 @Alice 和 @bob.chen 看一下，(@octo-cat)")]).toEqual(["alice", "bob.chen", "octo-cat"]);
  });

  it("ignores email addresses and trailing punctuation", () => {
    expect([...mentionTokens("寄到 a@example.com，謝謝 @carol.")]).toEqual(["carol"]);
  });
});
