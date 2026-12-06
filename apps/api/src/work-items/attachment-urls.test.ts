import { describe, expect, it } from "vitest";
import { rewriteAttachmentUrlsForGithub, signAttachment, verifyAttachmentSig } from "./attachment-urls.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const PID = "11111111-1111-4111-8111-111111111111";
const AID = "22222222-2222-4222-8222-222222222222";

describe("work-item attachment URL signing", () => {
  it("verifies valid signatures and rejects tampered or cross-project ones", () => {
    const sig = signAttachment(SECRET, PID, AID);
    expect(verifyAttachmentSig(SECRET, PID, AID, sig)).toBe(true);
    expect(verifyAttachmentSig(SECRET, PID, AID, `${sig}x`)).toBe(false);
    expect(verifyAttachmentSig(SECRET, "33333333-3333-4333-8333-333333333333", AID, sig)).toBe(false);
    expect(verifyAttachmentSig("wrong-secret-0123456789abcdef0123", PID, AID, sig)).toBe(false);
  });

  it("rewrites unsigned relative and absolute attachment URLs for GitHub", () => {
    const sig = signAttachment(SECRET, PID, AID);
    const origin = "https://supergrid.rtnexen.com";
    const expected = `${origin}/api/projects/${PID}/work-items/attachments/${AID}?sig=${sig}`;

    expect(rewriteAttachmentUrlsForGithub(`![a](/api/projects/${PID}/work-items/attachments/${AID})`, origin, SECRET))
      .toBe(`![a](${expected})`);

    expect(rewriteAttachmentUrlsForGithub(`![a](http://localhost:5173/api/projects/${PID}/work-items/attachments/${AID})`, origin, SECRET))
      .toBe(`![a](${expected})`);

    // 已有 sig 的相對路徑補上 origin；已有 origin + sig 維持不變
    expect(rewriteAttachmentUrlsForGithub(`![a](/api/projects/${PID}/work-items/attachments/${AID}?sig=abc)`, origin, SECRET))
      .toBe(`![a](${origin}/api/projects/${PID}/work-items/attachments/${AID}?sig=abc)`);
    expect(rewriteAttachmentUrlsForGithub(`![a](${expected})`, origin, SECRET))
      .toBe(`![a](${expected})`);

    // 外部圖片網址不動
    expect(rewriteAttachmentUrlsForGithub("![ext](https://example.com/a.png)", origin, SECRET))
      .toBe("![ext](https://example.com/a.png)");
  });
});
